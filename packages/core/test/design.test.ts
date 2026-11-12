import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildDoc, registry } from '../src/design.ts';
import { NOTICE, specHash } from '../src/model.ts';
import type { DesignDoc, Spec } from '../src/model.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign } from '../../../judge/lib/score.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const jobs = JSON.parse(readFileSync(new URL('../../../judge/jobs.json', import.meta.url), 'utf8')).jobs;
const reg = await registry();
const specFor = (job: any): Spec => ({ id: job.id, profile: job.steps[0][1].profile ?? 'conventional-2026',
  surface: job.steps[0][1].surface, frame: job.steps[1][1], panels: { joint_m: 0.01, ...job.steps[2][1] } });
const built = (spec: Spec) => buildDoc(spec, reg) as DesignDoc & { spec: Spec };
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze); }
  return value;
}

test('registry caches the initialized modules', async () => {
  assert.equal(await registry(), reg);
  assert.ok(reg.ids().includes('export'));
});

for (const job of jobs) {
  test(`${job.id}: deterministic document and honest profile score`, async () => {
    const spec = freeze(specFor(job)), before = JSON.stringify(spec), a = built(spec), b = built(spec);
    assert.equal(JSON.stringify(a), JSON.stringify(b)); assert.equal(JSON.stringify(spec), before);
    assert.equal(a.spec_hash, specHash(a.spec)); assert.equal(a.framespec, 1); assert.equal(a.notice, NOTICE);
    assert.deepEqual(a.units, { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }); assert.equal(a.region, 'AU');
    const card = await scoreDesign(a, loadContext({ root, profile: spec.profile }));
    if (job.id === 'vault' || job.id === 'cone') {
      assert.ok(card.total >= 0.8); assert.equal(card.accepted, true);
    } else {
      // The dispatch ruling permits these known judge-side limitations; never tune the job to pass.
      assert.equal(card.accepted, false); assert.ok(Number.isFinite(card.total));
      assert.ok(card.rows.some((row: any) => row.id === card.limited_by && row.score < 1));
    }
    assert.equal(JSON.stringify(built(a.spec)), JSON.stringify(a));
  });
}

test('free-form under conventional fabrication names the limiting check', async () => {
  const doc = built(specFor(jobs.find((j: any) => j.id === 'free')));
  const card = await scoreDesign(doc, loadContext({ root, profile: 'conventional-2026' }));
  assert.equal(card.accepted, false); assert.ok(card.limited_by);
  assert.ok(card.rows.some((r: any) => r.id === card.limited_by));
});

test('unframed and unpanelled document has empty schedules and preliminary live loads', () => {
  const { frame, panels, profile, ...input } = specFor(jobs[0]);
  const doc = built(input as Spec), catalog = reg.get('catalog').api!;
  assert.equal(doc.profile, 'conventional-2026'); assert.deepEqual(doc.frame.members, []);
  assert.deepEqual(doc.frame.supports, []); assert.deepEqual(doc.connections, []); assert.deepEqual(doc.panels.items, []);
  assert.deepEqual(doc.loads, { preliminary: true, roof_live_kpa: catalog.limit('prelim.roof_live_kpa'), cladding_dead_kpa: 0 });
});

test('sheet thickness in millimetres produces dead load in kPa rounded to six places', () => {
  const spec = specFor(jobs[0]), doc = built(spec), catalog = reg.get('catalog').api!;
  const profile = reg.get('profiles').api!.get(spec.profile);
  const expected = Number((catalog.limit('cladding.density_kg_m3', profile) * 9.81 *
    catalog.sheet(spec.panels!.sheet).thickness_mm / 1e6).toFixed(6));
  assert.equal(doc.loads.cladding_dead_kpa, expected); assert.equal(doc.loads.preliminary, true);
});

test('panelisation receives the realized frame bays and supports a design without framing', () => {
  const spec = specFor(jobs[0]), doc = built(spec), api = reg.get('panels').api!, profile = reg.get('profiles').api!.get(spec.profile);
  assert.deepEqual(doc.panels, api.panelise(doc.surface, spec.panels, doc.frame.rules, profile));
  const { frame, ...unframed } = spec;
  assert.deepEqual(built(unframed).panels, api.panelise(doc.surface, spec.panels, null, profile));
});

test('normalised surface and canonical spec ignore input key order', () => {
  const a = built(specFor(jobs[0]));
  const reverse = (v: any): any => Array.isArray(v) ? v.map(reverse) : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).reverse().map(([k, value]) => [k, reverse(value)])) : v;
  assert.equal(JSON.stringify(built(reverse(a.spec))), JSON.stringify(a));
});
