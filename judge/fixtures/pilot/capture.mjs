// Reproduce the brief pilot fixtures through real MCP stdio, with no product imports.
// Run once in a fresh tree; archive prior outputs before recapturing. Scratch is kept.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openServer, PRODUCT_SERVER } from '../../lib/jobs.mjs';
import { taskOf } from '../../pilot/brief-score.mjs';
const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../../..');
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const hash = b => createHash('sha256').update(b).digest('hex');
for (const id of ['B01', 'B16', 'area30'].filter(id => !process.argv[2] || id === process.argv[2])) {
  const target = join(here, id), workspace = join(root, '.agent-work/fs-judge40/capture', id);
  if (existsSync(target) || existsSync(workspace)) throw Error(`archive previous capture before repeating ${id}`);
  mkdirSync(workspace, { recursive: true }); mkdirSync(target, { recursive: true });
  const server = openServer(join(root, PRODUCT_SERVER), workspace, { wait_ms: 180000 });
  const task = taskOf(id === 'area30' ? 'B01' : id), brief = structuredClone(task.expected_brief);
  if (id === 'area30') brief.area_m2 = 30;
  const events = [{ type: 'system', subtype: 'init', session_id: id }], rpc = []; let count = 0;
  async function call(tool, args) {
    const callId = `call-${++count}`;
    events.push({ type: 'assistant', message: { id: `msg-${count}`, content: [{ type: 'tool_use', id: callId, name: `mcp__framespec__${tool}`, input: args }] } });
    const reply = await server.call(tool, args); rpc.push({ tool, arguments: args, reply });
    events.push({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: callId,
      content: [{ type: 'text', text: JSON.stringify(reply.result ?? { error: reply.error }) }], ...(reply.error ? { is_error: true } : {}) }] } });
    if (reply.error) throw Error(`${id}/${tool}: ${reply.error}`);
    return reply.result;
  }
  try {
    if (!await server.start()) throw Error('MCP initialize failed');
    await call('brief_set', { brief: task.expected_brief });
    if (id !== 'B16') {
      // An ordinary 8 m vault keeps the exact asked area/headroom. This supported
      // design_new edit retains the brief, frame and panels written by brief_set.
      const span = 8, rise = 3.5, R = (span * span + 4 * rise * rise) / (8 * rise);
      const width = 2 * Math.sqrt(R * R - (brief.headroom_m - rise + R) ** 2);
      const surface = { kind: 'extrude', arch: { span_m: span, rise_m: rise }, length_m: brief.area_m2 / width };
      if (id === 'area30') {
        const spec = JSON.parse(readFileSync(join(workspace, 'designs/design-1/state.json')));
        await call('design_new', { name: 'design-1', replace: true, spec: { ...spec, brief, surface } });
      } else await call('design_new', { name: 'design-1', replace: true, keep: true, surface });
    }
    const exp = await call('design_export', { format: 'json' });
    const file = exp.files.find(f => f.path.endsWith('/design.json'));
    const statePath = 'designs/design-1/state.json', files = [statePath, file.path], hashes = {};
    for (const name of files) {
      const out = join(target, 'workspace', name); mkdirSync(dirname(out), { recursive: true });
      const bytes = readFileSync(join(workspace, name)); copyFileSync(join(workspace, name), out); hashes['workspace/' + name] = hash(bytes);
    }
    // Synthetic stream-json envelope around real tool replies. No fabricated model
    // token/time readings: these fields are missing, as metrics.mjs requires.
    events.push({ type: 'result', subtype: 'success', is_error: false, num_turns: count });
    writeFileSync(join(target, 'transcript.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n');
    writeFileSync(join(target, 'mcp.json'), JSON.stringify({ workspace: 'workspace' }, null, 2) + '\n');
    writeFileSync(join(target, 'provenance.json'), JSON.stringify({ source: 'MCP stdio initialize then tools/call; unchanged state and JSON export',
      synthetic: true, product_revision: revision, task: task.id, intended: id === 'area30' ? 'fault: easier area 30 against 40' : 'known-good replay candidate',
      note: 'B01 includes a supported wider-vault edit. B16 deliberately preserves the literal brief_set output, including any product/judge disagreement. No model run, tokens or timing claimed. Preview not copied; not a pilot-score input.',
      calls: rpc, sha256: hashes, transcript_sha256: hash(readFileSync(join(target, 'transcript.jsonl'))) }, null, 2) + '\n');
    console.log(`${id}: captured ${count} stdio calls; product fabrication total ${exp.total}`);
  } finally { await server.close(); }
}
