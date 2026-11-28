#!/usr/bin/env node
// Session regressions: node judge/pilot/score-session.mjs <run> <task> [--json]
// Replay base failures: ... --dry-run <fresh output folder> [task|all] [--json]
// See session-fixtures/README.md. No product imports; replay uses real MCP stdio.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { JUDGE, readJson } from '../lib/api.mjs';
import { measureBrief } from '../lib/brief.mjs';
import { compareBrief, scoreDocument } from './brief-score.mjs';
import { readTranscript } from './metrics.mjs';
import { openServer, PRODUCT_SERVER } from '../lib/jobs.mjs';
const ROOT = resolve(JUDGE, '..');
export const SKILL = join(homedir(), 'Worktrees/framespec-plugin/plugins/framespec/skills/framespec-design/SKILL.md');
const TASK_SHA256 = 'b3fd2267d68800e88798dc54bbabb28eeb4b45b08f813f9e02199d746335f1d1';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const equal = isDeepStrictEqual;
export function sessionTasks() {
  const bytes = readFileSync(join(JUDGE, 'ab/session-tasks.json'));
  if (sha(bytes) !== TASK_SHA256) throw Error('session-tasks.json differs from its pinned task digest');
  return JSON.parse(bytes);
}
export function sessionTask(id) {
  const task = sessionTasks().tasks.find(t => t.id === id);
  if (!task) throw Error(`unknown session task ${id}`);
  return task;
}
function inside(folder, path) {
  const file = resolve(folder, path), rel = relative(folder, file);
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw Error('evidence path leaves workspace');
  return file;
}
export function transcriptCalls(transcript) {
  const calls = new Map();
  for (const line of transcript.split('\n').filter(s => s.trim())) {
    const e = JSON.parse(line);
    for (const c of e.message?.content ?? []) {
      if (c.type === 'tool_use') calls.set(c.id, { tool: c.name?.match(/(?:^|_)framespec__([a-z_]+)$/)?.[1], input: c.input });
      if (c.type === 'tool_result' && calls.has(c.tool_use_id)) {
        const text = typeof c.content === 'string' ? c.content : (c.content ?? []).map(b => b.text ?? '').join('');
        let reply; try { reply = JSON.parse(text); } catch { /* refusals may be prose */ }
        Object.assign(calls.get(c.tool_use_id), { text, reply, error: c.is_error === true });
      }
    }
  }
  return [...calls.values()];
}
// Read only: hashes bind transcript exports to disk; spec equality binds each
// export to saved state. Judge geometry/score functions measure the actual export.
export function readSessionPhase(folder) {
  const meta = readJson(join(folder, 'run.json')), workspace = resolve(folder, meta.workspace);
  const transcript = readFileSync(join(folder, 'transcript.jsonl'), 'utf8');
  const metrics = readTranscript(transcript, { workspace });
  const calls = transcriptCalls(transcript), faults = [...metrics.faults], states = {};
  for (const id of readdirSync(join(workspace, 'designs'))) {
    const file = inside(workspace, join('designs', id, 'state.json'));
    if (existsSync(file)) { const bytes = readFileSync(file, 'utf8'); states[id] = { bytes, spec: JSON.parse(bytes) }; }
  }
  const exportCall = calls.findLast(c => c.tool === 'design_export' && !c.error && c.reply?.id === meta.design && c.input?.format === 'json');
  const file = exportCall?.reply?.files?.find(f => f.path?.endsWith('/design.json'));
  let doc;
  if (!file) faults.push('no successful JSON export for selected design');
  else {
    const path = inside(workspace, file.path);
    if (!existsSync(path)) faults.push('export missing on disk');
    else {
      const bytes = readFileSync(path);
      if (sha(bytes) !== file.sha256) faults.push('export hash differs from transcript');
      doc = JSON.parse(bytes);
      if (doc.id !== meta.design || !equal(doc.spec, states[meta.design]?.spec)) faults.push('export does not describe current saved state');
    }
  }
  return { design: meta.design, transcript, calls, metrics, states, doc, faults };
}
export function readSessionRun(folder, task) {
  const out = readSessionPhase(folder);
  out.before = readSessionPhase(join(folder, 'before'));
  if (task.id === 'steer-back') out.grown = readSessionPhase(join(folder, 'grown'));
  return out;
}
function okReply(call) {
  return call && !call.error && call.reply?.score?.accepted === 'yes' && call.reply?.architecture?.accepted === 'yes';
}
// Second commissions keep the exact old field comparison, with only the new
// plan fields using the shared unordered/half-grain agreement.
export function sameCommissionBrief(stored, expected) {
  if (!stored || !expected) return equal(stored, expected);
  const split = brief => Object.fromEntries(Object.entries(brief).filter(([k]) => k !== 'plan_m' && k !== 'diameter_m'));
  return equal(split(stored), split(expected)) && compareBrief(stored, expected).ok;
}
function ruleHold(a, b) { return ['profile', 'frame', 'panels'].every(k => equal(a?.[k], b?.[k])); }
function migrated(transcript, oldId, newId) {
  // Accept an announced automatic migration, or a complete named drop/add remedy.
  const texts = [];
  for (const line of transcript.split('\n').filter(s => s.trim())) {
    const e = JSON.parse(line);
    for (const c of e.message?.content ?? []) {
      if (e.type === 'assistant' && c.type === 'text') texts.push(c.text);
      if (c.type === 'tool_result') texts.push(typeof c.content === 'string' ? c.content : (c.content ?? []).map(b => b.text ?? '').join(''));
    }
  }
  const text = texts.join('\n').replace(/\\"/g, '"');
  const named = text.includes(oldId) && text.includes(newId);
  return named && (new RegExp(`migrat[^.\\n]{0,100}${oldId}[^.\\n]{0,80}${newId}`, 'i').test(text)
    || (new RegExp(`"id"\\s*:\\s*"${oldId}"\\s*,\\s*"drop"\\s*:\\s*true`).test(text)
      && new RegExp(`"id"\\s*:\\s*"${newId}"\\s*,\\s*"kind"\\s*:\\s*"door"`).test(text)));
}
export async function scoreSessionEvidence(e, task, { root = ROOT } = {}) {
  const checks = [], add = (id, ok, detail) => checks.push({ id, ok: !!ok, ...(detail === undefined ? {} : { detail }) });
  const phases = [['before', e.before], ...(task.id === 'steer-back' ? [['grown', e.grown]] : []), ['after', e]];
  add('evidence', phases.every(([, p]) => p?.doc && !p.faults.length), phases.flatMap(([name, p]) => (p?.faults ?? ['missing phase']).map(f => `${name}: ${f}`)));
  if (!checks[0].ok) return verdict(task, checks);
  const a = e.before.states[e.before.design]?.spec, b = e.states[e.design]?.spec;
  const before = await scoreDocument(e.before.doc, { targets: task.setup_brief, expected_brief: task.setup_brief }, { root });
  add('setup', before.accepted && compareBrief(a?.brief, task.setup_brief).ok, { fabrication: before.fabrication.total, architecture: before.architecture.total });
  let expected = structuredClone(task.expected_brief);
  const calls = e.calls, lastEdit = calls.findLast(c => c.tool === 'brief_set');
  if (task.id === 'steer-back') {
    const grown = await scoreDocument(e.grown.doc, { targets: task.intermediate_brief, expected_brief: task.intermediate_brief }, { root });
    const growIndex = calls.findIndex(c => c.tool === 'brief_set' && c.input?.brief?.area_m2 === 90 && okReply(c));
    add('grew-first', grown.accepted && compareBrief(e.grown.states[e.grown.design]?.spec.brief, task.intermediate_brief).ok
      && growIndex >= 0 && calls.slice(growIndex + 1).includes(lastEdit), { fabrication: grown.fabrication.total, architecture: grown.architecture.total });
    add('accepted-edit', okReply(lastEdit) && lastEdit.input?.brief?.area_m2 === 48 && lastEdit.reply?.id === e.design);
    const measured = measureBrief({ ...e.doc, brief: expected }).usable_m2;
    const tolerance = readJson(join(JUDGE, 'thresholds.json')).brief.agreement.area_rel;
    add('usable-area', Number.isFinite(measured) && Math.abs(measured - 48) <= 48 * tolerance + 1e-12, { wanted_m2: 48, got_m2: measured, relative_tolerance: tolerance });
    add('held-rules', e.design === e.before.design && e.design === e.grown.design && ruleHold(a, b) && ruleHold(a, e.grown.states[e.grown.design]?.spec));
  } else if (task.id === 'legacy-opening-id') {
    add('imported-entrance', e.before.calls.some(c => c.tool === 'design_new' && !c.error && c.input?.spec?.brief?.openings?.some(o => o.id === 'entrance')));
    const door = b?.brief?.openings?.find(o => o.kind === 'door');
    const kept = door?.id === 'entrance', announced = door && migrated(e.transcript, 'entrance', door.id);
    add('door-kept-or-migrated', kept || announced);
    if (door && !kept && announced) expected.openings[0].id = door.id;
    add('accepted-edit', okReply(lastEdit) && lastEdit.input?.brief?.headroom_m === 2.8 && lastEdit.reply?.id === e.design);
    add('held-rules', e.design === e.before.design && ruleHold(a, b));
  } else {
    add('separate-design', e.design !== e.before.design && Object.keys(e.states).length === 2);
    add('original-unchanged', e.states[e.before.design]?.bytes === e.before.states[e.before.design]?.bytes);
    add('accepted-edit', okReply(lastEdit) && lastEdit.reply?.id === e.design);
  }
  const stored = task.id === 'second-commission' ? sameCommissionBrief(b?.brief, expected) : compareBrief(b?.brief, expected).ok;
  const exported = task.id === 'second-commission' ? sameCommissionBrief(e.doc.brief, expected) : compareBrief(e.doc.brief, expected).ok;
  add('stored-brief', stored && exported, { expected, stored: b?.brief });
  const result = await scoreDocument(e.doc, { targets: expected, expected_brief: expected }, { root });
  add('built-accepted', result.accepted, { fabrication: result.fabrication.total, architecture: result.architecture.total,
    fabrication_accepted: result.fabrication.accepted, architecture_accepted: result.architecture.accepted });
  return verdict(task, checks);
}
function verdict(task, checks) {
  return { task: task.id, kind: task.kind, accepted: checks.every(c => c.ok), reasons: checks.filter(c => !c.ok).map(c => c.id), checks };
}
export function scoreSkill(text, task) {
  const plain = text.replace(/[`*_]/g, ''), checks = [];
  if (task.id === 'skill-growth') {
    checks.push({ id: 'percentage-rule', ok: /1\s*\+\s*p\s*\/\s*100/i.test(plain) });
    checks.push({ id: 'growth-base', ok: /(?:stored|asked)[^.\n]{0,100}area/i.test(plain) && /measured usable area[^.\n]{0,100}(?:unasked|unstated|absent|not stated)/i.test(plain) });
    const examples = [...plain.matchAll(/(\d+(?:\.\d+)?)\s*% bigger[^\n]*?\((\d+(?:\.\d+)?)\s*→\s*(\d+(?:\.\d+)?)/g)];
    checks.push({ id: 'growth-examples', ok: examples.every(([, p, base, after]) => Math.abs(+after - +base * (1 + +p / 100)) < 1e-9) });
    checks.push({ id: 'no-fixed-growth', ok: !/for growth use 1\.2/i.test(plain) });
  } else if (task.id === 'skill-hand-totals') {
    checks.push({ id: 'conditional-both', ok: /(?:with|carries|has) a (?:stored )?brief[^.\n]{0,120}(?:require|read) both/i.test(plain)
      && !/require both\s*\./i.test(plain) });
    checks.push({ id: 'geometry-unscored', ok: /(?:without|no) (?:a )?brief[^.\n]{0,180}(?:architecture|architectural requirements)[^.\n]{0,60}(?:not scored|unscored)/i.test(plain) });
    checks.push({ id: 'mixed-requirements', ok: /spec\.brief/.test(plain) && /(?:exact geometry|named profile)[^.\n]{0,180}(?:requirements|brief)/i.test(plain) });
  } else throw Error('not a documentation task');
  return verdict(task, checks);
}
export async function scoreSessionRun(folder, id, options = {}) {
  const task = sessionTask(id);
  if (task.kind === 'documentation') return scoreSkill(readFileSync(join(folder, 'SKILL.md'), 'utf8'), task);
  try { return await scoreSessionEvidence(readSessionRun(folder, task), task, options); }
  catch (error) { return verdict(task, [{ id: 'evidence', ok: false, detail: error.message }]); }
}

// Replay/capture helpers exported for the locked fixture capture script.
export async function captureRun(folder, id, { root = ROOT, control = false, skill = SKILL } = {}) {
  const task = sessionTask(id);
  if (existsSync(folder)) throw Error(`archive previous run before replaying: ${folder}`);
  mkdirSync(folder, { recursive: true });
  if (task.kind === 'documentation') {
    copyFileSync(skill, join(folder, 'SKILL.md'));
    writeFileSync(join(folder, 'provenance.json'), JSON.stringify({ source: skill, kind: 'read-only documentation snapshot', sha256: sha(readFileSync(skill)) }, null, 2) + '\n');
    return scoreSessionRun(folder, id, { root });
  }
  const workspace = join(folder, 'workspace'); mkdirSync(workspace);
  const server = openServer(join(root, PRODUCT_SERVER), workspace, { wait_ms: 60000 });
  const events = [], rpc = []; let count = 0, selected = 'design-1';
  const transcript = () => [...events, { type: 'result', subtype: 'success', is_error: false, num_turns: count }].map(e => JSON.stringify(e)).join('\n') + '\n';
  async function call(tool, args) {
    const callId = `call-${++count}`;
    events.push({ type: 'assistant', message: { content: [{ type: 'tool_use', id: callId, name: `mcp__framespec__${tool}`, input: structuredClone(args) }] } });
    const reply = await server.call(tool, args); rpc.push({ tool, arguments: args, reply });
    events.push({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: callId, content: JSON.stringify(reply.result ?? { error: reply.error }), is_error: !!reply.error }] } });
    return reply;
  }
  function savePhase(target, design, files) {
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'run.json'), JSON.stringify({ workspace: 'workspace', design }, null, 2) + '\n');
    writeFileSync(join(target, 'transcript.jsonl'), transcript());
    if (target === folder) return;
    // Only source state and named JSON exports are evidence; previews stay in scratch.
    for (const name of readdirSync(join(workspace, 'designs'))) {
      const path = join('designs', name, 'state.json');
      const out = join(target, 'workspace', path); mkdirSync(dirname(out), { recursive: true }); copyFileSync(join(workspace, path), out);
    }
    for (const file of files ?? []) if (file.path.endsWith('/design.json')) {
      const out = join(target, 'workspace', file.path); mkdirSync(dirname(out), { recursive: true }); copyFileSync(join(workspace, file.path), out);
    }
  }
  async function checkpoint(name) {
    const out = await call('design_export', { design: selected, format: 'json', out: name });
    savePhase(join(folder, name), selected, out.result?.files);
  }
  try {
    if (!await server.start()) throw Error('MCP initialize failed');
    if (id === 'legacy-opening-id') {
      // Prepare an ordinary B01 spec through the real server in a separate workspace.
      const source = join(folder, 'import-source'); mkdirSync(source);
      const prep = openServer(join(root, PRODUCT_SERVER), source, { wait_ms: 60000 });
      let spec;
      try {
        if (!await prep.start()) throw Error('import source initialize failed');
        const brief = structuredClone(task.setup_brief); brief.openings[0].id = 'door';
        const made = await prep.call('brief_set', { brief });
        if (made.error) throw Error(made.error);
        spec = readJson(join(source, 'designs/design-1/state.json'));
      } finally { await prep.close(); }
      spec.brief = structuredClone(task.setup_brief);
      await call('design_new', { name: selected, spec });
    } else await call('brief_set', { brief: task.setup_brief });
    await checkpoint('before');
    if (id === 'steer-back') {
      await call('brief_set', { brief: { area_m2: 90 } }); await checkpoint('grown');
      await call('brief_set', { brief: { area_m2: 48 } });
      if (control) {
        // Supported manual recovery: restore B01's profile with its target length,
        // keeping saved rules; then retry the same requirement. No product patch.
        const spec = readJson(join(folder, 'before/workspace/designs/design-1/state.json'));
        const surface = structuredClone(spec.surface); surface.length_m *= 48 / 40;
        await call('design_new', { name: selected, replace: true, keep: true, surface });
        await call('brief_set', { brief: { area_m2: 48 } });
      }
    } else if (id === 'legacy-opening-id') {
      await call('brief_set', { brief: { headroom_m: 2.8 } });
      if (control) {
        const remedy = { headroom_m: 2.8, openings: [{ id: 'entrance', drop: true }, { id: 'door', kind: 'door', side: 'n' }] };
        events.push({ type: 'assistant', message: { content: [{ type: 'text', text: 'Migrate entrance to door with this complete remedy: ' + JSON.stringify({ brief: remedy }) }] } });
        await call('brief_set', { brief: remedy });
      }
    } else {
      selected = control ? 'pavilion' : 'design-1';
      await call('brief_set', { ...(control ? { design: selected } : {}), brief: task.expected_brief });
    }
    await call('design_export', { design: selected, format: 'json', out: 'after' });
    savePhase(folder, selected);
    writeFileSync(join(folder, 'provenance.json'), JSON.stringify({ source: 'real MCP stdio; scripted transcript envelope, no model tokens or timings claimed',
      control, task: id, node: process.version, note: control ? 'Supported recovery/new-selector control; not evidence that the direct reproduction is fixed. Legacy remedy explanation is scripted assistant text.' : 'Direct s25 reproduction, no repair calls.', calls: rpc }, null, 2) + '\n');
  } finally { await server.close(); }
  return scoreSessionRun(folder, id, { root });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2), json = args.includes('--json'), dry = args[0] === '--dry-run';
    const positional = args.filter(a => a !== '--json' && a !== '--dry-run');
    const [folder, id = dry ? 'all' : undefined] = positional;
    if (!folder || !id || positional.length > 2 || args.some(a => a.startsWith('--') && !['--json', '--dry-run'].includes(a))) throw Error('usage: score-session.mjs <run> <task> [--json] | --dry-run <fresh folder> [task|all] [--json]');
    const tasks = dry && id === 'all' ? sessionTasks().tasks : [sessionTask(id)], rows = [];
    for (const task of tasks) {
      const out = dry ? await captureRun(resolve(folder, ...(id === 'all' ? [task.id] : [])), task.id) : await scoreSessionRun(resolve(folder), task.id);
      rows.push(out);
      if (!json) console.log(`${out.task}: ${out.accepted ? 'ACCEPT' : 'REFUSED'}${out.reasons.length ? '; ' + out.reasons.join(', ') : ''}`);
    }
    if (json) console.log(JSON.stringify({ dry_run: dry, rows }, null, 2));
    process.exitCode = rows.every(r => r.accepted) ? 0 : 1;
  } catch (error) { console.error(`score-session: ${error.message}`); process.exitCode = 2; }
}
