import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { definitions, instructions } from '../src/tools/index.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign } from '../../../judge/lib/score.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const jobs = read(join(root, 'judge/jobs.json')).jobs;
const tasks = read(join(root, 'judge/ab/tasks.json')).tasks;
const thresholds = read(join(root, 'judge/thresholds.json'));
const scratch = join(root, '.agent-work/fs-ab-s4');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'tests-'));
const envelope = (id: number, method: string, params = {}) => ({ jsonrpc: '2.0', id, method, params });

function tree(folder: string): Record<string, string> {
  if (!existsSync(folder)) return {};
  const entries: [string, string][] = [];
  const visit = (rel: string) => {
    for (const entry of readdirSync(join(folder, rel), { withFileTypes: true })) {
      const path = join(rel, entry.name);
      if (entry.isDirectory()) visit(path);
      else entries.push([path, createHash('sha256').update(readFileSync(join(folder, path))).digest('hex')]);
    }
  };
  visit(''); return Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
}

async function session(t: TestContext) {
  const ws = mkdtempSync(join(run, 'ws-'));
  const child = spawn(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], { cwd: root });
  let buffer = '', stderr = '', serial = 0, closed = false, fault: Error | undefined;
  const lines: string[] = [], responses: any[] = [];
  const pending: { resolve: (value: any) => void; reject: (error: Error) => void }[] = [];
  const failed = (error: Error) => { fault ??= error; for (const waiter of pending.splice(0)) waiter.reject(error); };
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.on('error', failed); child.stdin.on('error', failed);
  child.stdout.on('data', chunk => {
    buffer += chunk;
    while (buffer.includes('\n')) {
      const end = buffer.indexOf('\n'), line = buffer.slice(0, end); buffer = buffer.slice(end + 1); lines.push(line);
      try {
        const response = JSON.parse(line);
        assert.equal(response.jsonrpc, '2.0'); assert.ok(Object.hasOwn(response, 'id'));
        assert.notEqual(Object.hasOwn(response, 'result'), Object.hasOwn(response, 'error'));
        responses.push(response);
        const waiter = pending.shift(); assert.ok(waiter, 'unsolicited stdout response'); waiter.resolve(response);
      } catch (error) { failed(error as Error); }
    }
  });
  const done = new Promise<{ code: number | null; signal: string | null }>(resolve => child.on('close', (code, signal) => {
    closed = true;
    if (pending.length) failed(Error('server closed with unanswered requests'));
    resolve({ code, signal });
  }));
  t.after(async () => {
    child.stdin.end();
    const timer = setTimeout(() => { failed(Error('server did not exit after EOF')); child.kill('SIGKILL'); }, 10000);
    const exit = await done; clearTimeout(timer);
    assert.equal(fault, undefined); assert.equal(exit.code, 0); assert.equal(exit.signal, null);
    assert.equal(stderr, '', 'stderr must remain empty'); assert.equal(buffer, '', 'unterminated stdout frame');
    assert.equal(lines.length, responses.length, 'every stdout line must be JSON-RPC');
  });
  async function raw(line: string) {
    if (fault) throw fault; assert.equal(closed, false, 'server must still be running');
    let timer: ReturnType<typeof setTimeout>;
    try {
      return await new Promise<any>((resolve, reject) => {
        pending.push({ resolve, reject });
        timer = setTimeout(() => { failed(Error('stdio response timed out')); child.kill('SIGKILL'); }, 10000);
        child.stdin.write(line + '\n');
      });
    } finally { clearTimeout(timer!); }
  }
  async function request(method: string, params = {}) {
    const id = ++serial, response = await raw(JSON.stringify(envelope(id, method, params)));
    assert.equal(response.id, id); return response;
  }
  async function call(name: string, args: object = {}) {
    const response = await request('tools/call', { name, arguments: args });
    assert.equal(response.error, undefined); assert.equal(response.result.isError, undefined);
    assert.equal(response.result.content.length, 1); assert.equal(response.result.content[0].type, 'text');
    return { value: JSON.parse(response.result.content[0].text), bytes: Buffer.byteLength(lines.at(-1)!) + 1 };
  }
  const initialized = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'session-test', version: '1' } });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  return { ws, request, raw, call, initialized, responses, lines };
}

test('real stdio initialization identifies the server and supplies its instructions', async t => {
  const s = await session(t), result = s.initialized.result;
  assert.equal(result.serverInfo.name, 'framespec'); assert.match(result.serverInfo.version, /^\d+\.\d+\.\d+/);
  assert.equal(result.instructions, instructions); assert.match(result.instructions, /preliminary.*not.*certified/i);
  assert.equal(result.protocolVersion, '2025-06-18');
});

test('real stdio discovery matches all eight tool names, descriptions and schemas', async t => {
  const s = await session(t), response = await s.request('tools/list');
  assert.equal(response.result.tools.length, 8); assert.deepEqual(response.result.tools, definitions);
  assert.ok(response.result.tools.some((tool: { name: string }) => tool.name === 'brief_set'));
});

for (const job of jobs) test(`stdio ${job.id}: accepted within call and byte budgets, exported score agrees`, async t => {
  const s = await session(t), replies: { value: any; bytes: number }[] = [];
  let lastScore: any;
  for (const [tool, args] of job.steps) {
    const reply = await s.call(tool, args); replies.push(reply);
    if (tool === 'design_score') lastScore = reply.value;
  }
  assert.ok(lastScore, 'reference job must call design_score');
  const profile = job.steps[0][1].profile ?? 'conventional-2026';
  assert.equal(lastScore.profile, profile); assert.equal(lastScore.accepted, 'yes', JSON.stringify(lastScore));
  assert.equal(lastScore.scope, 'fabrication only; not a strength check');
  assert.ok(replies.length <= job.target_calls);
  const totalBytes = replies.reduce((sum, r) => sum + r.bytes, 0), largest = Math.max(...replies.map(r => r.bytes));
  assert.ok(largest <= 8192, `${job.id}: largest JSON-RPC line is ${largest} bytes`);
  t.diagnostic(`${job.id}: ${replies.length}/${job.target_calls} job calls, ${totalBytes} response bytes, largest ${largest} bytes (UTF-8 JSON-RPC including LF)`);
  // The fixture ends with schedule export. This additional JSON export is verification, outside its five-call budget.
  const exported = (await s.call('design_export', { format: 'json', out: 'agreement' })).value;
  const file = exported.files.find((f: any) => f.path.endsWith('/design.json'));
  assert.ok(file); const doc = read(join(s.ws, file.path));
  assert.equal(doc.id, exported.id); assert.equal(doc.spec_hash, exported.hash);
  const scored = await scoreDesign(doc, loadContext({ data: join(root, 'data'), profile }));
  assert.equal(scored.accepted, true); assert.ok(Math.abs(scored.total - lastScore.total) <= 0.001);
  assert.ok(Math.abs(exported.total - lastScore.total) <= 0.001);
});

test('unknown section is a teaching refusal and the next real tool call succeeds', async t => {
  const s = await session(t), job = jobs[0];
  await s.call(...job.steps[0] as [string, object]);
  const response = await s.request('tools/call', { name: 'frame_set', arguments: { ...job.steps[1][1], rib_section: 'SHS999x999x9.0' } });
  assert.equal(response.result.isError, true); assert.equal(response.result.content.length, 1);
  assert.equal(response.result.content[0].type, 'text');
  assert.match(response.result.content[0].text, /^frame_set\.rib_section: [^;]+; .+/);
  assert.ok((await s.call(...job.steps[1] as [string, object])).value.id);
  assert.deepEqual((await s.request('ping')).result, {});
});

test('unknown tool follows the ruling: isError lists all tools and ping still answers', async t => {
  const s = await session(t), response = await s.request('tools/call', { name: 'missing_tool', arguments: {} });
  assert.equal(response.error, undefined); assert.equal(response.result.isError, true);
  assert.equal(response.result.content.length, 1);
  assert.match(response.result.content[0].text, /^tools_call\.name: [^;]+; .+/);
  for (const { name } of definitions) assert.ok(response.result.content[0].text.includes(name));
  assert.deepEqual((await s.request('ping')).result, {});
});

test('malformed JSON receives a parse error and the same process answers its next request', async t => {
  const s = await session(t), response = await s.raw('{malformed');
  assert.equal(response.id, null); assert.equal(response.error.code, -32700);
  assert.equal(typeof response.error.message, 'string'); assert.deepEqual((await s.request('ping')).result, {});
});

test('unknown RPC method receives a method error and the next request succeeds', async t => {
  const s = await session(t), response = await s.request('no-such-method');
  assert.equal(response.error.code, -32601); assert.deepEqual((await s.request('ping')).result, {});
});

test('a whole mixed session has only JSON-RPC stdout and empty stderr through EOF', async t => {
  const s = await session(t);
  await s.request('tools/list');
  for (const [tool, args] of jobs[0].steps) await s.call(tool, args);
  await s.raw('!bad-json!'); await s.request('tools/call', { name: 'unknown' }); await s.request('ping');
  assert.equal(s.lines.length, 10); assert.equal(s.responses.length, 10);
  for (const line of s.lines) assert.equal(JSON.parse(line).jsonrpc, '2.0');
  // session's after hook checks the complete streams, including process shutdown.
});

test('two stdio workspaces have identical response bytes and relative-path SHA-256 trees for every job', async t => {
  for (const job of jobs) {
    const a = await session(t), b = await session(t);
    for (const [tool, args] of [...job.steps, ['design_export', { format: 'json' }]]) {
      assert.deepEqual(await a.call(tool, args), await b.call(tool, args));
    }
    const files = tree(a.ws); assert.ok(Object.keys(files).length > 1);
    assert.deepEqual(tree(b.ws), files, job.id); assert.deepEqual(b.lines, a.lines);
  }
});

const pilot = join(root, 'tools/ab-pilot.sh');
function dryRun(args: string[], env = process.env) {
  return spawnSync(pilot, args, { cwd: root, encoding: 'utf8', timeout: 10000, env });
}

test('pilot A and B dry runs contain the task, share the deliverable, and launch or write nothing', () => {
  const before = tree(join(root, '.agent-work/ab')), lockedBefore = tree(join(root, 'judge/ab/recorded'));
  const marker = join(run, 'must-not-launch'), agent = `touch '${marker}'; codex exec`;
  const outputs = ['A', 'B'].map(variant => {
    const result = dryRun(['vault', variant, 't1', '--dry-run'], { ...process.env, FS_AB_AGENT: agent });
    assert.equal(result.error, undefined); assert.equal(result.status, 0, result.stderr); assert.equal(result.stderr, '');
    assert.ok(result.stdout.includes(tasks.find((t: any) => t.id === 'vault').prompt));
    assert.ok(result.stdout.includes('--calls')); assert.ok(result.stdout.includes('--wall-ms'));
    return result.stdout;
  });
  const prompts = outputs.map(s => s.split('PROMPT\n')[1].split('AGENT\n')[0]);
  assert.notEqual(prompts[0].split('\n')[0], prompts[1].split('\n')[0]);
  assert.equal(prompts[0].slice(prompts[0].indexOf('\n')), prompts[1].slice(prompts[1].indexOf('\n')));
  assert.match(prompts[0], /own script.*no connector/); assert.match(prompts[1], /design_export.*json/);
  for (const prompt of prompts) { assert.match(prompt, /preliminary design data, not certified/); assert.doesNotMatch(prompt, /scoring checks|thresholds|judge\//); }
  const commands = outputs.map(s => s.split('AGENT\n')[1].split('\nRECORD')[0]);
  assert.match(commands[0], /mcp_servers=\{\}/); assert.match(commands[1], /mcp_servers=\{framespec=/);
  assert.match(commands[1], /packages\/mcp\/src\/server\.ts.*--workspace/);
  const normalize = (s: string) => s.replace(/\/vault\/[AB]\/t1/g, '/vault/VARIANT/t1').replace(/'mcp_servers=[^\n]*?'(?= )/, "'MCP'");
  assert.equal(normalize(commands[0]), normalize(commands[1]));
  assert.equal(existsSync(marker), false); assert.deepEqual(tree(join(root, '.agent-work/ab')), before);
  assert.deepEqual(tree(join(root, 'judge/ab/recorded')), lockedBefore);
});

test('pilot dry run preserves an explicit model, quotes shell metacharacters and works outside the repo', () => {
  const model = 'review model\'; $(false)', result = spawnSync(pilot, ['free', 'B', 'quoted', '--model', model, '--dry-run'], {
    cwd: run, encoding: 'utf8', timeout: 10000,
  });
  assert.equal(result.status, 0, result.stderr); assert.ok(result.stdout.includes(tasks.find((t: any) => t.id === 'free').prompt));
  assert.ok(result.stdout.includes("'review model'\\''; $(false)'"));
  const command = result.stdout.split('AGENT\n')[1].split('\nRECORD')[0];
  assert.equal(spawnSync('/bin/sh', ['-n'], { input: command, encoding: 'utf8' }).status, 0);
});

test('pilot rejects unknown tasks, traversal, variants and malformed options even in dry run', () => {
  for (const args of [[], ['missing', 'A', 't1'], ['../vault', 'A', 't1'], ['vault', 'C', 't1'], ['vault', 'A', '../t1'],
    ['vault', 'A', 't1', '--model'], ['vault', 'A', 't1', '--wat'], ['vault', 'A', 't1', '--dry-run']]) {
    const result = dryRun([...args, '--dry-run']);
    assert.equal(result.status, 2, JSON.stringify(args)); assert.match(result.stderr, /ab-pilot:/);
  }
});

// Exercise the exact transcript reader without launching any live pilot or recording into judge/.
const script = readFileSync(pilot, 'utf8');
const metricsSource = script.split('// METRICS_BEGIN:')[1].split('\n').slice(1).join('\n').split('// METRICS_END')[0];
const metrics = new Function('fail', metricsSource + '\nreturn metrics;')((message: string) => { throw Error(message); });
const jsonl = (items: any[]) => items.map(item => JSON.stringify(item)).join('\n') + '\n';

test('transcript metrics count terminal tool responses once and measure UTF-8 payloads', () => {
  const result = { content: [{ type: 'text', text: 'résultat' }] }, error = { message: 'refused' };
  const measured = metrics(jsonl([
    { type: 'item.started', item: { id: 'm', type: 'mcp_tool_call' } },
    { type: 'item.updated', item: { id: 'm', type: 'mcp_tool_call', result } },
    { type: 'item.completed', item: { id: 'm', type: 'mcp_tool_call', result } },
    { type: 'item.completed', item: { id: 'c', type: 'command_execution', aggregated_output: 'café' } },
    { type: 'item.completed', item: { id: 'e', type: 'mcp_tool_call', result: null, error } },
    { type: 'item.completed', item: { id: 'a', type: 'agent_message', text: 'not tool bytes' } }, { type: 'turn.completed' },
  ]));
  assert.equal(measured.calls, 3);
  assert.equal(measured.output_bytes, Buffer.byteLength(JSON.stringify(result)) + 5 + Buffer.byteLength(JSON.stringify(error)));
  assert.equal(measured.metrics_source, 'agent-transcript');
});

test('transcript metrics refuse unsupported, incomplete, duplicate and failed logs', () => {
  const item = { type: 'item.completed', item: { id: 'c', type: 'command_execution', aggregated_output: '' } };
  for (const events of [[], [item], [item, item, { type: 'turn.completed' }], [item, { type: 'turn.failed' }],
    [{ type: 'item.completed', item: { id: 'x', type: 'future_tool' } }, { type: 'turn.completed' }],
    [{ type: 'item.completed', item: { id: 'x', type: 'mcp_tool_call' } }, { type: 'turn.completed' }]]) {
    assert.throws(() => metrics(jsonl(events)));
  }
  assert.throws(() => metrics('not json\n'));
});

test('scripted replay covers every task with a job and B beats synthetic A by the configured margin', () => {
  // Each test invocation has its own replay directory so parallel test processes cannot mix baselines.
  const dir = join(run, 'ab/recorded'), replayScratch = join(run, 'ab/replay');
  const replay = spawnSync(process.execPath, ['judge/ab.mjs', 'replay', '--dir', dir, '--scratch', replayScratch], {
    cwd: root, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(replay.error, undefined); assert.equal(replay.status, 0, replay.stderr);
  const score = spawnSync(process.execPath, ['judge/ab.mjs', 'score', '--dir', dir, '--json'], { cwd: root, encoding: 'utf8', timeout: 30000 });
  assert.equal(score.error, undefined); assert.equal(score.status, 0, score.stderr);
  const rows = JSON.parse(score.stdout), expected = tasks.filter((task: any) => task.job);
  assert.deepEqual(rows.filter((r: any) => r.variants.B).map((r: any) => r.task).sort(), expected.map((t: any) => t.id).sort());
  for (const task of expected) {
    const row = rows.find((r: any) => r.task === task.id);
    assert.ok(row.variants.B.score - row.variants.A.score >= thresholds.ab.margin, JSON.stringify(row));
    assert.equal(row.winner, 'B');
    for (const variant of ['A', 'B']) {
      assert.equal(row.variants[variant].synthetic, true);
      assert.equal(read(join(dir, task.id, variant, 'synthetic-1/meta.json')).synthetic, true);
    }
  }
  for (const task of tasks.filter((task: any) => !task.job)) {
    assert.deepEqual(rows.find((r: any) => r.task === task.id).variants, {}, 'tasks without a reference job are live-only');
  }
});
