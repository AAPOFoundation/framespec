// jobs.mjs: the reference jobs (jobs.json) run from the first call to the exported design document, and that document scored
// by the judge under the profile the job asked for. Two routes to the same tools:
//   server   the product's own stdio server (packages/mcp/src/server.ts), spoken to as a client speaks to it: one JSON-RPC
//            message per line, initialize, then tools/call; the answer is the text of the first content item
//   table    the tool table's handlers called in process (lib/table.mjs), used when the tree has no server (the stub)
// A job counts as accepted when its exported document's total clears the design bar. A job the table says it cannot run, a
// step that is refused, an export with no design.json and a server that does not answer all count as not accepted.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { JUDGE, dataDirOf, loadContext, profileIds, readJson } from './api.mjs';
import { scoreDesign } from './score.mjs';
import { call, freshWorkspace, jobsFile, loadTable, runnable } from './table.mjs';
export const PRODUCT_SERVER = 'packages/mcp/src/server.ts';
// A client on a server's stdin and stdout. `call` resolves to { result } or { error } and never rejects; a reply that does not
// come within `wait_ms` is an error, and so is every call after the server has gone.
export function openServer(file, workspace, { args = [], wait_ms = 20000 } = {}) {
  if (!existsSync(file)) return { start: async () => false, call: async tool => ({ tool, error: 'no server file' }), close: async () => {} };
  const child = spawn(process.execPath, [file, '--workspace', workspace, ...args], { stdio: ['pipe', 'pipe', 'ignore'] }), waiting = new Map();
  let buffer = '', next = 1, gone = false;
  const settle = (id, value) => { const w = waiting.get(id); if (w) { clearTimeout(w.timer); waiting.delete(id); w.done(value); } };
  child.stdout.on('data', chunk => { buffer += chunk; let at;
    while ((at = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, at); buffer = buffer.slice(at + 1); let m; try { m = JSON.parse(line); } catch { continue; } if (m && waiting.has(m.id)) settle(m.id, m); } });
  const end = () => { gone = true; for (const id of [...waiting.keys()]) settle(id, null); };
  child.on('exit', end); child.on('error', end); child.stdin.on('error', () => {});
  const rpc = (method, params) => new Promise(done => { if (gone) return done(null); const id = next++;
    waiting.set(id, { done, timer: setTimeout(() => settle(id, null), wait_ms) }); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  return {
    start: async () => (await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'framespec-judge', version: '1' } }))?.result !== undefined,
    async call(tool, args) { const m = await rpc('tools/call', { name: tool, arguments: args }), text = m?.result?.content?.[0]?.text;
      if (m === null) return { tool, error: 'the server gave no answer' };
      if (m.error || m.result?.isError || typeof text !== 'string') return { tool, error: String(text ?? m.error?.message ?? 'no text in the answer') };
      try { return { tool, result: JSON.parse(text) }; } catch { return { tool, error: 'the answer is not JSON' }; } },
    close: () => new Promise(done => { if (gone) return done(); child.once('exit', () => done()); child.stdin.end(); setTimeout(() => child.kill(), 2000).unref(); }),
  };
}
// Score one job. `via(tool, args)` makes a call and resolves to { result } or { error }.
async function scoreJob(job, via, workspace, data) {
  for (const [tool, args] of job.steps) { const step = await via(tool, args); if (step.error !== undefined) return { id: job.id, accepted: false, total: 0, why: `${tool} refused: ${String(step.error).slice(0, 80)}` }; }
  const out = await via('design_export', { format: 'json', out: 'judge' }), file = out.result?.files?.find(f => typeof f?.path === 'string' && f.path.endsWith('design.json'));
  if (!file) return { id: job.id, accepted: false, total: 0, why: 'design_export json gave no design.json' };
  let doc; try { doc = readJson(join(workspace, file.path)); } catch { return { id: job.id, accepted: false, total: 0, why: 'the exported design.json cannot be read' }; }
  const asked = job.steps.find(([tool]) => tool === 'design_new')?.[1]?.profile ?? doc.profile, profile = profileIds(data).includes(asked) ? asked : undefined;
  const r = await scoreDesign(doc, loadContext({ data, profile }));
  return { id: job.id, accepted: r.accepted, total: r.total, why: r.accepted ? '' : `${r.limited_by ?? r.rows.filter(x => x.status !== 'n/a' && x.weight > 0).sort((a, b) => a.score - b.score)[0]?.id} holds it at ${r.total}` };
}
export async function jobsAccepted({ root = resolve(JUDGE, '..'), table, server, scratch = join(JUDGE, '.scratch', 'jobs'), jobs = jobsFile().jobs, wait_ms, serverArgs } = {}) {
  const t = await loadTable(root, table), product = join(root, PRODUCT_SERVER), file = server ? resolve(server) : !table && existsSync(product) ? product : null;
  const data = t.source === 'stub' ? join(JUDGE, 'fixtures', 'data') : dataDirOf(root), rows = [];
  for (const job of jobs) {
    if (!runnable(t, job)) { rows.push({ id: job.id, accepted: false, total: 0, why: 'the tool table does not list what the job requires' }); continue; }
    const workspace = freshWorkspace(scratch, 'job-' + job.id);
    if (!file) { rows.push(await scoreJob(job, (tool, args) => call(t, workspace, tool, args), workspace, data)); continue; }
    const s = openServer(file, workspace, { wait_ms, args: serverArgs });
    try { rows.push(await s.start() ? await scoreJob(job, s.call, workspace, data) : { id: job.id, accepted: false, total: 0, why: 'the server did not answer initialize' }); } finally { await s.close(); }
  }
  const accepted = rows.filter(r => r.accepted).length;
  return { score: rows.length ? accepted / rows.length : 0, route: file ? 'server' : 'table', table: t.source, jobs: rows.length, accepted, rows };
}
