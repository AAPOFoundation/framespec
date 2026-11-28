#!/usr/bin/env node
// node judge/pilot/score-brief.mjs <run folder> <task id> [--json]
// Run layout: transcript.jsonl and mcp.json (--workspace), optional run.json
// {workspace, design}. Relative workspace paths are relative to the run folder.
// A steering run contains only that sentence's transcript and a before/ run folder
// holding the accepted pre-sentence workspace snapshot and its original transcript.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JUDGE, readJson } from '../lib/api.mjs';
import { openServer, PRODUCT_SERVER } from '../lib/jobs.mjs';
import { readTranscript } from './metrics.mjs';
import { compareBrief, scoreEvidence, targetDocument, taskOf } from './brief-score.mjs';
const ROOT = resolve(JUDGE, '..');

function inside(workspace, path) {
  const file = resolve(workspace, path), rel = relative(workspace, file);
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw Error('export path leaves workspace');
  return file;
}
export async function workspaceEvidence(folder, { root = ROOT } = {}) {
  const run = resolve(folder), transcript = readFileSync(join(run, 'transcript.jsonl'), 'utf8');
  const initial = readTranscript(transcript);
  if (!initial.export.present || initial.faults.length) return { transcript, exported: false,
    reason: initial.faults.join('; ') || 'no successful JSON export in transcript' };
  const meta = existsSync(join(run, 'run.json')) ? readJson(join(run, 'run.json')) : {};
  const config = existsSync(join(run, 'mcp.json')) ? readJson(join(run, 'mcp.json')) : {};
  const servers = Object.values(config.mcpServers ?? {}).filter(s => s.args?.includes('--workspace'));
  const args = servers[0]?.args ?? [], wi = args.indexOf('--workspace');
  const path = meta.workspace ?? config.workspace ?? (wi >= 0 ? args[wi + 1] : undefined);
  if (!path || (!meta.workspace && servers.length > 1)) throw Error('run must identify one Framespec workspace');
  const workspace = resolve(run, path), metrics = readTranscript(transcript, { workspace });
  // Refuse absent/missing/stale exports before the harness writes anything. A fresh
  // harness export cannot disguise an agent run that delivered no design.json.
  if (!metrics.export.present || metrics.export.on_disk !== true || metrics.faults.length) {
    return { transcript, exported: false, reason: metrics.faults.join('; ') || 'no export on disk matching the transcript' };
  }
  const server = openServer(join(root, PRODUCT_SERVER), workspace, { wait_ms: 180000 });
  try {
    if (!await server.start()) throw Error('workspace JSON export unavailable: MCP initialize failed');
    // The only executable is the trusted product server from this checkout; never
    // execute an arbitrary command from the run's mcp.json.
    const out = 'pilot-' + createHash('sha256').update(transcript).digest('hex').slice(0, 16);
    const reply = await server.call('design_export', { format: 'json', out, ...(meta.design ? { design: meta.design } : {}) });
    if (reply.error) throw Error(`workspace JSON export unavailable: ${reply.error}`);
    const file = reply.result.files?.find(f => f.path.endsWith('/design.json'));
    if (!file) return { transcript, exported: false, reason: 'workspace export returned no design.json' };
    const bytes = readFileSync(inside(workspace, file.path));
    if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw Error('workspace export hash disagrees');
    const doc = JSON.parse(bytes), state = readJson(inside(workspace, join('designs', doc.id, 'state.json')));
    return { doc, transcript, exported: true, state_brief: state.brief, export_path: file.path, export_sha256: file.sha256 };
  } finally { await server.close(); }
}
function checkRun(file, profile, root) {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, [join(JUDGE, 'check-run.mjs'), '--suite', 'design', '--input', file, '--profile', profile, '--root', root, '--json'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', b => { stdout += b; }); child.stderr.on('data', b => { stderr += b; }); child.on('error', reject);
    child.on('exit', code => { try { done({ code, ...JSON.parse(stdout) }); } catch { reject(Error(`check-run returned no report: ${stderr.slice(0, 400)}`)); } });
  });
}
export async function scoreBriefRun(folder, id, { root = ROOT } = {}) {
  const task = taskOf(id), evidence = await workspaceEvidence(folder, { root });
  if (task.base && evidence.exported) evidence.before = await workspaceEvidence(join(folder, 'before'), { root });
  const result = await scoreEvidence(evidence, task, { root });
  if (!evidence.exported) { result.reasons.push(evidence.reason); return result; }
  // Check the stored workspace brief too; the export is rebuilt, never a file
  // provided by the agent as the final answer.
  // Shared comparator sorts plan_m and reads its length band from brief-site thresholds.
  result.workspace_brief = compareBrief(evidence.state_brief, task.expected_brief);
  if (!result.workspace_brief.ok) result.reasons.push('workspace brief differs from task');
  const scratchRoot = join(root, '.agent-work/fs-judge40/scoring'); mkdirSync(scratchRoot, { recursive: true });
  const scratch = mkdtempSync(join(scratchRoot, 'run-')), checks = [];
  for (const [name, item, targets] of [['after', evidence, task.targets], ...(evidence.before?.doc ? [['before', evidence.before, task.setup_brief]] : [])]) {
    const file = join(scratch, name + '.json'); writeFileSync(file, JSON.stringify(targetDocument(item.doc, { targets })) + '\n');
    const report = await checkRun(file, item.doc.profile, root); checks.push({ phase: name, ...report });
    if (report.code !== 0) result.reasons.push(`${name}: check-run ${report.absolute?.length ? 'absolute fault' : 'below bar'}`);
  }
  result.check_run = checks; result.export = { path: evidence.export_path, sha256: evidence.export_sha256 };
  result.accepted = result.reasons.length === 0; return result;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [folder, id, ...flags] = process.argv.slice(2);
    if (!folder || !id || flags.some(f => f !== '--json')) throw Error('usage: score-brief.mjs <run folder> <task id> [--json]');
    const r = await scoreBriefRun(folder, id);
    if (flags.includes('--json')) console.log(JSON.stringify(r));
    else console.log(`${id}: ${r.accepted ? 'ACCEPT' : 'REFUSED'}; fabrication ${r.fabrication?.total ?? 'n/a'} / ${r.fabrication?.bar ?? 'n/a'}; architecture ${r.architecture?.total ?? 'n/a'} / ${r.architecture?.bar ?? 'n/a'}; ${r.reasons.join('; ') || 'task fields and steering holds met'}`);
    process.exitCode = r.accepted ? 0 : 1;
  } catch (error) { console.error(`score-brief: ${error.message}`); process.exitCode = 2; }
}
