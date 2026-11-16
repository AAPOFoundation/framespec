import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadModules } from '../src/registry.ts';
import { NOTICE } from '../src/model.ts';
import type { Member, Point3 } from '../src/model.ts';
import framing from '../src/modules/framing/module.ts';
import type { Frame, Rules, Surface } from '../src/modules/framing/module.ts';
import surface from '../src/modules/surface/module.ts';
import catalog from '../src/modules/catalog/module.ts';
import curve from '../src/modules/curve/module.ts';
import { buildDoc } from '../src/design.ts';
import { scoreDesign } from '../../../judge/lib/score.mjs';
import { loadContext } from '../../../judge/lib/api.mjs';

const registry = await loadModules();
const root = fileURLToPath(new URL('../../../', import.meta.url));
const jobs = JSON.parse(readFileSync(new URL('../../../judge/jobs.json', import.meta.url), 'utf8')).jobs;
const rules: Rules = { rib_section: 'SHS100x100x5.0', rib_spacing_m: 3, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.2 };
const near = (actual: number, expected: number, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected} (tol ${tolerance})`);
const distance = (a: Point3, b: Point3) => Math.hypot(...a.map((value, i) => value - b[i]!));
const pointNear = (a: Point3, b: Point3) => near(distance(a, b), 0);
const build = (input: unknown, requested: Rules = rules) => framing.api.frame(surface.api.normalise(input), requested);
const barrel = surface.api.normalise({ kind: 'extrude', arch: { span_m: 6, rise_m: 2.4 }, length_m: 9 });
const revolve = (sweep_deg = 360, radius_m = 0.2): Surface => ({ kind: 'revolve', sweep_deg,
  profile: { start: [radius_m, 0], segments: [{ to: [radius_m / 2, 1] }] } });
const ringRules = { ...rules, rib_section: 'SHS75x75x4.0', rib_spacing_m: 2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1 };
const plane = surface.api.normalise({ kind: 'patch', size_m: [6, 4], heights_m: Array.from({ length: 4 }, () => [0, 0, 0, 0]) });
const doc = (s: Surface, frame: Frame, id = 'test') => ({ framespec: 1, id, region: 'unspecified',
  units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, surface: s, frame,
  panels: { sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01, items: [] }, connections: frame.connections,
  loads: { preliminary: true, roof_live_kpa: 0.25, cladding_dead_kpa: 0 }, notice: NOTICE });
const score = (s: Surface, f: Frame, profile = 'conventional-2026') => scoreDesign(doc(s, f), loadContext({ root, profile }));
const row = (result: any, id: string) => {
  const found = result.rows.find((r: any) => r.id === id);
  assert.ok(found, `missing judge row ${id}`);
  return found;
};
function arcBounds(f: Frame): void {
  for (const m of f.members) if (m.shape === 'arc') {
    assert.ok(m.length_m > 0 && Number.isFinite(m.radius_m));
    assert.ok(m.length_m / m.radius_m <= 2 * Math.PI / 3 + 1e-12, m.id);
    assert.ok(distance(m.start, m.end) > 0, m.id);
    assert.ok(distance(m.start, m.mid) > 0 && distance(m.mid, m.end) > 0, m.id);
  }
}
function checkConnections(f: Frame): void {
  const members = new Map(f.members.map(m => [m.id, m]));
  for (const c of f.connections) {
    assert.equal(c.type, 'unresolved');
    assert.equal(c.members.length, 2);
    assert.notEqual(c.members[0], c.members[1]);
    assert.ok(c.members.every(id => members.has(id)));
  }
  for (const m of f.members.filter(m => m.role === 'purlin' || m.role === 'ring')) for (const end of [m.start, m.end]) {
    assert.ok(f.connections.some(c => c.members.includes(m.id) && distance(c.at, end) < 1e-9 &&
      c.members.some(id => ['rib', 'rafter'].includes(members.get(id)!.role))), `${m.id} has an unconnected end`);
  }
}

test('registry discovers framing and its declared dependencies', () => {
  assert.equal(registry.get('framing'), framing);
  assert.equal(framing.kind, 'framing');
  assert.deepEqual(framing.requires, ['catalog', 'curve', 'surface', 'profiles', 'cage']);   // cage: the frame of a cage surface (fs-cage-skin)
});

for (const job of jobs) test(`${job.id}: reference frame meets each applicable fabrication and connectivity row`, async () => {
  const initial = job.steps.find(([tool]: string[]) => tool === 'design_new')[1];
  const requested = job.steps.find(([tool]: string[]) => tool === 'frame_set')[1];
  const s = surface.api.normalise(initial.surface), f = framing.api.frame(s, requested);
  const result = await score(s, f, initial.profile ?? 'conventional-2026');
  for (const id of ['section-in-catalog', 'member-shape-allowed', 'member-stock-length', 'member-claims', 'load-path']) {
    assert.ok(row(result, id).score >= 0.9, `${id}: ${JSON.stringify(row(result, id))}`);
  }
  if (f.members.some(m => m.shape === 'arc')) assert.ok(row(result, 'member-roll-radius').score >= 0.9);
  if (f.members.some(m => m.shape === 'spline')) assert.ok(row(result, 'approval-flagged').score >= 0.9);
  assert.ok(f.rules.rib_spacing_m <= requested.rib_spacing_m);
  assert.ok(f.rules.purlin_spacing_m <= requested.purlin_spacing_m);
  arcBounds(f);
  checkConnections(f);
});

test('free paths remain generated but score zero for conventional member shapes', async () => {
  const job = jobs.find((j: any) => j.id === 'free');
  const s = surface.api.normalise(job.steps[0][1].surface), f = framing.api.frame(s, job.steps[1][1]);
  assert.ok(f.members.length > 0 && f.members.every(m => m.shape === 'spline' && m.approval === 'engineer'));
  const result = await score(s, f);
  assert.equal(row(result, 'member-shape-allowed').score, 0);
  assert.ok(row(result, 'member-shape-allowed').fix.length > 0);
});

test('every reference frame is deterministic, preserves inputs and has unique member and connection ids', () => {
  for (const job of jobs) {
    const s = surface.api.normalise(job.steps[0][1].surface), requested = structuredClone(job.steps[1][1]);
    const before = JSON.stringify({ s, requested }), first = framing.api.frame(s, requested), again = framing.api.frame(s, requested);
    assert.equal(JSON.stringify(first), JSON.stringify(again));
    assert.equal(JSON.stringify({ s, requested }), before);
    const ids = [...first.members, ...first.connections].map(x => x.id);
    assert.equal(new Set(ids).size, ids.length);
  }
});

test('vault counts and total rib length come through the frame despite required arc subdivisions', () => {
  const f = framing.api.frame(barrel, rules);
  assert.deepEqual(f.counts, { ribs: 4, rafters: 0, purlin_lines: 8 });
  assert.equal(f.members.filter(m => m.role === 'rib').length, 8);
  assert.equal(f.members.filter(m => m.role === 'purlin').length, 24);
  assert.equal(f.supports.length, 8);
  near(f.rules.rib_spacing_m, 3);
  near(f.rules.purlin_spacing_m, 8.299313589349698 / 7);
  const probe = framing.probes['frame.vault_counts']({ span_m: 6, rise_m: 2.4, length_m: 9, rib_spacing_m: 3, purlin_spacing_m: 1.2 });
  assert.equal(probe.ribs, 4); assert.equal(probe.purlin_lines, 8);
  near(probe.rib_length_m, 2 * 3.075 * Math.asin(3 / 3.075));
});

test('mixed line and arc profiles retain geometry and divide each segment into equal purlin bays', () => {
  const s = surface.api.normalise({ kind: 'extrude', length_m: 5, profile: { start: [-2, 0],
    segments: [{ to: [-2, 1] }, { to: [2, 1], radius_m: 2, bulge: 'left' }, { to: [2, 0] }] } });
  const f = framing.api.frame(s, rules), ribs = f.members.filter(m => m.role === 'rib');
  assert.equal(ribs.length, 12);
  assert.deepEqual(ribs.slice(0, 4).map(m => m.shape), ['straight', 'arc', 'arc', 'straight']);
  near(ribs.slice(0, 4).reduce((total, m) => total + m.length_m, 0), 2 + 2 * Math.PI);
  const purlins = f.members.filter(m => m.role === 'purlin');
  const stations_m = [0, 1, ...Array.from({ length: 6 }, (_, i) => 1 + 2 * Math.PI * (i + 1) / 6), 2 + 2 * Math.PI];
  assert.equal(f.counts.purlin_lines, stations_m.length);
  stations_m.forEach((station_m, i) => pointNear(purlins[2 * i]!.start, surface.api.point(s, station_m / (2 + 2 * Math.PI), 0)));
  near(f.rules.purlin_spacing_m, Math.PI / 3);
  assert.match(f.notes.join(' '), /Purlin spacing per profile segment \(m\): 1, .*?, 1; reported spacing is the largest/);
  arcBounds(f); checkConnections(f);
});

test('shell carries every tangent joint and every panel corner after panelling', async () => {
  const job = jobs.find((j: any) => j.id === 'shell');
  const s = surface.api.normalise(job.steps[0][1].surface), f = framing.api.frame(s, job.steps[1][1]);
  assert.equal(s.kind, 'extrude');
  if (s.kind !== 'extrude') return;
  for (const segment of s.profile.segments.slice(0, -1)) {
    const at: Point3 = [segment.to[0], 0, segment.to[1]];
    const line = f.members.find(m => m.role === 'purlin' && distance(m.start, at) < 1e-9);
    assert.ok(line, `no purlin at ${at}`);
    assert.equal(f.connections.filter(c => c.members.includes(line.id) && distance(c.at, at) < 1e-9).length, 2);
  }
  assert.equal(f.counts.purlin_lines, 11);
  const design = buildDoc({ id: 'shell', profile: 'conventional-2026', surface: s, frame: job.steps[1][1],
    panels: { joint_m: 0.01, ...job.steps[2][1] } }, registry);
  const result = await scoreDesign(design, loadContext({ root, profile: 'conventional-2026' }));
  assert.equal(row(result, 'panel-support').score, 1);
});

test('multi-segment revolutions place rings on every joint with equal spacing inside each segment', () => {
  const s = surface.api.normalise({ kind: 'revolve', sweep_deg: 180,
    profile: { start: [3, 0], segments: [{ to: [2, 1] }, { to: [1, 3] }] } });
  if (s.kind !== 'revolve') return assert.fail('expected revolve');
  const f = framing.api.frame(s, rules), segments = curve.api.segmentsOf(s.profile);
  const total_m = curve.api.lengthOf(s.profile), stations_m = [0];
  let offset_m = 0;
  for (const segment of segments) {
    const divisions = Math.ceil(segment.length_m / rules.purlin_spacing_m);
    for (let i = 1; i <= divisions; i++) stations_m.push(offset_m + segment.length_m * i / divisions);
    offset_m += segment.length_m;
  }
  assert.equal(f.counts.purlin_lines, 5);
  stations_m.forEach((station_m, i) => pointNear(f.members.find(m => m.id === `ring-${i + 1}-1`)!.start,
    surface.api.point(s, station_m / total_m, 0)));
  near(f.rules.purlin_spacing_m, Math.sqrt(5) / 2);
  arcBounds(f); checkConnections(f);
});

test('nonintegral extrusion bays are equal and never exceed either requested spacing', () => {
  const f = build({ kind: 'extrude', length_m: 10, profile: { start: [0, 0], segments: [{ to: [4, 0] }] } });
  assert.equal(f.counts.ribs, 5);
  near(f.rules.rib_spacing_m, 2.5); near(f.rules.purlin_spacing_m, 1);
  assert.ok(f.members.filter(m => m.role === 'purlin').every(m => m.length_m === 2.5));
});

test('feedback reproduction: a full small revolution uses three rafters and three nondegenerate arcs per ring', () => {
  const f = build(revolve(), ringRules);
  assert.equal(f.counts.rafters, 3);
  assert.equal(f.members.filter(m => m.role === 'rafter').length, 3);
  assert.equal(f.members.filter(m => m.role === 'ring').length, 9);
  near(f.rules.rib_spacing_m, 2 * Math.PI * 0.2 / 3);
  assert.match(f.notes.join(' '), /3 rafters.*120 degree/);
  const baseRing = f.members.filter(m => m.id.startsWith('ring-1-'));
  near(baseRing.reduce((sum, m) => sum + m.length_m, 0), 2 * Math.PI * 0.2);
  assert.deepEqual(baseRing[2]!.end, baseRing[0]!.start);
  arcBounds(f); checkConnections(f);
});

test('feedback reproduction: a 90 degree sweep fits the narrowest stocked sheet with five bays and six rafters', () => {
  const requested = { ...ringRules, rib_spacing_m: 1.2 }, f = build(revolve(90, 3), requested);
  assert.equal(f.counts.rafters, 6);
  near(f.rules.rib_spacing_m, 2 * Math.PI * 3 / 4 / 5);
  assert.ok(f.rules.rib_spacing_m <= requested.rib_spacing_m);
  assert.equal(f.members.filter(m => m.role === 'ring').length, f.counts.purlin_lines * 5);
  pointNear(f.members.find(m => m.id === 'rafter-6-1')!.start, [0, 3, 0]);
  assert.ok(!f.notes.some(n => n.includes('120 degree')));
  arcBounds(f); checkConnections(f);
});

test('feedback reproduction: a 300 degree small sweep uses three bays and four rafters', () => {
  const f = build(revolve(300), ringRules);
  assert.equal(f.counts.rafters, 4);
  near(f.rules.rib_spacing_m, 2 * Math.PI * 0.2 * 300 / 360 / 3);
  assert.match(f.notes.join(' '), /4 rafters.*120 degree/);
  const base = f.members.filter(m => m.id.startsWith('ring-1-'));
  assert.equal(base.length, 3);
  assert.ok(distance(base[0]!.start, base[2]!.end) > 0.1);
  for (const m of base) near(m.length_m / (m.shape === 'arc' ? m.radius_m : NaN), 100 * Math.PI / 180);
  arcBounds(f); checkConnections(f);
});

test('a spacing-driven full revolution has no duplicated seam rafter or minimum-count note', () => {
  const f = build(revolve(360, 3), { ...ringRules, rib_spacing_m: 1.2 });
  assert.equal(f.counts.rafters, Math.ceil(6 * Math.PI / 1.16));
  assert.equal(f.supports.length, f.counts.rafters);
  assert.ok(!f.notes.some(n => n.includes('120 degree')));
  near(f.rules.rib_spacing_m * f.counts.rafters, 6 * Math.PI);
  checkConnections(f);
});

test('interior radial bulges determine rafter spacing and curved meridians remain planar arcs', async () => {
  const s = surface.api.normalise({ kind: 'revolve', profile: { start: [1, 0],
    segments: [{ to: [1, 2], radius_m: 1, bulge: 'right' }] } });
  const f = framing.api.frame(s, ringRules);
  assert.equal(f.counts.rafters, Math.ceil(4 * Math.PI / 1.16));
  near(f.rules.rib_spacing_m * f.counts.rafters, 4 * Math.PI);
  const meridians = f.members.filter(m => m.role === 'rafter');
  assert.equal(meridians.length, 2 * f.counts.rafters);
  for (const m of meridians) {
    assert.equal(m.shape, 'arc');
    if (m.shape !== 'arc') continue;
    near(m.radius_m, 1); near(m.length_m, Math.PI / 2);
    near(m.start[0] * m.mid[1] - m.start[1] * m.mid[0], 0);
    near(m.start[0] * m.end[1] - m.start[1] * m.end[0], 0);
  }
  assert.equal(row(await score(s, f), 'member-claims').score, 1);
  arcBounds(f);
});

test('reversed meridians stop at a fallback crown ring and support the lowest retained ring', () => {
  const f = build({ kind: 'revolve', profile: { start: [0, 0.01], segments: [{ to: [2, 0] }] } }, { ...ringRules, purlin_spacing_m: 3 });
  assert.equal(f.counts.purlin_lines, 2);
  assert.ok(f.supports.every(s => s.at[2] === 0));
  assert.ok(f.members.filter(m => m.role === 'ring').every(m => m.shape === 'arc' && [0.3, 2].some(r => Math.abs(m.radius_m - r) < 1e-9)));
  checkConnections(f);
});

test('an interior lowest ring splits its rafters so every support is a member endpoint', async () => {
  const s = surface.api.normalise({ kind: 'revolve', profile: { start: [2, 1],
    segments: [{ to: [4, 1], radius_m: 1, bulge: 'right' }] } });
  const f = framing.api.frame(s, { ...ringRules, purlin_spacing_m: 1.1 });
  assert.ok(f.supports.every(s => s.at[2] < 0.2));
  for (const support of f.supports) assert.ok(f.members.some(m => m.role === 'rafter' &&
    (distance(support.at, m.start) < 1e-9 || distance(support.at, m.end) < 1e-9)));
  assert.equal(row(await score(s, f), 'load-path').score, 1);
  arcBounds(f); checkConnections(f);
});

test('ring omission is strictly below 1 mm, and an all-omitted frame still has endpoint supports', () => {
  const omitted = build(revolve(360, 0.0005), ringRules);
  assert.equal(omitted.counts.purlin_lines, 0);
  assert.equal(omitted.counts.rafters, 3);
  assert.equal(omitted.supports.length, 3);
  assert.match(omitted.notes.join(' '), /All rings are below 1 mm/);
  const threshold = build(revolve(360, 0.001), { ...ringRules, purlin_spacing_m: 2 });
  assert.equal(threshold.counts.purlin_lines, 1);
  assert.equal(threshold.members.filter(m => m.role === 'ring').length, 3);
});

test('patch layout follows the two centre lengths and includes every crossing in both paths and connections', () => {
  const f = framing.api.frame(plane, { ...rules, rib_spacing_m: 2, purlin_spacing_m: 1 });
  assert.deepEqual(f.counts, { ribs: 4, rafters: 0, purlin_lines: 5 });
  assert.deepEqual(f.rules, { rib_spacing_m: 2, purlin_spacing_m: 1 });
  assert.equal(f.supports.length, 14); assert.equal(f.connections.length, 20);
  const ribs = f.members.filter(m => m.role === 'rib'), purlins = f.members.filter(m => m.role === 'purlin');
  for (const m of f.members) {
    assert.equal(m.shape, 'spline'); assert.equal(m.approval, 'engineer');
    if (m.shape !== 'spline') continue;
    assert.deepEqual(m.start, m.path[0]); assert.deepEqual(m.end, m.path.at(-1));
    near(m.length_m, m.role === 'rib' ? 4 : 6);
    assert.equal(m.path.length, m.role === 'rib' ? 17 : 13);
  }
  ribs.forEach((rib, i) => purlins.forEach((purlin, j) => {
    if (rib.shape !== 'spline' || purlin.shape !== 'spline') return;
    assert.deepEqual(rib.path[4 * j], purlin.path[4 * i]);
    assert.ok(f.connections.some(c => c.members.includes(rib.id) && c.members.includes(purlin.id) &&
      distance(c.at, rib.path[4 * j]!) < 1e-12));
  }));
});

test('rational patch paths follow weighted surface points and their schedule uses chord lengths', () => {
  const w = Math.SQRT1_2, midWeight = (1 + 2 * w) / 3, inner_m = 4 * w / (1 + 2 * w);
  const controls = [[2, 0, 1], [2, inner_m, midWeight], [inner_m, 2, midWeight], [0, 2, 1]];
  const s = surface.api.normalise({ kind: 'patch', control: controls.map(([x, z, weight]) => [0, 1, 2, 3].map(y => [x, y, z, weight])) });
  const f = framing.api.frame(s, { ...rules, rib_spacing_m: 1.2 });
  assert.equal(f.counts.ribs, 4);
  near(f.rules.rib_spacing_m, Math.PI / 3, 1e-7);
  for (const m of f.members) if (m.shape === 'spline') {
    for (const p of m.path) near(Math.hypot(p[0], p[2]), 2);
    near(m.length_m, m.path.slice(1).reduce((sum, p, i) => sum + distance(m.path[i]!, p), 0));
  }
});

test('each schedule mass uses its own section and measured straight or spline length', () => {
  for (const s of [barrel, plane, revolve()]) {
    const f = framing.api.frame(s, rules);
    for (const m of f.members) {
      near(m.mass_kg, m.length_m * catalog.api.section(m.section)!.mass_kg_m);
      if (m.shape === 'straight') near(m.length_m, distance(m.start, m.end));
      if (m.shape === 'spline') near(m.length_m, m.path.slice(1).reduce((sum, p, i) => sum + distance(m.path[i]!, p), 0));
    }
  }
});

test('unknown rib and purlin sections report their field, quoted name and first eight catalogue names', () => {
  for (const field of ['rib_section', 'purlin_section']) {
    const expected = `framing.${field}: "missing" is not in the catalogue; use one of ${catalog.api.sections().slice(0, 8).map(s => s.name).join(', ')}`;
    assert.throws(() => framing.api.frame(barrel, { ...rules, [field]: 'missing' }), { message: expected });
  }
});

test('both spacing ranges reject out-of-range and non-finite input and accept inclusive endpoints', () => {
  for (const [field, maximum] of [['rib_spacing_m', 12], ['purlin_spacing_m', 6]] as const) {
    for (const value of [0, -1, 0.299, maximum + 0.001, NaN, Infinity, undefined, '1']) {
      assert.throws(() => framing.api.frame(barrel, { ...rules, [field]: value } as Rules),
        { message: `framing.${field}: use a finite spacing in the range 0.3 to ${maximum} m` });
    }
    for (const value of [0.3, maximum]) assert.ok(framing.api.frame(barrel, { ...rules, [field]: value }).members.length > 0);
  }
});

test('zero-area nets are refused by surface normalisation and framing propagates that refusal', () => {
  const collapsed = { kind: 'patch', control: Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => [0, 0, 0])) } as Surface;
  assert.throws(() => surface.api.normalise(collapsed), /surface.control: zero-area net/);
  assert.throws(() => framing.api.frame(collapsed, rules), /surface.control: zero-area net/);
});

test('collapsed patch rows and columns skip the pole member and retain valid crossings and counts', () => {
  for (const transpose of [false, true]) for (const end of [0, 3]) for (const weighted of [false, true]) {
    const control = Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) => {
      const p = [17 + Math.abs(i - end), -11 + Math.abs(i - end) * j / 3, 5];
      return weighted ? [...p, 1 + (i + j) / 7] : p;
    }));
    const s = surface.api.normalise({ kind: 'patch', control: transpose ? control[0]!.map((_, j) => control.map(row => row[j])) : control });
    const f = framing.api.frame(s, rules);
    assert.deepEqual(f, framing.api.frame(s, rules));
    assert.ok(f.members.every(m => m.length_m > 1e-9 && Number.isFinite(m.mass_kg)));
    assert.match(f.notes.join(' '), /Skipped 1 zero-length members/);
    assert.equal(f.counts.ribs, f.members.filter(m => m.role === 'rib').length);
    assert.equal(f.counts.purlin_lines, f.members.filter(m => m.role === 'purlin').length);
    assert.equal(f.supports.length, new Set(f.members.flatMap(m => [JSON.stringify(m.start), JSON.stringify(m.end)])).size);
    assert.ok(f.connections.length >= f.counts.ribs * f.counts.purlin_lines);
    for (const a of f.members) for (const b of f.members) if (a.id < b.id && distance(a.start, b.start) < 1e-9) {
      assert.ok(f.connections.some(c => c.members.includes(a.id) && c.members.includes(b.id)));
    }
    for (const c of f.connections) for (const id of c.members) {
      const m = f.members.find(m => m.id === id)!;
      assert.ok(m?.shape === 'spline' && m.path.some(p => distance(p, c.at) < 1e-9));
    }
  }
});

test('valid patches with two collapsed centre isolines use control polygon lengths and skip collapsed paths', () => {
  // This nonzero-area bicubic has S(u,v) = (a*b, q*b, 0), with a=b=6t-3 and q=12(u-0.5)^2.
  const a = [-3, -1, 1, 3], q = [3, -1, -1, 3];
  const s = surface.api.normalise({ kind: 'patch', control: a.map((x, i) => a.map(y => [x * y, q[i]! * y, 0])) });
  for (const dir of ['u', 'v'] as const) assert.ok(surface.api.isoLine(s, dir, 0.5, 33).every(p => distance(p, [0, 0, 0]) < 1e-12));
  const requested = { ...rules, rib_spacing_m: 2.9, purlin_spacing_m: 2.2 };
  const f = framing.api.frame(s, requested);
  assert.deepEqual(f, framing.api.frame(s, requested));
  assert.ok(f.members.length > 0 && f.members.every(m => m.length_m > 1e-9 && Number.isFinite(m.mass_kg)));
  for (const dir of ['u', 'v']) assert.match(f.notes.join(' '), new RegExp(`Collapsed ${dir} centre isoline`));
  assert.match(f.notes.join(' '), /Skipped 2 zero-length members/);
});

test('stock splitting preserves geometry, total length and mass for straight, arc and spline members', () => {
  for (const s of [barrel, plane, revolve(360, 3)]) {
    const raw = framing.api.frame(s, rules, { stock_length_m: 100 });
    const split = framing.api.frame(s, rules, { stock_length_m: 1 });
    assert.ok(split.members.length > raw.members.length);
    for (const m of split.members) assert.ok(m.length_m <= 1 + 1e-9, m.id);
    near(split.members.reduce((n, m) => n + m.length_m, 0), raw.members.reduce((n, m) => n + m.length_m, 0), 1e-7);
    near(split.members.reduce((n, m) => n + m.mass_kg, 0), raw.members.reduce((n, m) => n + m.mass_kg, 0), 1e-7);
    for (const a of split.members) for (const b of split.members) if (a.id < b.id) {
      for (const p of [a.start, a.end]) if ([b.start, b.end].some(q => distance(p, q) < 1e-8)) {
        assert.ok(split.connections.some(c => c.members.includes(a.id) && c.members.includes(b.id) && distance(c.at, p) < 1e-8));
      }
    }
    for (const original of raw.members) {
      const parts = split.members.filter(m => m.id === original.id || m.id.startsWith(original.id + '-s'));
      for (const p of parts) near(p.length_m, original.length_m / parts.length, 1e-7);
    }
    arcBounds(split);
  }
});

test('patch low supports select only boundary ends within 0.05 m of the lowest perimeter', () => {
  const s = surface.api.normalise({ kind: 'patch', size_m: [6, 4],
    heights_m: Array.from({ length: 4 }, (_, i) => [i / 3, i / 3, i / 3, i / 3]) });
  const low = framing.api.frame(s, rules), perimeter = framing.api.frame(s, { ...rules, supports: 'perimeter' });
  assert.ok(low.supports.length > 0 && low.supports.length < perimeter.supports.length);
  assert.ok(low.supports.every(p => p.at[2] <= 0.05 + 1e-9));
  assert.deepEqual(low.members, perimeter.members);
  assert.deepEqual(perimeter.supports, [...new Map(perimeter.members.flatMap(m => [m.start, m.end]).map(at => [JSON.stringify(at), { at }])).values()]);
});

test('member limit refuses an oversized frame before building its grid', () => {
  const s = surface.api.normalise({ kind: 'extrude', arch: { span_m: 20, rise_m: 8 }, length_m: 200 });
  assert.throws(() => framing.api.frame(s, { ...rules, rib_spacing_m: 0.3, purlin_spacing_m: 0.3 }), /member count \d+ exceeds limit 20000/);
});
