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
    assert.equal(card.accepted, true); assert.ok(Number.isFinite(card.total));
    assert.ok(card.total >= card.bar);
    assert.equal(JSON.stringify(built(a.spec)), JSON.stringify(a));
  });
}

test('free-form under conventional fabrication names the limiting check', async () => {
  const doc = built(specFor(jobs.find((j: any) => j.id === 'free')));
  const card = await scoreDesign(doc, loadContext({ root, profile: 'conventional-2026' }));
  assert.equal(card.accepted, false); assert.ok(card.limited_by);
  assert.ok(card.rows.some((r: any) => r.id === card.limited_by && r.score < 1));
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
  // The built panels are the panelisation with each panel's process recorded (modules/rationalise).
  const recorded = (bays: any) => reg.get('rationalise').api!.rationalise(doc.surface, api.panelise(doc.surface, spec.panels, bays, profile), profile);
  assert.deepEqual(doc.panels, recorded(doc.frame.rules));
  const { frame, ...unframed } = spec;
  assert.deepEqual(built(unframed).panels, recorded(null));
});

test('normalised surface and canonical spec ignore input key order', () => {
  const a = built(specFor(jobs[0]));
  const reverse = (v: any): any => Array.isArray(v) ? v.map(reverse) : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).reverse().map(([k, value]) => [k, reverse(value)])) : v;
  assert.equal(JSON.stringify(built(reverse(a.spec))), JSON.stringify(a));
});

test('4.2 m at 0.7 m uses six bays and panelling inherits exact stations', () => {
  const input = specFor(jobs[0]);
  input.surface = { kind: 'extrude', length_m: 4.2, profile: { start: [0, 0], segments: [{ to: [2, 0] }] } };
  input.frame = { ...input.frame!, rib_spacing_m: 0.7, purlin_spacing_m: 1 };
  const doc = buildDoc(input, reg);
  assert.equal(doc.frame.layout.v_bays, 6); assert.equal(doc.frame.counts.ribs, 7);
  assert.ok(Math.abs(doc.frame.rules.rib_spacing_m - 0.7) < 1e-12);
  const ys = new Set(doc.frame.members.filter(m => m.role === 'rib').map(m => Math.round(m.start[1] * 1e9)));
  for (const p of doc.panels.items) if (p.kind !== 'double') for (const c of p.corners) assert.ok(ys.has(Math.round(c[1] * 1e9)));
});

test('closed and reversed crowns share a sheet-limited ring, a flat disc and every touching connection', () => {
  for (const profile of ['conventional-2026', 'robotic-forming']) for (const reverse of [false, true]) {
    const input = specFor(jobs.find((j: any) => j.id === 'cone'));
    input.profile = profile;
    input.surface = { kind: 'revolve', sweep_deg: 360, profile: { start: reverse ? [0, 0.01] : [3, 0],
      segments: [{ to: reverse ? [3, 0] : [0, 0.01] }] } };
    const doc = buildDoc(input, reg), radius = profile === 'robotic-forming' ? 0.3 : 0.7112;
    const caps = doc.panels.items.filter(p => p.kind === 'flat' && 'disc' in p) as any[];
    assert.equal(caps.length, 1); assert.equal(caps[0].disc.radius_m, radius);
    // The corners are the joint-centre square round the disc; the cut blank deducts the 0.01 m joint once per dimension.
    assert.ok(Math.abs(caps[0].developed.width_m - (2 * radius - 0.01)) < 1e-12); assert.ok(Math.abs(caps[0].developed.length_m - (2 * radius - 0.01)) < 1e-12);
    assert.ok(Math.abs(caps[0].area_m2 - Math.PI * radius ** 2) < 1e-12);
    const rings = doc.frame.members.filter(m => m.role === 'ring' && m.shape === 'arc' && Math.abs(m.radius_m - radius) < 1e-8);
    assert.ok(rings.length > 2);
    const dist = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]!));
    for (const m of doc.frame.members.filter(m => m.role === 'rafter')) {
      const end = reverse ? m.start : m.end;
      if (Math.abs(Math.hypot(end[0], end[1]) - radius) < 1e-8) {
        assert.ok(doc.connections.some(c => c.members.includes(m.id) && c.members.some(id => rings.some(r => r.id === id))));
      }
      assert.ok(Math.hypot(m.start[0], m.start[1]) >= radius - 1e-8);
      assert.ok(Math.hypot(m.end[0], m.end[1]) >= radius - 1e-8);
    }
    for (const p of doc.panels.items.filter(p => p.kind !== 'flat' && p.kind !== 'double')) {
      for (const c of p.corners) assert.ok(Math.hypot(c[0], c[1]) >= radius - 1e-8);
    }
    for (const a of doc.frame.members) for (const b of doc.frame.members) if (a.id < b.id) {
      for (const p of [a.start, a.end]) if ([b.start, b.end].some(q => dist(p, q) < 1e-8)) {
        assert.ok(doc.connections.some(c => c.members.includes(a.id) && c.members.includes(b.id) && dist(c.at, p) < 1e-8));
      }
    }
  }
});

test('document cache avoids rebuilding, preserves id, and calls the structure module with its note', () => {
  const counts = { frame: 0, panelise: 0, purlin: 0 };
  const observed = { ...reg, get(id: string) {
    const module = reg.get(id), methods = id === 'framing' ? ['frame'] : id === 'panels' ? ['panelise'] : id === 'structure' ? ['purlin'] : [];
    const api = { ...module.api };
    for (const key of methods) api[key] = (...args: any[]) => {
      counts[key as keyof typeof counts]++;
      return module.api![key](...args);
    };
    return { ...module, api };
  } };
  const input = specFor(jobs[0]), first = buildDoc(input, observed), before = { ...counts };
  assert.ok(before.frame && before.panelise && before.purlin);
  const second = buildDoc(first.spec, observed), renamed = buildDoc({ ...first.spec, id: 'another' }, observed);
  assert.equal(second, first); assert.equal(renamed.id, 'another'); assert.equal(renamed.spec.id, 'another');
  assert.deepEqual(counts, before); assert.ok(Object.isFrozen(second));
  assert.match(first.structure.note, /Simply supported uniform load/);
  assert.ok(first.structure.purlins.length);
  buildDoc({ ...input, frame: { ...input.frame!, rib_spacing_m: 1.5 } }, observed);
  assert.equal(counts.frame, before.frame + 1);
});

test('raw control nets and missing arc sides are refused before geometry evaluation', () => {
  const input = specFor(jobs[0]);
  const control = Array.from({ length: 65 }, () => Array.from({ length: 4 }, () => [0, 0, 0]));
  assert.throws(() => buildDoc({ ...input, surface: { kind: 'patch', control } } as Spec, reg), /65 x 4 exceeds limit 64 x 64/);
  assert.throws(() => buildDoc({ ...input, surface: { kind: 'extrude', length_m: 3,
    profile: { start: [0, 0], segments: [{ to: [2, 0], radius_m: 2 }] } } }, reg), /bulge: arc side is missing; set left or right/);
});

test('curved dome reports fallback before framing and refuses a cap beyond tolerance', () => {
  const input = specFor(jobs.find((j: any) => j.id === 'cone'));
  input.surface = { kind: 'revolve', sweep_deg: 360, profile: { start: [2, 0],
    segments: [{ to: [0, 2], radius_m: 2, bulge: 'right' }] } };
  const { panels, frame, ...bare } = input, initial = buildDoc(bare, reg);
  assert.match(initial.notes.join(' '), /0.3 m fallback/);
  assert.throws(() => buildDoc({ ...bare, frame }, reg), /crown skin departs.*allowance 0\.005000 m \(ring slope 20\.8 deg exceeds the 15 deg sagitta limit\)/);
  assert.throws(() => buildDoc(input, reg), /crown skin departs.*allowance 0\.005000 m \(ring slope 20\.8 deg exceeds the 15 deg sagitta limit\)/);
});
