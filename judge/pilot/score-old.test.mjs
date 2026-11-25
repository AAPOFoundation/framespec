import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareOldGeometry, geometryTasks, oldTask, readOldRun, scoreOldEvidence } from './score-old.mjs';
import { loadContext } from '../lib/api.mjs';
import { scoreDesign } from '../lib/score.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), FIXTURES = join(HERE, 'old-fixtures');
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const manifest = read(join(FIXTURES, 'manifest.json'));
const baseline = read(join(FIXTURES, 'baseline.json'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const evidence = name => baseline.runs.find(r => r.run === name);
const goodOf = task => readOldRun(join(FIXTURES, 'captured', manifest.tasks[task.id].good));
const decision = (doc, task, name) => scoreOldEvidence(doc, task, evidence(name).check_run);

test('six tasks preserve the original sentences, quote every fact and keep 2% tolerances', () => {
  const tasks = geometryTasks().tasks;
  assert.deepEqual(tasks.map(t => t.id), ['vault', 'shell', 'free', 'formfind', 'cage-pavilion', 'cage-ring']);
  const original = read(join(HERE, '../ab/tasks.json'));
  for (const t of original.tasks) assert.equal(oldTask(t.id).prompt, t.prompt);
  for (const task of tasks) for (const fact of task.facts) {
    assert.ok(task.prompt.includes(fact.words), task.id + ':' + fact.id);
    if ('expected_m' in fact || 'expected_mm' in fact) assert.equal(fact.tolerance_rel, .02);
  }
});

test('captured check-run verdicts bind exact export bytes and came from an intact baseline', () => {
  assert.equal(baseline.node, 'v25.9.0');
  for (const row of baseline.runs) {
    assert.equal(hash(readFileSync(join(FIXTURES, 'captured', row.run, 'design.json'))), row.sha256, row.run);
    assert.equal(row.check_run.selftest.intact, true, row.run);
    assert.equal(row.check_run.lock.intact, true, row.run);
    assert.deepEqual(row.check_run.absolute, [], row.run);
  }
});

for (const task of geometryTasks().tasks) {
  const fixture = manifest.tasks[task.id];
  test(task.id + ': saved accepted control honours every stated fact', async () => {
    const { doc } = goodOf(task), r = decision(doc, task, fixture.good);
    assert.equal(r.accepted, true, JSON.stringify(r));
    // Recompute current design rows as well as preserving the actual baseline
    // check-run verdict. Never pretend the intentionally unresealed lock is intact.
    const report = evidence(fixture.good).check_run.reports[0];
    const fresh = await scoreDesign(doc, loadContext({ root: resolve(HERE, '../..'), profile: task.profile }),
      { best: report.best, quarantined: evidence(fixture.good).check_run.selftest.quarantined });
    assert.equal(fresh.accepted, true, JSON.stringify(fresh.rows.filter(r => r.score < .8)));
    assert.equal(fresh.total, report.total);
    assert.equal(fresh.bar, report.bar);
  });
  test(task.id + ': seeded ' + fixture.fault + ' is refused by its geometry fact', () => {
    const { doc } = readOldRun(join(FIXTURES, task.id, 'bad'));
    const r = compareOldGeometry(doc, task);
    assert.equal(r.ok, false);
    assert.equal(r.checks.find(c => c.id === fixture.check)?.ok, false, JSON.stringify(r));
    assert.deepEqual(r.checks.filter(c => !c.ok).map(c => c.id), [fixture.check]);
    // Even an accepted fabrication gate cannot rescue a false geometry fact.
    // This is a composition test, not a claimed check-run verdict for an edited seed.
    const gate = structuredClone(evidence(fixture.good).check_run);
    gate.reports[0].subject = `design:${doc.id}:${task.profile}`;
    assert.equal(scoreOldEvidence(doc, task, gate).accepted, false);
  });
}

test('fabrication, profile and instrument gates remain mandatory', () => {
  const task = oldTask('vault'), { doc } = goodOf(task), captured = evidence(manifest.tasks.vault.good).check_run;
  for (const change of [
    r => { r.code = 1; r.reports[0].accepted = false; },
    r => { r.lock.intact = false; r.absolute = ['changed locked path']; },
    r => { r.selftest.intact = false; },
  ]) {
    const report = structuredClone(captured); change(report);
    assert.equal(scoreOldEvidence(doc, task, report).accepted, false);
  }
  const wrongProfile = structuredClone(doc); wrongProfile.profile = 'robotic-forming';
  assert.ok(scoreOldEvidence(wrongProfile, task, captured).reasons.includes('profile-mismatch'));
});

test('check-run refusal names each failing total without changing acceptance', () => {
  const task = oldTask('vault'), { doc } = goodOf(task), captured = evidence(manifest.tasks.vault.good).check_run;
  for (const [fabrication, architecture, reasons] of [
    [true, false, ['check-run:architecture-below-bar']],
    [false, true, ['check-run:fabrication-below-bar']],
    [false, false, ['check-run:fabrication-below-bar', 'check-run:architecture-below-bar']],
    [true, true, []],
  ]) {
    const checked = structuredClone(captured);
    checked.code = fabrication && architecture ? 0 : 1;
    checked.reports[0].accepted = fabrication;
    checked.reports[0].architecture = { accepted: architecture };
    const result = scoreOldEvidence(doc, task, checked);
    assert.equal(result.accepted, fabrication && architecture);
    assert.deepEqual(result.reasons, reasons);
  }
});

test('dimensions use built frame as well as evaluated surface; stated claims cannot substitute', () => {
  const task = oldTask('vault'), { doc } = goodOf(task);
  for (const m of doc.frame.members) for (const p of [m.start, m.end, m.mid, ...(m.path ?? [])].filter(Boolean)) p[1] *= 1.05;
  const r = compareOldGeometry(doc, task);
  assert.equal(r.checks.find(c => c.id === 'length').ok, false);
  assert.equal(doc.surface.length_m, 9);
});

test('the stated cladding thickness comes from the delivered sheet schedule', () => {
  const task = oldTask('vault'), { doc } = goodOf(task);
  doc.panels.sheet = 'unrecognised-3mm-claim';
  assert.equal(compareOldGeometry(doc, task).checks.find(c => c.id === 'cladding-thickness').ok, false);
});

test('2% is a hard dimension gate, including about; no broad A/B fit score is used', () => {
  const task = oldTask('vault'), original = goodOf(task).doc;
  for (const [factor, expected] of [[1.019, true], [1.021, false]]) {
    const d = structuredClone(original); d.surface.length_m *= factor;
    for (const m of d.frame.members) for (const p of [m.start, m.end, m.mid, ...(m.path ?? [])].filter(Boolean)) p[1] *= factor;
    assert.equal(compareOldGeometry(d, task).checks.find(c => c.id === 'length').ok, expected);
  }
});

test('a single-curved net cannot pass by retaining the formfind label', () => {
  const task = oldTask('formfind'), d = goodOf(task).doc;
  const middle = d.surface.control[Math.floor(d.surface.control.length / 2)];
  for (const row of d.surface.control) row.forEach((p, j) => { p[2] = middle[j][2]; });
  assert.equal(compareOldGeometry(d, task).checks.find(c => c.id === 'curvature').ok, false);
});

test('an entrance claim without a long-side ground-connected opening is refused', () => {
  const task = oldTask('cage-pavilion'), d = goodOf(task).doc;
  d.surface.remove = ['bottom-*'];
  d.brief = { use: 'pavilion', openings: [{ id: 'entrance', kind: 'door', side: 'n', width_m: 2, height_m: 2.1 }] };
  assert.equal(compareOldGeometry(d, task).checks.find(c => c.id === 'entrance').ok, false);
  d.surface.remove = ['bottom-*', 'x0-0-0'];
  assert.equal(compareOldGeometry(d, task).checks.find(c => c.id === 'entrance').ok, false, 'short-side door is not a long-side entrance');
  d.surface.remove = ['bottom-*', 'y0-1-1'];
  assert.equal(compareOldGeometry(d, task).checks.find(c => c.id === 'entrance').ok, false, 'raised window is not a ground-connected entrance');
});

test('all saved old runs have a reproducible result; the observed bad routes stay refused', () => {
  const saved = read(join(FIXTURES, 'saved-runs.json'));
  const rows = baseline.runs.filter(r => r.run.startsWith('old-'));
  assert.equal(rows.length, 32);
  assert.deepEqual(saved.runs.map(r => r.run), rows.map(r => r.run));
  for (const row of rows) {
    const d = readOldRun(join(FIXTURES, 'captured', row.run)).doc;
    const result = scoreOldEvidence(d, oldTask(row.task), row.check_run);
    const stored = saved.runs.find(r => r.run === row.run);
    assert.equal(result.accepted, stored.accepted, row.run);
    // R55 replaces only the ambiguous label; the captured decisions and geometry reasons stay pinned.
    const report = row.check_run.reports[0];
    const reasons = stored.reasons.flatMap(reason => reason !== 'check-run:below-bar' ? [reason] : [
      ...(!report.accepted ? ['check-run:fabrication-below-bar'] : []),
      ...(report.architecture?.accepted === false ? ['check-run:architecture-below-bar'] : []),
    ]);
    assert.deepEqual(result.reasons, reasons, row.run);
  }
  for (const name of ['old-vault-233224', 'old-shell-233554', 'old-free-233856', 'old-formfind-234046',
    'old-cage-pavilion-234247', 'old-cage-pavilion-022420']) {
    assert.equal(saved.runs.find(r => r.run === name).accepted, false, name);
  }
});
