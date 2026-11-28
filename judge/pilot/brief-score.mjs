// The pilot's task comparison and steering rules. No product imports or modified check rows.
// Both totals use the same judge functions/context/ratchet as check-run's design suite.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { JUDGE, loadContext, readJson } from '../lib/api.mjs';
import { briefFault, clearHeight, headroomOf, measureBrief, openingOf, skinMesh } from '../lib/brief.mjs';
import { scoreArchitecture, scoreDesign } from '../lib/score.mjs';
import { readTranscript } from './metrics.mjs';

// ab/brief-tasks.json is outside the old lock-paths list. Pin its exact bytes in this
// already covered pilot/ file, so the orchestrator's normal reseal also seals these tasks.
const TASK_SHA256 = '6b9adc073ac9502e986f89e2e2d78901ee7f3f1c5578bd82460a187f8955f886';
export function taskFile() {
  const bytes = readFileSync(join(JUDGE, 'ab/brief-tasks.json'));
  if (createHash('sha256').update(bytes).digest('hex') !== TASK_SHA256) throw Error('brief-tasks.json differs from its pinned task digest');
  return JSON.parse(bytes);
}
export function taskOf(id) {
  const file = taskFile(), task = [...file.tasks, ...file.steering].find(t => t.id === id);
  if (!task) throw Error(`unknown brief task ${id}`);
  return task;
}

// Explicit defaults and array ordering do not change the brief's meaning. Extra
// constraints do: compare the complete normalized fields, not just a subset.
function normalized(brief) {
  return { ...brief, ...(brief.plan_m ? { plan_m: [...brief.plan_m].sort((a, b) => a - b) } : {}), headroom_m: headroomOf(brief), form: [...(brief.form ?? [])].sort(),
    openings: (brief.openings ?? []).map(openingOf).sort((a, b) => a.id.localeCompare(b.id)),
    ...(brief.site ? { site: { ...brief.site, long_axis: brief.site.long_axis ?? 'any' } } : {}) };
}
export function compareBrief(stored, expected, thresholds = readJson(join(JUDGE, 'thresholds.json'))) {
  const fault = briefFault(stored); if (fault) return { ok: false, differences: [fault] };
  const tolerance = thresholds.brief.agreement, differences = [];
  function visit(got, want, path) {
    if (typeof want === 'number') {
      const tol = /^brief\.(?:plan_m\[\d+\]|diameter_m)$/.test(path) ? thresholds.checks['brief-site'].params.plan_full_m : path.endsWith('area_m2') ? tolerance.area_rel * Math.abs(want) :
        /(?:_m(?:\[\d+\])?)$/.test(path) ? tolerance.length_m : 0;
      if (!Number.isFinite(got) || Math.abs(got - want) > tol + 1e-12) differences.push(path);
    } else if (want && typeof want === 'object') {
      if (!got || typeof got !== 'object' || Array.isArray(got) !== Array.isArray(want)) { differences.push(path); return; }
      for (const key of new Set([...Object.keys(got), ...Object.keys(want)])) {
        const next = Array.isArray(want) ? `${path}[${key}]` : `${path}.${key}`;
        if (!Object.hasOwn(got, key) || !Object.hasOwn(want, key)) differences.push(next); else visit(got[key], want[key], next);
      }
    } else if (got !== want) differences.push(path);
  }
  visit(normalized(stored), normalized(expected), 'brief');
  return { ok: !differences.length, differences };
}
export function targetDocument(doc, task) {
  // The product's measured record is retained verbatim: substituting the task must
  // never repair a false record or make an easier stored brief authoritative.
  return { ...doc, brief: structuredClone(task.targets) };
}
export async function scoreDocument(doc, task, { root, data, quarantined = [] } = {}) {
  const ctx = loadContext({ root, data, profile: doc.profile }), target = targetDocument(doc, task);
  const best = readJson(join(JUDGE, 'ratchet.json')).best[`design:${doc.id ?? 'unnamed'}:${ctx.profile.id}`] ?? null;
  const fabrication = await scoreDesign(target, ctx, { best, quarantined });
  const architecture = await scoreArchitecture(target, ctx, { quarantined });
  const stored_brief = compareBrief(doc.brief, task.expected_brief, ctx.thresholds);
  return { accepted: fabrication.accepted && architecture.accepted && stored_brief.ok, fabrication, architecture, stored_brief };
}

export function steeringMeasures(doc, targets) {
  const target = targetDocument(doc, { targets }), J = measureBrief(target), mesh = skinMesh(doc.surface), b = mesh.bounds;
  const [short, long] = [J.plan_m.ew, J.plan_m.ns].sort((a, c) => a - c);
  const out = { ...J, clear_height_m: clearHeight(mesh, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2), plan_short_m: short, plan_long_m: long };
  for (const o of J.openings) for (const key of ['clear_width_m', 'clear_height_m', 'sill_m']) out[`openings.${o.id}.${key}`] = o[key];
  return out;
}
export function steeringCheck(before, after, task, metrics) {
  const thresholds = readJson(join(JUDGE, 'thresholds.json')), tolerance = thresholds.brief.agreement;
  const a = steeringMeasures(before, task.setup_brief), b = steeringMeasures(after, task.targets), asked = task.measure;
  let target, got, on_target;
  if (asked.key === 'clear_height_m') {
    target = a.clear_height_m + asked.delta_m; got = b.clear_height_m;
    on_target = Number.isFinite(got) && Math.abs(got - target) <= tolerance.length_m + 1e-12;
  } else if (asked.key === 'usable_m2') {
    target = a.usable_m2 * asked.factor; got = b.usable_m2;
    on_target = Number.isFinite(got) && Math.abs(got / target - 1) <= thresholds.checks['brief-floor-area'].params.full_rel + 1e-12;
  } else {
    const old = a.openings.find(o => o.id === 'door'), door = b.openings.find(o => o.id === 'door');
    // A field edit alone cannot move a door: test the requested west passage on
    // both skins and require that it newly passes (orientation is part of the skin's compass frame).
    const oldWest = measureBrief(targetDocument(before, task)).openings.find(o => o.id === 'door');
    target = asked.value; got = door?.side;
    on_target = old?.pass === true && old.side !== target && oldWest?.pass === false && door?.pass === true && got === target;
  }
  const held = task.hold.measures.map(key => {
    const was = a[key], now = b[key], allowance = Math.abs(was) * task.hold.relative;
    return { measure: key, before: was, after: now, relative: was ? Math.abs(now - was) / Math.abs(was) : null,
      ok: Number.isFinite(was) && Number.isFinite(now) && Math.abs(now - was) <= (was === 0 ? tolerance.length_m : allowance) + 1e-12 };
  });
  const site_ok = !asked.site_fit || (b.site_overrun_m !== null && b.site_overrun_m <= thresholds.checks['brief-site'].params.full_m);
  const calls_ok = metrics.calls <= task.max_calls && metrics.unanswered.length === 0;
  return { ok: on_target && site_ok && calls_ok && held.every(h => h.ok), calls: metrics.calls, max_calls: task.max_calls,
    calls_ok, target: { measure: asked.key, wanted: target, got, ok: on_target }, site_ok, held };
}

// In-memory fixture entry point, also used after a live run has been exported.
// Missing exports fail before scoring; fixture tests never spawn check-run/selftest.
export async function scoreEvidence({ doc, transcript, exported, before }, task, options = {}) {
  const metrics = readTranscript(transcript), reasons = [];
  if (!doc || !exported || !metrics.export.present) reasons.push('no export');
  if (metrics.faults.length) reasons.push(...metrics.faults);
  if (reasons.length) return { task: task.id, accepted: false, reasons, metrics };
  const score = await scoreDocument(doc, task, options);
  if (!score.stored_brief.ok) reasons.push('stored brief differs from task');
  if (!score.fabrication.accepted) reasons.push('fabrication below bar');
  if (!score.architecture.accepted) reasons.push('architecture below bar');
  let baseline, steering;
  if (task.base) {
    if (!before) reasons.push('missing pre-sentence B01 run');
    else if (!before.doc || !before.exported) reasons.push('pre-sentence B01 has no export');
    else {
      baseline = await scoreEvidence(before, { id: task.base, targets: task.setup_brief, expected_brief: task.setup_brief }, options);
      if (!baseline.accepted) reasons.push('pre-sentence B01 is not accepted');
      steering = steeringCheck(before.doc, doc, task, metrics);
      if (!steering.ok) reasons.push('steering target, hold or call limit failed');
    }
  }
  return { task: task.id, reasons, ...score, ...(baseline ? { baseline } : {}), ...(steering ? { steering } : {}), metrics,
    // The suite acceptance alone must not overwrite export/baseline/steering gates.
    accepted: !reasons.length };
}
