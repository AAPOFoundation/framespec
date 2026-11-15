import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import catalog from '../src/modules/catalog/module.ts';
import curve from '../src/modules/curve/module.ts';
import surface from '../src/modules/surface/module.ts';
import profiles from '../src/modules/profiles/module.ts';
import rationalise from '../src/modules/rationalise/module.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign } from '../../../judge/lib/score.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
surface.init(() => curve);
rationalise.init(id => ({ catalog, surface }[id as 'catalog' | 'surface'] as any));
const { normalise, point } = surface.api, { rationalise: run, report } = rationalise.api;
const conventional = profiles.api.get('conventional-2026'), robotic = profiles.api.get('robotic-forming');
type P3 = [number, number, number];
// A pose is rigid when its rotation is orthonormal with determinant +1 (the contract's tolerance is 1e-6).
function rigid(m: number[][] | undefined): boolean {
  if (!m || m.length !== 3 || m.some(r => r.length !== 4)) return false;
  const R = m.map(r => r.slice(0, 3));
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (Math.abs(R[0]![i]! * R[0]![j]! + R[1]![i]! * R[1]![j]! + R[2]![i]! * R[2]![j]! - (i === j ? 1 : 0)) > 1e-6) return false;
  const det = R[0]![0]! * (R[1]![1]! * R[2]![2]! - R[1]![2]! * R[2]![1]!) - R[0]![1]! * (R[1]![0]! * R[2]![2]! - R[1]![2]! * R[2]![0]!) + R[0]![2]! * (R[1]![0]! * R[2]![1]! - R[1]![1]! * R[2]![0]!);
  return Math.abs(det - 1) < 1e-6;
}
// A 6 x 6 m patch whose control net samples z = f(x, y) on an 8 x 8 lattice, and a 5 x 5 panel grid over a parameter rectangle of it.
const patchOf = (f: (x: number, y: number) => number) => normalise({ kind: 'patch', control: Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) => {
  const x = -3 + 6 * i / 7, y = -3 + 6 * j / 7; return [x, y, f(x, y)]; })) });
const gridAt = (s: any, uv: number[]) => Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => point(s, uv[0]! + (uv[2]! - uv[0]!) * i / 4, uv[1]! + (uv[3]! - uv[1]!) * j / 4) as P3));
const panel = (s: any, id: string, uv: number[]) => ({ id, type: 'T1', kind: 'double', uv, grid: gridAt(s, uv), developed: { width_m: 1.2, length_m: 1.2 }, area_m2: 1.44 });
const schedule = (items: any[]) => ({ sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01, items });
const ball = (R: number) => (x: number, y: number) => R - Math.sqrt(R * R - Math.min(x * x + y * y, 0.95 * R * R)), sphere = ball(5);
const only = (surfaceDef: any, profile: any, uv = [0.4, 0.4, 0.6, 0.6]) => run(surfaceDef, schedule([panel(surfaceDef, 'P1', uv)]), profile).items[0] as any;

test('classification: a flat plate is flat, a cylinder cold-bent and a sphere patch moulded, and a robotic profile forms the sphere without a mould', () => {
  const plate = patchOf(() => 0), cylinder = patchOf(x => x * x / 16), dome = patchOf(sphere);
  assert.equal(only(plate, conventional).process, 'flat');
  assert.equal(only(cylinder, conventional).process, 'cold-bent');
  const moulded = only(dome, conventional);
  assert.equal(moulded.process, 'moulded'); assert.equal(moulded.mould, 'M1');
  const bespoke = only(dome, robotic);
  assert.equal(bespoke.process, 'robotic'); assert.equal(bespoke.mould, null); assert.equal('pose' in bespoke, false);
  assert.equal(only(cylinder, robotic).process, 'cold-bent');
  // Flat and cold-bent panels are their own grid: no mould, no pose.
  for (const p of [only(plate, conventional), only(cylinder, conventional)]) { assert.equal(p.mould, null); assert.equal('pose' in p, false); }
});

// A 1 m patch bent into a cylinder of radius R about the y axis: no Gaussian curvature, so only the bending strain s kappa / 2 can refuse a cold bend.
const ridgeOf = (R: number) => normalise({ kind: 'patch', control: Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) => {
  const x = -0.5 + i / 7, y = -0.5 + j / 7; return [x, y, R - Math.sqrt(R * R - x * x)]; })) });
test('a cold-bent double panel is held to bending strain s kappa / 2 as well as membrane strain: a 3 mm sheet bent to R 0.6 m is formed another way', () => {
  const wide = [0.1, 0.2, 0.9, 0.8], gentle = ridgeOf(1.2), sharp = ridgeOf(0.6);   // 0.003 / 2.4 = 0.00125 against 0.003 / 1.2 = 0.0025, the limit being 0.002
  assert.equal(only(gentle, robotic, wide).process, 'cold-bent'); assert.equal(only(gentle, conventional, wide).process, 'cold-bent');
  assert.equal(only(sharp, robotic, wide).process, 'robotic');
  const moulded = run(sharp, schedule([panel(sharp, 'P1', wide)]), conventional) as any;
  assert.equal(moulded.items[0].process, 'moulded');
  // A cylinder piece of the same radius is refused by the same rule (s / 2R), so the two classes now agree.
  assert.deepEqual(report(run(sharp, schedule([cylinderPiece(0.6, 0.5)]), robotic) as object)!.unformable.map(u => u.panel), ['C1']);
  // The figure that governs is the outer-fibre strain, with its membrane and bending parts and the bending radius (fs-fix13: the sum, not the larger).
  const none = run(sharp, schedule([panel(sharp, 'P1', wide)]), { ...conventional, rationalise: { ...(conventional as any).rationalise, processes: ['cold-bent'] } }) as any;
  assert.match(report(none)!.unformable[0]!.figure, /outer-fibre strain 0\.00\d+ \(membrane 0\.00\d+ \+ bending 0\.00\d+ at radius 0\.\d+ m\) against 0\.002/);
});

// fs-fix13 (review s11 findings 1 and 2): the cold-bent test reads the design surface over the whole panel, border included, and holds the sum
// of the membrane and bending strains to the limit, since the outer face of a sheet that is stretched and bent at once carries both.
test('a panel whose tightest bend is on its border is not cold-bent: the grid fit over the interior nodes read R 0.76 m where the surface is R 0.68 m there', () => {
  const edge = [0, 0.2, 0.3, 0.8], ridge08 = ridgeOf(0.8);   // R 0.8 m on 3 mm sheet: 0.001875 at the fit's reading, 0.0022 on the border
  const p = only(ridge08, robotic, edge);
  assert.equal(p.process, 'robotic');
  const none = run(ridge08, schedule([panel(ridge08, 'P1', edge)]), { ...conventional, rationalise: { ...(conventional as any).rationalise, processes: ['cold-bent'] } }) as any;
  assert.match(report(none)!.unformable[0]!.figure, /outer-fibre strain 0\.002\d \(membrane 0\.0000 \+ bending 0\.002\d at radius 0\.6\d m\) against 0\.002/);
  // The same sheet over a gentler ridge stays cold-bent at the same place.
  assert.equal(only(ridgeOf(1.2), robotic, edge).process, 'cold-bent');
});
// A 3 m patch over a sphere of radius R, whose panels are too deep to be flat (over 5 mm) at the size that makes membrane and bending strain comparable.
const capOf = (R: number) => normalise({ kind: 'patch', control: Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) => {
  const x = -1.5 + 3 * i / 7, y = -1.5 + 3 * j / 7; return [x, y, R - Math.sqrt(R * R - x * x - y * y)]; })) });
test('a doubly curved cold-bent panel is held to membrane plus bending strain: 0.0018 and 0.0005 are each under 0.002 and their sum is not', () => {
  const sphere3 = capOf(3), centre = [0.4, 0.4, 0.6, 0.6];   // 0.6 m square on R 3 m: 7.8 mm off its best-fit plane, so not flat
  const p = only(sphere3, robotic, centre);
  assert.equal(p.process, 'robotic');
  const none = run(sphere3, schedule([panel(sphere3, 'P1', centre)]), { ...conventional, rationalise: { ...(conventional as any).rationalise, processes: ['cold-bent'] } }) as any;
  const figure = report(none)!.unformable[0]!.figure, found = /outer-fibre strain (0\.\d+) \(membrane (0\.\d+) \+ bending (0\.\d+) at/.exec(figure);
  assert.ok(found, figure);
  const [sum, membrane, bending] = [1, 2, 3].map(k => Number(found![k]));
  assert.ok(membrane! < 0.002 && bending! < 0.002 && sum! > 0.002, figure);
});

test('a profile with no rationalise block returns the schedule exactly as panelled', () => {
  const plate = patchOf(() => 0), input = schedule([panel(plate, 'P1', [0.4, 0.4, 0.6, 0.6])]), bare = { id: 'bare', limits: {} };
  assert.equal(run(plate, input, bare), input);
  assert.equal(report(input), null);
});

// A cylinder piece of radius R and half angle a about the y axis, carrying corners and radius_m and no grid.
const cylinderPiece = (R: number, a: number, id = 'C1') => {
  const P = (th: number, y: number): P3 => [R * Math.sin(th), y, R * Math.cos(th) - R];
  return { id, type: 'T1', kind: 'cylinder', radius_m: R, corners: [P(-a, 0), P(a, 0), P(a, 1), P(-a, 1)], developed: { width_m: 2 * R * a, length_m: 1 }, area_m2: 2 * R * a };
};
test('flat and cold-bent pieces carry a process and no grid or mould; a cold bend holds while s / 2R is within the strain limit (R of 0.75 m at 3 mm)', () => {
  const plate = patchOf(() => 0), flat = { id: 'F1', type: 'T1', kind: 'flat', corners: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], developed: { width_m: 1, length_m: 1 }, area_m2: 1 };
  const out = run(plate, schedule([flat, cylinderPiece(3, 0.2, 'C1'), cylinderPiece(0.74, 0.5, 'C2'), cylinderPiece(0.76, 0.5, 'C3')]), conventional) as any, rep = report(out)!;
  assert.deepEqual(out.items.map((p: any) => p.process), ['flat', 'cold-bent', 'cold-bent', 'cold-bent']);
  for (const p of out.items) { assert.equal('grid' in p, false); assert.equal('mould' in p, false); assert.equal('pose' in p, false); }
  assert.deepEqual(out.moulds, []); assert.equal(rep.double_panels, 0); assert.equal(rep.panels, 4);
  // 0.003 / 1.48 = 0.00203 is over 0.002; 0.003 / 1.52 = 0.00197 is under.
  assert.deepEqual(rep.unformable.map(u => u.panel), ['C2']); assert.match(rep.unformable[0]!.figure, /bending strain 0\.0020 at radius 0\.74 m against 0\.002/);
});

// Rigid copies of one grid (a quarter turn about z and a translation, with the grid indices re-ordered to match), so congruent panels need one mould.
const copy = (g: P3[][], k: number, shift: P3): P3[][] => {
  const turned = g.map(r => r.map(([x, y, z]) => [-y + shift[0], x + shift[1], z + shift[2]] as P3));
  return Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => (k % 2 ? turned[4 - j]![i]! : turned[i]![j]!)));
};
test('set cover: identical double panels share one mould per distinct shape, with orthonormal poses that put the mould on every panel', () => {
  const dome = patchOf(sphere), a = panel(dome, 'A1', [0.4, 0.4, 0.6, 0.6]), b = panel(dome, 'B1', [0.3, 0.3, 0.46, 0.46]);
  const items = [a, b, ...[1, 2, 3, 4, 5].map(k => ({ ...a, id: `A${k + 1}`, grid: copy(a.grid, k, [k * 3, 7 * k, 0.5 * k]) })), ...[1, 2].map(k => ({ ...b, id: `B${k + 1}`, grid: copy(b.grid, k, [20 + k, k, 0]) }))];
  const out = run(dome, schedule(items), conventional) as any, rep = report(out)!;
  const lead = out.items.map((p: any) => p.mould);
  assert.equal(out.moulds.length, 2, JSON.stringify(rep));
  assert.equal(new Set(lead.slice(0, 1).concat(lead.slice(2, 7))).size, 1);
  assert.equal(new Set(lead.slice(1, 2).concat(lead.slice(7))).size, 1);
  assert.notEqual(lead[0], lead[1]);
  for (const p of out.items) { assert.ok(rigid(p.pose), `pose of ${p.id} is rigid`); }
  assert.equal(rep.moulds, 2); assert.ok(rep.worst_fit_mm! <= 3);
});

test('the free job: the mould count falls well below the panel count, the cover is deterministic, every pose is rigid and all six rationalisation rows hold', async () => {
  const jobs = JSON.parse(readFileSync(new URL('../../../judge/jobs.json', import.meta.url), 'utf8')).jobs, free = jobs.find((j: any) => j.id === 'free');
  const { buildDoc, registry } = await import('../src/design.ts'), reg = await registry();
  const [, newArgs] = free.steps[0], [, frameArgs] = free.steps[1], [, panelArgs] = free.steps[2];
  const heights = newArgs.surface.heights_m, n = heights.length, size = newArgs.surface.size_m;
  const control = heights.map((row: number[], i: number) => row.map((h, j) => [(i / (n - 1) - 0.5) * size[0], (j / (n - 1) - 0.5) * size[1], h]));
  const spec = { id: 'free', profile: 'conventional-2026', surface: { kind: 'patch', control }, frame: { supports: 'low', ...frameArgs }, panels: { joint_m: 0.01, ...panelArgs } };
  const t0 = performance.now(), doc = buildDoc(spec as any, reg) as any, ms = performance.now() - t0;
  const doubles = doc.panels.items.filter((p: any) => p.kind === 'double'), moulded = doubles.filter((p: any) => p.process === 'moulded');
  // One strip count per cell: 40 panels, 36 moulded and 4 cold-bent, on 11 moulds.
  assert.equal(doubles.length, 40);
  assert.ok(doc.panels.moulds.length <= 12 && doc.panels.moulds.length < doubles.length / 3, `${doc.panels.moulds.length} moulds`);
  assert.equal(new Set(moulded.map((p: any) => p.mould)).size, doc.panels.moulds.length);
  for (const p of doubles) assert.ok(p.mould === null ? !('pose' in p) : rigid(p.pose), p.id);
  const again = buildDoc({ ...spec, id: 'free-again' } as any, reg) as any;
  assert.equal(JSON.stringify(again.panels), JSON.stringify(doc.panels));
  assert.ok(ms < 8000, `building and rationalising took ${ms} ms`);
  const card = await scoreDesign(doc, loadContext({ root, profile: 'conventional-2026' }));
  const reuse = card.rows.find((r: any) => r.id === 'mould-reuse').evidence;
  assert.equal(reuse.moulds, doc.panels.moulds.length); assert.ok(reuse.moulds <= reuse.allowed, `${reuse.moulds} moulds against the judge's greedy ${reuse.greedy} (${reuse.allowed} allowed)`);
  for (const id of ['mould-reuse', 'surface-deviation', 'kink-angle', 'divergence', 'panel-formable', 'panel-envelope']) assert.equal(card.rows.find((r: any) => r.id === id).score, 1, id);
  for (const id of ['kink-angle', 'divergence']) { const ev = card.rows.find((r: any) => r.id === id).evidence; assert.equal(ev.unpaired, 0, `${id}: every interior border faces a neighbour`); assert.equal(ev.uncovered_m, 0); }
  assert.equal(reuse.grid_off_mm, 0);
  const rep = reg.get('rationalise').api!.report(doc.panels);
  assert.equal(rep.double_panels, 40); assert.equal(rep.moulds, doc.panels.moulds.length); assert.equal(rep.unformable.length, 0);
});

test('rationalising the free job panels alone takes under two seconds', async () => {
  const dome = patchOf(sphere), items = Array.from({ length: 40 }, (_, k) => panel(dome, `P${String(k + 1).padStart(2, '0')}`, [0.1 + 0.02 * (k % 8), 0.1 + 0.02 * Math.floor(k / 8), 0.3 + 0.02 * (k % 8), 0.3 + 0.02 * Math.floor(k / 8)]));
  const t0 = performance.now(); run(dome, schedule(items), conventional);
  assert.ok(performance.now() - t0 < 2000);
});

test('a panel no offered process forms, and a panel alone on its mould where a family is required, are recorded with the figure that governs and a remedy', () => {
  const tight = patchOf(ball(1.5)), alone = patchOf((x, y) => 0.04 * (x * x * x + 3 * y * y));
  const hard = run(tight, schedule([panel(tight, 'P1', [0.4, 0.4, 0.6, 0.6])]), conventional) as any, hr = report(hard)!;
  const single = run(alone, schedule([panel(alone, 'P1', [0.2, 0.2, 0.4, 0.4]), panel(alone, 'P2', [0.6, 0.2, 0.8, 0.4])]), conventional) as any, sr = report(single)!;
  assert.equal(hr.unformable.length + sr.unformable.length > 0, true);
  const u = [...hr.unformable, ...sr.unformable][0]!;
  assert.match(hr.unformable[0]!.figure, /strain 0\.\d+ against 0\.05/); assert.equal(hr.unformable[0]!.process, 'moulded');
  assert.match(u.remedy, /smaller panels/); assert.match(u.remedy, /robotic-forming/);
  assert.match(sr.unformable.map(x => x.figure).join(' '), /needs a family of 2/);
  assert.match(sr.unformable.map(x => x.figure).join(' '), /nearest other panel fits at/);
  assert.equal(sr.unformable.every(x => x.process === 'moulded'), true);
});

test('every limit is read from the profile\'s rationalise block: a family of one lets a panel alone on its mould stand, and the fit comes from the same block', () => {
  const alone = patchOf((x, y) => 0.04 * (x * x * x + 3 * y * y)), items = () => schedule([panel(alone, 'P1', [0.2, 0.2, 0.4, 0.4]), panel(alone, 'P2', [0.6, 0.2, 0.8, 0.4])]);
  assert.ok(report(run(alone, items(), conventional) as object)!.unformable.length > 0);
  const lenient = structuredClone(conventional) as any; lenient.rationalise.min_family.value = 1;
  const out = run(alone, items(), lenient) as any, rep = report(out)!;
  assert.equal(rep.unformable.length, 0); assert.equal(out.moulds[0].tolerance_m, 0.003);
  const tight = structuredClone(lenient) as any; tight.rationalise.mould_fit_m.value = 0.0005;
  assert.equal(run(alone, items(), tight).moulds![0]!.tolerance_m, 0.0005);
  assert.deepEqual(rationalise.api.limits(robotic)!.processes, ['flat', 'cold-bent', 'moulded', 'robotic']); assert.equal(rationalise.api.limits(conventional)!.margin_share, 0.1); assert.equal(rationalise.api.limits(robotic)!.margin_share, null);
});
