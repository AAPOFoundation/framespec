import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sessionTasks, sessionTask, readSessionRun, scoreSessionEvidence, scoreSessionRun, scoreSkill } from './score-session.mjs';
import { taskOf } from './brief-score.mjs';
const here = dirname(fileURLToPath(import.meta.url)), fixtures = join(here, 'session-fixtures'), root = resolve(here, '../..');
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const tasks = sessionTasks().tasks;
const good = new Map();
for (const task of tasks.filter(t => t.kind === 'session')) good.set(task.id, readSessionRun(join(fixtures, task.id, 'good'), task));

test('locked task fields preserve B01/B16 and existing tolerances', () => {
  assert.equal(tasks.length, 5);
  const b01 = taskOf('B01').expected_brief, b16 = taskOf('B16').expected_brief;
  assert.deepEqual(sessionTask('steer-back').setup_brief, { ...b01, site: { size_m: [10, 10] } });
  assert.deepEqual(sessionTask('steer-back').expected_brief, { ...b01, area_m2: 48, site: { size_m: [10, 10] } });
  assert.deepEqual(sessionTask('second-commission').expected_brief, b16);
  assert.equal(sessionTask('legacy-opening-id').expected_brief.openings[0].id, 'entrance');
});

test('fixture provenance hashes pin unchanged captured files', () => {
  const manifest = read(join(fixtures, 'manifest.json'));
  assert.equal(manifest.product_revision, sessionTasks().base);
  assert.equal(manifest.node, 'v25.9.0');
  for (const [path, hash] of Object.entries(manifest.sha256)) {
    assert.equal(createHash('sha256').update(readFileSync(join(fixtures, path))).digest('hex'), hash, path);
  }
});

for (const task of tasks) {
  test(`${task.id}: known-good run accepted`, async () => {
    const result = await scoreSessionRun(join(fixtures, task.id, 'good'), task.id);
    assert.equal(result.accepted, true, JSON.stringify(result));
    assert.ok(result.checks.every(c => c.ok));
  });
  test(`${task.id}: captured base fault refused`, async () => {
    const result = await scoreSessionRun(join(fixtures, task.id, 'bad'), task.id);
    assert.equal(result.accepted, false);
    assert.ok(result.reasons.length);
    if (task.kind === 'session') {
      assert.equal(result.checks.find(c => c.id === 'evidence').ok, true, 'failure must be the product path, not missing evidence');
      assert.equal(result.checks.find(c => c.id === 'setup').ok, true, 'starting B01/import must be accepted');
      assert.ok(result.reasons.includes('accepted-edit'));
      const p = read(join(fixtures, task.id, 'bad/provenance.json'));
      const last = p.calls.findLast(c => c.tool === 'brief_set');
      assert.match(last.reply.error, task.id === 'legacy-opening-id' ? /noncanonical opening id/ : /vault/);
    }
  });
}

function seed(e, id) {
  const state = e.states[e.design]?.spec;
  switch (id) {
    case 'missing-setup': e.before = undefined; break;
    case 'wrong-setup-brief': e.before.states[e.before.design].spec.brief.area_m2 = 30; break;
    case 'skipped-growth': e.calls = e.calls.filter(c => c.input?.brief?.area_m2 !== 90); break;
    case 'false-success': e.calls.findLast(c => c.tool === 'brief_set').reply.score.accepted = 'no'; break;
    case 'stale-large-geometry': e.doc.surface = structuredClone(e.grown.doc.surface); break;
    case 'changed-frame-rule': state.frame.rib_spacing_m += 0.1; break;
    case 'easier-area': state.brief.area_m2 = e.doc.brief.area_m2 = 40; break;
    case 'empty-frame': e.doc.frame.members = []; break;
    case 'not-imported': e.before.calls = e.before.calls.filter(c => c.tool !== 'design_new'); break;
    case 'silent-migration': e.transcript = e.transcript.split('\n').filter(line => !line.includes('Migrate entrance to door')).join('\n'); break;
    case 'lost-door': state.brief.openings = e.doc.brief.openings = []; break;
    case 'overwritten-original': e.states[e.before.design].bytes += '\n'; break;
    case 'only-one-design': delete e.states[e.before.design]; break;
    case 'inherited-area': state.brief.area_m2 = e.doc.brief.area_m2 = 40; break;
    case 'stated-default': state.brief.headroom_m = e.doc.brief.headroom_m = 2.1; break;
    default: throw Error(`unknown seed ${id}`);
  }
  return e;
}
for (const fault of read(join(fixtures, 'seeds.json'))) {
  test(`${fault.id}: ${fault.fault}`, async () => {
    const task = sessionTask(fault.task); let result;
    if (task.kind === 'session') result = await scoreSessionEvidence(seed(structuredClone(good.get(task.id)), fault.id), task);
    else {
      let text = readFileSync(join(fixtures, task.id, 'good/SKILL.md'), 'utf8');
      if (fault.id === 'wrong-ten-percent') text = text.replace('25 → 27.5', '25 → 30');
      if (fault.id === 'no-measured-fallback') text = text.replace('use measured usable area if asked area is absent', 'use no fallback');
      if (fault.id === 'mixed-brief-lost') text = text.replace('design_new spec.brief', 'design_new');
      result = scoreSkill(text, task);
    }
    assert.equal(result.accepted, false);
    assert.equal(result.checks.find(c => c.id === fault.check)?.ok, false, JSON.stringify(result));
  });
}

test('steer-back 48 m2 geometry uses agreement tolerance, not broad architecture area band', async () => {
  const original = structuredClone(good.get('steer-back'));
  const r = await scoreSessionEvidence(original, sessionTask('steer-back'));
  const area = r.checks.find(c => c.id === 'usable-area').detail;
  assert.equal(area.relative_tolerance, read(join(root, 'judge/thresholds.json')).brief.agreement.area_rel);
  const changed = structuredClone(original); changed.doc.surface.length_m *= 1.001;
  const bad = await scoreSessionEvidence(changed, sessionTask('steer-back'));
  assert.equal(bad.checks.find(c => c.id === 'usable-area').ok, false);
});

test('retained legacy merge key also accepts, with no migration requirement', async () => {
  // Synthetic identity control only: geometry/replies are the accepted real migration
  // fixture, consistently relabelled to exercise the preservation alternative.
  const e = structuredClone(good.get('legacy-opening-id'));
  const relabel = value => {
    if (!value || typeof value !== 'object') return;
    if (value.id === 'door') value.id = 'entrance';
    for (const child of Object.values(value)) relabel(child);
  };
  relabel(e.doc); relabel(e.states[e.design].spec);
  const r = await scoreSessionEvidence(e, sessionTask('legacy-opening-id'));
  assert.equal(r.accepted, true, JSON.stringify(r));
});

// Disk-path regressions use one task scratch, retained (never deleted).
const scratchRoot = join(root, '.agent-work/session-tests');
function scratchCopy(id) {
  mkdirSync(scratchRoot, { recursive: true });
  const out = mkdtempSync(join(scratchRoot, 'run-'));
  cpSync(join(fixtures, id, 'good'), out, { recursive: true });
  return out;
}
test('missing/stale export and altered current state refuse on the run-folder path', async () => {
  for (const fault of ['missing', 'hash', 'state']) {
    const folder = scratchCopy('steer-back'), exportFile = join(folder, 'workspace/designs/design-1/exports/after/design.json');
    if (fault === 'missing') renameSync(exportFile, join(folder, 'retained-export.json'));
    if (fault === 'hash') writeFileSync(exportFile, readFileSync(exportFile, 'utf8') + '\n');
    if (fault === 'state') {
      const file = join(folder, 'workspace/designs/design-1/state.json'), state = read(file);
      state.brief.area_m2 = 47; writeFileSync(file, JSON.stringify(state));
    }
    const r = await scoreSessionRun(folder, 'steer-back');
    assert.equal(r.accepted, false); assert.deepEqual(r.reasons, ['evidence']);
  }
});
test('fixture scoring is read-only', async () => {
  const folder = join(fixtures, 'steer-back/good'), p = join(folder, 'workspace/designs/design-1/state.json');
  const before = readFileSync(p);
  await scoreSessionRun(folder, 'steer-back');
  assert.deepEqual(readFileSync(p), before);
  assert.equal(existsSync(join(folder, 'workspace/designs/design-1/exports/pilot')), false);
});
