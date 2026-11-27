import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const fixtures = join(root, 'packages/mcp/test/fixtures/slow-calls');
const scratch = join(root, '.agent-work/fs-slow');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'tests-'));
type Call = [string, Record<string, unknown>];
type Timing = { call: number; tool: string; ms: number };

// Real stdio, a fresh server and workspace per replay, and the exact response bytes including JSON-RPC ids.
// A hung frame_set is killed at its deadline, so the original uncharged option loop cannot leave a child running.
async function replay(name: string, frameLimitMs: number) {
  const calls: Call[] = JSON.parse(readFileSync(join(fixtures, `${name}.json`), 'utf8'));
  const workspace = mkdtempSync(join(run, `${name}-`));
  const child = spawn(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', workspace], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = Buffer.alloc(0), stderr = '', id = 0;
  let pending: { id: number; resolve: (raw: Buffer) => void; reject: (error: Error) => void } | undefined;
  child.stderr.setEncoding('utf8'); child.stderr.on('data', chunk => { stderr += chunk; });
  child.on('error', error => pending?.reject(error));
  const closed = new Promise<number | null>(resolve => child.on('close', code => {
    pending?.reject(new Error(`server closed (${code}): ${stderr}`)); resolve(code);
  }));
  child.stdout.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    let end: number;
    while ((end = buffer.indexOf(10)) >= 0) {
      const raw = buffer.subarray(0, end + 1); buffer = buffer.subarray(end + 1);
      try {
        const message = JSON.parse(raw.toString('utf8'));
        assert.equal(message.id, pending?.id, 'unexpected stdio reply');
        pending?.resolve(raw);
      } catch (error) { pending?.reject(error as Error); }
    }
  });
  const rpc = async (method: string, params: object, deadlineMs: number, label: string) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<Buffer>((resolve, reject) => {
        pending = { id: ++id, resolve, reject };
        timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${label} exceeded ${deadlineMs / 1000} s`)); }, deadlineMs);
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });
    } finally { clearTimeout(timer); pending = undefined; }
  };
  const replies: Buffer[] = [], timings: Timing[] = [];
  try {
    const initialized = JSON.parse((await rpc('initialize', {
      protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'slow-calls', version: '1' },
    }, 30000, 'initialize')).toString('utf8'));
    assert.equal(initialized.result.protocolVersion, '2025-06-18');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    for (const [index, [tool, args]] of calls.entries()) {
      const limit = tool === 'frame_set' ? frameLimitMs : 120000, start = performance.now();
      const raw = await rpc('tools/call', { name: tool, arguments: args }, limit, `${name} #${index + 1} ${tool}`);
      const ms = performance.now() - start, response = JSON.parse(raw.toString('utf8'));
      assert.equal(response.error, undefined, raw.toString('utf8'));
      assert.equal(response.result.isError, undefined, raw.toString('utf8'));
      assert.ok(ms < limit, `${name} #${index + 1} ${tool}: ${ms} ms >= ${limit} ms`);
      replies.push(raw); timings.push({ call: index + 1, tool, ms });
    }
    child.stdin.end();
    assert.equal(await closed, 0, stderr); assert.equal(stderr, ''); assert.equal(buffer.length, 0);
    return { workspace, replies: Buffer.concat(replies), timings };
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
    await closed;
  }
}

for (const name of ['longo', 'hcg']) test(`${name}: frame_set returns within 30 s and two stdio replays are byte-identical`, async t => {
  const first = await replay(name, 30000), second = await replay(name, 30000);
  assert.ok(first.replies.equals(second.replies), `${name}: stdio replies changed between fresh runs`);
  for (const [index, result] of [first, second].entries()) {
    const frames = result.timings.filter(timing => timing.tool === 'frame_set');
    assert.equal(frames.length, 1);
    t.diagnostic(`run ${index + 1} frame_set: ${(frames[0]!.ms / 1000).toFixed(3)} s`);
    if (name === 'longo') {
      const cards = result.replies.toString('utf8').trimEnd().split('\n').map(line => JSON.parse(JSON.parse(line).result.content[0].text));
      // measure-h census 1271: independent oracle promotes both purlin rows; the span-depth limiter remains.
      for (const card of [cards[2].score, cards[3], cards[4]]) {
        assert.equal(card.total, 0.8179);
        assert.equal(card.accepted, 'yes');
        assert.equal(card.limited_by, 'prelim-span-depth');
      }
      for (const id of ['prelim-purlin-deflection', 'prelim-purlin-bending']) {
        assert.equal(cards[3].checks.find((row: { id: string }) => row.id === id)?.score, 1);
      }
    }
  }
});

test('pilot: all 19 stdio replies match the oracle-repinned compact baseline and preserve the pre-compact document/spec', async t => {
  const expected = readFileSync(join(fixtures, 'pilot-before.ndjson'));
  const after = await replay('pilot', 120000);
  assert.equal(after.timings.length, 19);
  assert.ok(expected.equals(after.replies), 'pilot replies differ from the compact-reply fixture');
  // measure-h census 1283: 0.9759 retained total; all 19 replies still compare byte-for-byte.
  // F1/F2 change only export reply 16's preview/JSON bytes and hashes: visible joint text and retained readings.
  // Removing those additions recovers both previous artifact hashes; all other replies remain exact.
  // R42 adds only the joint assumption to the document and updates its exact hash/byte entry in the reply fixture.
  // R62 changes the two footed fix prefixes and export metadata for the margin notice; verified against pre-margin artifact bytes (.agent-work/MEASURE.md).
  // Geometry and stored spec retain the pre-fs-reply (1725590) values.
  const doc = readFileSync(join(after.workspace, 'designs/pavilion-garden/exports/latest/design.json'));
  const spec = readFileSync(join(after.workspace, 'designs/pavilion-garden/state.json'));
  const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha(doc), 'c317a8046dcabe2b0b66eca9696d6f5e7d8ac62ca6dc18b85b0111e0997798b0');
  assert.equal(sha(spec), 'e6dd695cca3e88f2a8cf5fcfde4ad378c8791118b14abd787d6b20fb7bd0e9ae');
  assert.equal(JSON.parse(doc.toString('utf8')).spec_hash, '988d6a23d4db44aa');
  const slow = after.timings.find(timing => timing.call === 11)!;
  assert.equal(slow.tool, 'frame_set');
  t.diagnostic(`pilot call 11 frame_set: ${(slow.ms / 1000).toFixed(3)} s`);
});
