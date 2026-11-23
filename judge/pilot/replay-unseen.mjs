#!/usr/bin/env node
// Run under framespec-scratch/testlock.sh and bin/node25:
//   replay-unseen.mjs --dry-run <fresh folder> [task|all] [--out <report.json>]
// Same real-stdio capture approach as score-session.mjs. Never reads a skill or a sealed split.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { JUDGE } from '../lib/api.mjs';
import { openServer, PRODUCT_SERVER } from '../lib/jobs.mjs';
import { workspaceEvidence } from './score-brief.mjs';
import { compareBrief, scoreEvidence } from './brief-score.mjs';

const ROOT = resolve(JUDGE, '..');
export const unseenTasks = () => JSON.parse(readFileSync(join(JUDGE, 'ab/brief-tasks-unseen.json'), 'utf8'));
const save = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
const seconds = ms => Math.round(ms) / 1000;

// scoreBriefRun's taskOf only knows the eight pinned tune tasks. Reuse its exported
// workspace evidence reader and unchanged shared scoreEvidence/compareBrief engine
// with an explicit unseen task. No task substitution, product repair or softer bars.
// The check-run CLI's lock attestation is separate: adding these authorised pilot
// files changes the lock until its owner reseals. We never reseal or mask that fact.
export async function scoreUnseenRun(folder, task, { root = ROOT } = {}) {
  const evidence = await workspaceEvidence(folder, { root });
  const result = await scoreEvidence(evidence, task, { root });
  if (!evidence.exported) {
    result.reasons.push(evidence.reason);
    return result;
  }
  result.workspace_brief = compareBrief(evidence.state_brief, task.expected_brief);
  if (!result.workspace_brief.ok) result.reasons.push('workspace brief differs from task');
  result.export = { path: evidence.export_path, sha256: evidence.export_sha256 };
  result.accepted = result.reasons.length === 0;
  return result;
}

export function refusingRows(score) {
  return ['fabrication', 'architecture'].flatMap(suite => {
    const total = score[suite];
    if (!total || total.accepted) return [];
    return total.rows.filter(row => row.status !== 'n/a' && row.weight > 0 && row.score < 1)
      .map(row => ({ suite, ...row }));
  });
}

export async function captureUnseen(folder, task, { root = ROOT } = {}) {
  if (existsSync(folder)) throw Error(`archive previous run before replaying: ${folder}`);
  const workspace = join(folder, 'workspace');
  mkdirSync(workspace, { recursive: true });
  const server = openServer(join(root, PRODUCT_SERVER), workspace, { wait_ms: 180000 });
  const events = [], calls = [];
  async function call(tool, args) {
    const id = `call-${calls.length + 1}`;
    events.push({ type: 'assistant', message: { content: [{ type: 'tool_use', id,
      name: `mcp__framespec__${tool}`, input: structuredClone(args) }] } });
    const start = performance.now(), reply = await server.call(tool, args);
    const call_s = seconds(performance.now() - start);
    const reply_text = reply.error ?? JSON.stringify(reply.result);
    calls.push({ tool, arguments: args, call_s, reply_text, reply });
    events.push({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id,
      content: reply_text, is_error: reply.error !== undefined }] } });
    return reply;
  }
  try {
    if (!await server.start()) throw Error('MCP initialize failed');
    await call('brief_set', { brief: structuredClone(task.expected_brief) });
    // Deliberately attempt export even after refusal, preserving the exact two-call path.
    await call('design_export', { format: 'json', out: 'after' });
  } finally {
    await server.close();
    events.push({ type: 'result', subtype: 'success', is_error: false, num_turns: calls.length });
    writeFileSync(join(folder, 'transcript.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n');
    save(join(folder, 'run.json'), { workspace: 'workspace', design: 'design-1' });
    save(join(folder, 'provenance.json'), { source: 'real MCP stdio; scripted envelope; no model tokens or model timings',
      task: task.id, node: process.version, calls });
  }
  const score = await scoreUnseenRun(folder, task, { root });
  const first = calls[0]?.reply.result;
  const productRefusals = calls.filter(c => c.reply.error !== undefined);
  const accepted = score.accepted && !productRefusals.length;
  const row = { task: task.id, accepted, verdict: accepted ? 'accepted' : 'refused',
    fabrication_total: score.fabrication?.total ?? first?.score?.total ?? null,
    architecture_total: score.architecture?.total ?? first?.architecture?.total ?? null,
    call_s: seconds(calls.reduce((sum, c) => sum + c.call_s, 0) * 1000), calls,
    refusing_rows: refusingRows(score),
    cause: accepted ? [] : [...productRefusals.map(c => `${c.tool}: ${c.reply.error}`), ...score.reasons],
    score, run: folder };
  save(join(folder, 'score.json'), row);
  return row;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2), oi = args.indexOf('--out');
    const output = oi < 0 ? null : args[oi + 1];
    if (oi >= 0) args.splice(oi, 2);
    const [mode, directory, id = 'all', ...extra] = args;
    if (mode !== '--dry-run' || !directory || extra.length || (oi >= 0 && !output)) {
      throw Error('usage: replay-unseen.mjs --dry-run <fresh folder> [task|all] [--out <report.json>]');
    }
    const tasks = unseenTasks().dev.filter(t => id === 'all' || t.id === id);
    if (!tasks.length) throw Error(`unknown dev task ${id}`);
    const folder = resolve(directory);
    if (existsSync(folder)) throw Error(`archive previous run before replaying: ${folder}`);
    mkdirSync(folder, { recursive: true });
    const report = { split: 'dev', dry_run: true, source: 'exact expected_brief; two calls per task; no skill',
      scoring: 'score-brief workspaceEvidence + its shared scoreEvidence and stored-brief gate; lock attestation separate',
      accepted: 0, refused: 0, rows: [] };
    const reportFile = output ? resolve(output) : join(folder, 'replay-dev.json');
    mkdirSync(dirname(reportFile), { recursive: true });
    for (const task of tasks) {
      const row = await captureUnseen(join(folder, task.id), task);
      report.rows.push(row);
      report[row.accepted ? 'accepted' : 'refused']++;
      save(reportFile, report);
      console.log(`${row.task}: ${row.verdict}; fabrication ${row.fabrication_total ?? 'n/a'}; architecture ${row.architecture_total ?? 'n/a'}; calls ${row.call_s}s`);
    }
    console.log(`dev: ${report.accepted} accepted, ${report.refused} refused; ${reportFile}`);
    process.exitCode = report.refused ? 1 : 0;
  } catch (error) { console.error(`replay-unseen: ${error.message}`); process.exitCode = 2; }
}
