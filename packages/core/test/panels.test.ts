import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import catalog from '../src/modules/catalog/module.ts';
import curve from '../src/modules/curve/module.ts';
import surface from '../src/modules/surface/module.ts';
import profiles from '../src/modules/profiles/module.ts';
import panels from '../src/modules/panels/module.ts';
import type { Bays, Panel, Rules, Surface } from '../src/modules/panels/module.ts';
import { NOTICE } from '../src/model.ts';
import { scoreDesign } from '../../../judge/lib/score.mjs';
import { loadContext } from '../../../judge/lib/api.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const requested: string[] = [];
surface.init(() => curve);
panels.init(id => {
  requested.push(id);
  const modules = { catalog, curve, surface };
  return modules[id as keyof typeof modules];
});
const { panelise } = panels.api, { normalise, point } = surface.api;
const conventional = profiles.api.get('conventional-2026'), robotic = profiles.api.get('robotic-forming');
const sheet = 'AL5005-3.0-1500x3000';
const near = (a: number, b: number, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);
const dist = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]!));
const lineLength = (points: number[][]) => points.slice(1).reduce((sum, p, i) => sum + dist(p, points[i]!), 0);
type Job = { id: string; steps: [string, Record<string, any>][] };
const jobs: Job[] = JSON.parse(readFileSync(new URL('../../../judge/jobs.json', import.meta.url), 'utf8')).jobs;
function jobDoc(job: Job, overrideProfile?: string) {
  const args = (name: string) => job.steps.find(([call]) => call === name)![1];
  const input = args('design_new'), profile = overrideProfile ?? input.profile ?? 'conventional-2026';
  const s = normalise(input.surface), rules = args('frame_set');
  return { profile, doc: { framespec: 1, id: job.id, region: 'AU',
    units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, surface: s,
    frame: { rules, members: [], supports: [] }, panels: panelise(s, args('panels_set') as Rules, rules as Bays, profiles.api.get(profile)),
    connections: [], loads: { preliminary: true }, notice: NOTICE } };
}
const reference = jobs.map(job => ({ job, ...jobDoc(job) }));
const vault = reference.find(x => x.job.id === 'vault')!;
const rowsToCheck = ['panel-fits-sheet', 'panel-bend-radius', 'panel-class-allowed',
  'panel-surface-deviation', 'panel-coverage', 'panel-claims'];

test('panels declares and resolves only its four dependencies', () => {
  assert.deepEqual(requested, ['catalog', 'curve', 'surface', 'cage']);   // cage: the panels of a cage surface (fs-cage-skin)
  assert.deepEqual(panels.requires, requested);
  assert.equal(panels.id, 'panels');
  assert.equal(panels.kind, 'panels');
});

for (const { job, profile, doc } of reference) test(`${job.id}: measured panels satisfy the reference job under ${profile}`, async () => {
  const result = await scoreDesign(doc, loadContext({ root, profile }));
  for (const id of rowsToCheck) {
    const row = result.rows.find((r: { id: string }) => r.id === id);
    assert.ok(row, id);
    if (id === 'panel-bend-radius' && row.status === 'n/a') continue;
    assert.equal(row.status, 'ok', `${id}: ${JSON.stringify(row)}`);
    assert.ok(row.score >= 0.9, `${id}: ${JSON.stringify(row)}`);
  }
});

test('free form remains double curved under conventional rules and receives the intended zero scores', async () => {
  const { doc, profile } = jobDoc(jobs.find(job => job.id === 'free')!, 'conventional-2026');
  assert.ok(doc.panels.items.every(p => p.kind === 'double'));
  const result = await scoreDesign(doc, loadContext({ root, profile }));
  for (const id of ['panel-class-allowed', 'developable-share']) {
    assert.equal(result.rows.find((r: { id: string }) => r.id === id)?.score, 0, id);
  }
});

test('vault has one type and keeps the original even frame bay boundaries', () => {
  const items = vault.doc.panels.items;
  assert.deepEqual([...new Set(items.map(p => p.type))], ['T1']);
  const across = Math.ceil(curve.api.lengthOf(vault.doc.surface.profile) / 1.2);
  assert.equal(items.length, across * 3 * 2);
  for (const p of items) {
    assert.equal(p.kind, 'cylinder');
    if (p.kind !== 'cylinder') continue;
    near(p.developed.length_m, 1.49);
    assert.ok(p.corners.every(c => Math.abs(c[1] / 1.5 - Math.round(c[1] / 1.5)) < 1e-9));
  }
});

test('cylinder grid probe reproduces the half-cylinder closed form', () => {
  const actual = panels.probes['panel.cylinder_grid']({ radius_m: 3, angle_deg: 180, length_m: 12, max_width_m: 1.2, max_length_m: 3 });
  assert.equal(actual.count, 32);
  assert.equal(actual.across, 8);
  assert.equal(actual.along, 4);
  near(actual.width_m, Math.PI * 3 / 8);
  near(actual.length_m, 3);
});

test('cone development probe preserves both ring circumferences and the whole frustum area', () => {
  const p = panels.probes['panel.cone_development']({ r1_m: 4, r2_m: 2, height_m: 1.5 });
  near(p.outer_radius_m, 5); near(p.inner_radius_m, 2.5); near(p.angle_deg, 288); near(p.area_m2, 15 * Math.PI);
  assert.deepEqual(p, panels.probes['panel.cone_development']({ r1_m: 2, r2_m: 4, height_m: 1.5 }));
});

test('a radius-five quarter-circle uses the smallest equal meridian strips meeting sag tolerance', () => {
  const s = normalise({ kind: 'revolve', sweep_deg: 90,
    profile: { start: [5, 0], segments: [{ to: [0, 5], radius_m: 5, bulge: 'right' }] } });
  const tolerance_m = catalog.api.limit('cladding.surface_tolerance_m', conventional);
  let count = 1;
  while (curve.probes['strip.sag']({ radius_m: 5, angle_deg: 90, strips: count }) > tolerance_m) count++;
  const items = panelise(s, { sheet, joint_m: 0 }, null, conventional).items;
  const levels = [...new Set(items.flatMap(p => 'corners' in p ? p.corners.map(c => c[2].toFixed(9)) : []))];
  assert.equal(levels.length - 1, count);
  for (const p of items) {
    assert.equal(p.kind, 'cone');
    if (p.kind !== 'cone') continue;
    const a = p.corners[0], b = p.corners[3];
    const midRadius_m = Math.hypot((Math.hypot(a[0], a[1]) + Math.hypot(b[0], b[1])) / 2, (a[2] + b[2]) / 2);
    assert.ok(5 - midRadius_m <= tolerance_m + 1e-12);
  }
});

test('repeated calls are byte identical, do not mutate inputs, and issue unique ids', () => {
  for (const { job, doc } of reference) {
    const before = JSON.stringify(doc), again = jobDoc(job).doc;
    assert.equal(JSON.stringify(again), before);
    assert.equal(new Set(doc.panels.items.map(p => p.id)).size, doc.panels.items.length);
  }
  const s = vault.doc.surface, rules = { sheet }, bays = { rib_spacing_m: 3, purlin_spacing_m: 1.2 };
  const before = JSON.stringify([s, rules, bays, conventional]);
  panelise(s, rules, bays, conventional);
  assert.equal(JSON.stringify([s, rules, bays, conventional]), before);
});

test('unknown sheets are refused with the specified alternatives', () => {
  const message = `panels.sheet: "TITANIUM-9" is not in the cladding data; use one of ${catalog.api.sheets().map(s => s.name).join(', ')}`;
  assert.throws(() => panelise(vault.doc.surface, { sheet: 'TITANIUM-9' }, null, conventional), { message });
});

const plane = normalise({ kind: 'patch', size_m: [6, 4], heights_m: Array.from({ length: 4 }, () => [2, 2, 2, 2]) });
test('planar patch panels have corners and uv with exact coverage', () => {
  const result = panelise(plane, { sheet }, { rib_spacing_m: 2, purlin_spacing_m: 2 }, conventional);
  near(result.items.reduce((sum, p) => sum + p.area_m2, 0), 24);
  for (const p of result.items) {
    assert.equal(p.kind, 'flat');
    if (p.kind !== 'flat') continue;
    assert.ok(p.uv);
    const [u0, v0, u1, v1] = p.uv!;
    [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].forEach(([u, v], i) => near(dist(p.corners[i]!, point(plane, u!, v!)), 0));
  }
});

test('patch grids follow uv and every edge uses the longest measured opposite edge', () => {
  const { doc } = reference.find(x => x.job.id === 'free')!;
  for (const p of doc.panels.items) {
    assert.equal(p.kind, 'double');
    if (p.kind !== 'double') continue;
    assert.equal(p.grid.length, 5);
    const [u0, v0, u1, v1] = p.uv;
    p.grid.forEach((row, i) => {
      assert.equal(row.length, 5);
      row.forEach((v, j) => near(dist(v, point(doc.surface, u0 + (u1 - u0) * i / 4, v0 + (v1 - v0) * j / 4)), 0));
    });
    near(p.developed.width_m, Math.max(lineLength(p.grid.map(row => row[0]!)), lineLength(p.grid.map(row => row[4]!))) - 0.01);
    near(p.developed.length_m, Math.max(lineLength(p.grid[0]!), lineLength(p.grid[4]!)) - 0.01);
  }
});

test('patch bays use metre spacing, with sheet subdivisions retained inside each', () => {
  const s = reference.find(x => x.job.id === 'free')!.doc.surface, spacing_m = 1.2;
  const nu = Math.ceil(lineLength(surface.api.isoLine(s, 'u', 0.5, 129)) / spacing_m);
  const nv = Math.ceil(lineLength(surface.api.isoLine(s, 'v', 0.5, 129)) / spacing_m);
  const uc = curve.api.equalCuts(surface.api.isoLine(s, 'u', 0.5, 1025), nu);
  const vc = curve.api.equalCuts(surface.api.isoLine(s, 'v', 0.5, 1025), nv);
  const result = panelise(s, { sheet, max_width_m: 0.45, max_length_m: 0.6 }, { rib_spacing_m: spacing_m, purlin_spacing_m: spacing_m }, robotic);
  for (const p of result.items) {
    assert.ok('uv' in p && p.uv);
    if (!('uv' in p) || !p.uv) continue;
    const [u0, v0, u1, v1] = p.uv;
    assert.ok(uc.slice(1).some((end, i) => u0 >= uc[i]! - 1e-10 && u1 <= end + 1e-10));
    assert.ok(vc.slice(1).some((end, i) => v0 >= vc[i]! - 1e-10 && v1 <= end + 1e-10));
    assert.ok(p.developed.width_m <= 0.45 + 1e-12 && p.developed.length_m <= 0.6 + 1e-12);
  }
});

// Interior border length facing no neighbour (a hole or a gap), as the judge measures it (fs-judge12): an edge of a patch panel's uv rectangle faces
// another's when both lie on one parameter line with the panels on opposite sides. A T-junction is allowed; only uncovered length counts.
function uncoveredParameter(items: { uv?: number[] }[]): number {
  const eps = 1e-9, edges = items.flatMap((p, k) => { const [u0, v0, u1, v1] = p.uv!; return [[0, u0, v0, v1, 1], [0, u1, v0, v1, -1], [1, v0, u0, u1, 1], [1, v1, u0, u1, -1]].map(([axis, at, from, to, side]) => ({ k, axis: axis!, at: at!, from: from!, to: to!, side: side! })); });
  let open = 0;
  for (const e of edges) {
    if (e.at <= eps || e.at >= 1 - eps) continue;
    const spans = edges.filter(f => f.k !== e.k && f.axis === e.axis && f.side !== e.side && Math.abs(f.at - e.at) <= eps).map(f => [Math.max(e.from, f.from), Math.min(e.to, f.to)]).filter(([a, b]) => b! - a! > eps).sort((x, y) => x[0]! - y[0]!);
    let at = e.from;
    for (const [a, b] of spans) { if (a! - at > eps) open += a! - at; at = Math.max(at, b!); }
    if (e.to - at > eps) open += e.to - at;
  }
  return open;
}
test('a patch layout leaves no gap: each cell is laid on its own strip count, neighbours with different counts meet in T-junctions, and every border faces a panel', () => {
  const free = reference.find(x => x.job.id === 'free')!, items = free.doc.panels.items;
  assert.ok(items.every(p => 'uv' in p && p.uv));
  assert.equal(uncoveredParameter(items as any), 0);
  assert.ok(uncoveredParameter(items.slice(0, 20).concat(items.slice(21)) as any) > 0.05, 'a removed panel is a hole');
  assert.equal(items.length, 40);   // one strip count per cell: the four central bays split in two, as before whole shared borders were asked for
  const us = new Set(items.map(p => (p as any).uv[2].toFixed(6)));
  assert.ok(us.size > 6, 'the split bays leave T-junctions beside their neighbours');
  // Small panels in metre bays: 224 panels laid cell by cell, with no panel added to close borders; the sizes stay inside the limits.
  const small = panelise(free.doc.surface, { sheet, max_width_m: 0.45, max_length_m: 0.6 }, { rib_spacing_m: 1.2, purlin_spacing_m: 1.2 }, robotic);
  assert.equal(uncoveredParameter(small.items as any), 0);
  assert.equal(small.items.length, 224);
  for (const p of small.items) assert.ok(p.developed.width_m <= 0.45 + 1e-9 && p.developed.length_m <= 0.6 + 1e-9);
});

test('extrusion never crosses a line/arc profile joint', () => {
  const s = normalise({ kind: 'extrude', length_m: 2,
    profile: { start: [-2, 0], segments: [{ to: [-1, 0] }, { to: [1, 0], radius_m: 1, bulge: 'left' }, { to: [2, 0] }] } });
  const items = panelise(s, { sheet }, { rib_spacing_m: 2, purlin_spacing_m: 1.2 }, conventional).items;
  assert.ok(items.some(p => p.kind === 'flat') && items.some(p => p.kind === 'cylinder'));
  for (const p of items) {
    assert.ok('corners' in p);
    if (!('corners' in p)) continue;
    const xs = p.corners.map(c => c[0]);
    if (p.kind === 'flat') assert.ok(Math.max(...xs) <= -1 + 1e-10 || Math.min(...xs) >= 1 - 1e-10);
    else assert.ok(Math.min(...xs) >= -1 - 1e-10 && Math.max(...xs) <= 1 + 1e-10);
  }
});

test('vertical revolution is emitted as cylinders with finite rectangular developments', async () => {
  const s = normalise({ kind: 'revolve', profile: { start: [2, 0], segments: [{ to: [2, 4] }] } });
  const result = panelise(s, { sheet }, null, conventional);
  assert.ok(result.items.every(p => p.kind === 'cylinder' && Math.abs(p.radius_m - 2) < 1e-9));
  near(result.items.reduce((sum, p) => sum + p.area_m2, 0), 16 * Math.PI);
  const scores = await scoreDesign({ ...vault.doc, surface: s, panels: result }, loadContext({ root }));
  // The judge measures this wall's hoop curvature; the kind/radius check above catches flat panels.
  for (const id of rowsToCheck) assert.equal(scores.rows.find((r: { id: string }) => r.id === id)?.score, 1, id);
});

test('a cone can start or finish on the axis without losing its turn', () => {
  for (const reverse of [false, true]) {
    const ends = [[0, 3], [3, 0]];
    if (reverse) ends.reverse();
    const s = normalise({ kind: 'revolve', sweep_deg: 120, profile: { start: ends[0], segments: [{ to: ends[1] }] } });
    const result = panelise(s, { sheet, joint_m: 0 }, null, conventional);
    near(result.items.reduce((sum, p) => sum + p.area_m2, 0), 3 * Math.PI * Math.sqrt(2));
    assert.ok(result.items.every(p => p.kind === 'cone' && p.sector && Number.isFinite(p.sector.outer_radius_m)));
  }
});

test('sheet allowances cap user maxima and joints are deducted only from developed dimensions', () => {
  const wide = panelise(plane, { sheet, max_width_m: 100, max_length_m: 100 }, null, conventional);
  assert.deepEqual(wide, panelise(plane, { sheet }, null, conventional));
  near(wide.items.reduce((sum, p) => sum + p.area_m2, 0), 24);
  for (const p of wide.items) {
    assert.ok(p.developed.width_m <= 1.46 && p.developed.length_m <= 2.96);
    assert.ok(p.kind === 'flat');
    if (p.kind === 'flat') near(p.developed.width_m + 0.01, dist(p.corners[0], p.corners[1]));
  }
});

test('null bays divide evenly from surface edges and respect explicit maxima', () => {
  const s = normalise({ kind: 'extrude', length_m: 7, profile: { start: [0, 0], segments: [{ to: [4, 0] }] } });
  const result = panelise(s, { sheet, max_width_m: 0.7, max_length_m: 1.3, joint_m: 0 }, null, conventional);
  assert.equal(result.items.length, 6 * 6);
  assert.ok(result.items.every(p => p.type === 'T1'));
  for (const p of result.items) { near(p.developed.width_m, 4 / 6); near(p.developed.length_m, 7 / 6); }
});

test('types are assigned by kind and millimetre pattern size, in first-appearance order', () => {
  for (const { doc } of reference) {
    const types = new Map<string, string>();
    for (const p of doc.panels.items) {
      const dims = [p.developed.width_m, p.developed.length_m].map(v => Math.round(v * 1000)).sort((a, b) => a - b);
      const key = `${p.kind}:${dims.join(',')}`;
      if (!types.has(key)) types.set(key, `T${types.size + 1}`);
      assert.equal(p.type, types.get(key));
    }
  }
});

test('invalid dimensions, spacings, joints and impractically dense grids fail explicitly', () => {
  for (const value of [0, -1, NaN, Infinity]) {
    assert.throws(() => panelise(plane, { sheet, max_width_m: value }, null, conventional), /max_width_m/);
    assert.throws(() => panelise(plane, { sheet, max_length_m: value }, null, conventional), /max_length_m/);
    assert.throws(() => panelise(plane, { sheet }, { rib_spacing_m: value, purlin_spacing_m: 1 }, conventional), /rib_spacing_m/);
    assert.throws(() => panelise(plane, { sheet }, { rib_spacing_m: 1, purlin_spacing_m: value }, conventional), /purlin_spacing_m/);
  }
  for (const joint_m of [-1, Infinity, NaN]) assert.throws(() => panelise(plane, { sheet, joint_m }, null, conventional), /joint_m/);
  assert.throws(() => panelise(plane, { sheet, joint_m: 10 }, null, conventional), /joint consumes a panel: its narrowest side is [\d.]+ mm against the 10000 mm joint; use a joint_m under [\d.]+ mm or larger bays/);
  assert.throws(() => panelise(plane, { sheet, max_width_m: 1e-9 }, null, conventional), /panels.max_width_m: (panel count .* limit 50000|estimated call time (?:at least )?[\d.]+ s exceeds the 20 s budget)|joint consumes a panel/);
});

test('tworadii keeps equal developed sizes as two types with their own roll radii', () => {
  const chord = (r: number) => 2 * r * Math.sin(1.25 / (2 * r));
  const s = normalise({ kind: 'extrude', length_m: 3, profile: { start: [0, 0],
    segments: [{ to: [chord(4), 0], radius_m: 4, bulge: 'left' }, { to: [chord(4) + chord(6), 0], radius_m: 6, bulge: 'left' }] } });
  const result = panelise(s, { sheet }, { rib_spacing_m: 1.5, purlin_spacing_m: 1.25, v_bays: 2,
    u_stations: [0, 0.5, 1], segment_bays: [1, 1] }, conventional);
  assert.equal(new Set(result.items.map(p => p.type)).size, 2);
  for (const type of new Set(result.items.map(p => p.type))) {
    assert.equal(new Set(result.items.filter(p => p.type === type).map(p => p.kind === 'cylinder' ? p.radius_m : NaN)).size, 1);
  }
  assert.deepEqual([...new Set(result.items.map(p => p.kind === 'cylinder' ? p.radius_m : NaN))].sort(), [4, 6]);
});

test('report dense vault is refused at 50000 panels before allocating the panels', () => {
  const s = normalise({ kind: 'extrude', arch: { span_m: 20, rise_m: 8 }, length_m: 120 });
  assert.throws(() => panelise(s, { sheet, max_width_m: 0.2, max_length_m: 0.2 },
    { rib_spacing_m: 0.6, purlin_spacing_m: 0.4 }, conventional), /panel count \d+ exceeds limit 50000/);
});

test('panel fitting tolerates integer-count roundoff without a non-progressing subdivision loop', async () => {
  const { fitCell } = await import('../src/modules/panels/divide.ts');
  const result = fitCell([0, 0, 1, 1], { width_m: 1, length_m: 1, joint_m: 0 }, () => ({ kind: 'flat',
    corners: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], developed: { width_m: 1 + 5e-10, length_m: 1 }, area_m2: 1 }));
  assert.equal(result.length, 1);
});
