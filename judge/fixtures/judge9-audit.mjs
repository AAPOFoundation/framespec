// fs-judge9 audit: the cladding-rationalisation measurements against hand-worked answers, the fixtures against their
// builder, and the contract's reach (every document without it gets n/a from all six rows, so no earlier total moves).
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { JUDGE, loadContext, readJson, runCheck } from '../lib/api.mjs';
import { allowedMoulds, byId, chordSignature, envelopeRatio, flatness, gridFit, mayFit, gridGauss, greedyMoulds, poseOf, rationalised, rigidFit, place, seam, sharedEdges, strainOf, fabricated } from '../lib/rationalise.mjs';
import { buildAll, rotationAbout } from './build-rationalise.mjs';
import { rationaliseCases } from './rationalise-cases.mjs';
export const RATIONALISE_CHECKS = ['mould-reuse', 'surface-deviation', 'kink-angle', 'divergence', 'panel-formable', 'panel-envelope'];
const grid = (f, n = 5, h = 0.25) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => f((i - (n - 1) / 2) * h, (j - (n - 1) / 2) * h)));
const near = (a, b, tol) => Number.isFinite(a) && Math.abs(a - b) <= tol;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export async function judge9Audit() {
  const out = [], test = async (name, f) => { try { out.push({ name, ok: !!await f() }); } catch (e) { out.push({ name, ok: false, error: String(e.message) }); } };
  // Curvature: a paraboloid z = (x^2 + y^2) / 2R is its own quadric at the apex, K = 1 / R^2 there and less elsewhere.
  await test('gauss-paraboloid', () => near(gridGauss(grid((x, y) => [x, y, (x * x + y * y) / 10])), 1 / 25, 1e-3 / 25));
  // A saddle z = x y / R has K = -1 / R^2 at the origin (|K| is reported) and a plane has none.
  await test('gauss-saddle-and-plane', () => near(gridGauss(grid((x, y) => [x, y, x * y / 4])), 1 / 16, 1e-3 / 16) && gridGauss(grid((x, y) => [x, y, 0.3 * x - 0.2 * y])) < 1e-12);
  // Strain |K| r^2 / 6 against Bertrand-Diguet-Puiseux on a sphere of radius 5: a geodesic circle of radius r has circumference
  // 2 pi R sin(r / R), so the rim shortens by 1 - sin(r/R) / (r/R) = r^2 / 6R^2 - r^4 / 120 R^4 + ..., within 1 % at r = 0.8 m.
  await test('strain-sphere', () => { const R = 5, g = grid((x, y) => { const z = Math.sqrt(R * R - x * x - y * y); return [x, y, z]; }, 5, 0.283), r = Math.hypot(4 * 0.283, 4 * 0.283) / 2;
    const exact = 1 - Math.sin(r / R) / (r / R), s = strainOf(g); return near(s, r * r / (6 * R * R), 0.01 * s) && near(s, exact, 0.01 * s); });
  await test('flatness', () => { const f = flatness(grid((x, y) => [x, y, 0.1 * x])), c = flatness(grid((x, y) => [x, y, (x * x) / 2]));
    return f.off < 1e-12 && f.wall < 1e-6 && c.off > 0.06 && c.off < 0.13 && c.wall > 20; });   // a 1 m strip of z = x^2/2: depth 0.125, slopes to atan(0.5)
  // Rigid fits: Horn's rotation reproduces a known turn exactly; the eight grid orientations find a quarter-turned copy.
  await test('rigid-fit', () => { const T = rotationAbout([1, 2, 3], 30, [0.5, -1, 2]), pose = poseOf(T), a = grid((x, y) => [x, y, x * x - 0.4 * y * y]).flat();
    const r = rigidFit(a, a.map(p => place(pose, p))); return r.max < 1e-12 && r.pose.R.every((row, i) => row.every((x, j) => near(x, T[i][j], 1e-12))); });
  await test('grid-fit-orientation', () => { const g = grid((x, y) => [x, y, x * x + 0.3 * x * y]), pose = poseOf(rotationAbout([0, 0, 1], 90, [0, 0, 0])), turned = g.map(r => r.map(p => place(pose, p)));
    const rot = turned[0].map((_, j) => turned.map(r => r[j]).reverse()); return gridFit(g, rot).max < 1e-12 && gridFit(g, g.map(r => r.map(p => [p[0], p[1], p[2] * 1.1]))).max > 1e-3; });
  // Each of the eight ways a square grid can lie on another is found: the grid re-indexed by every symmetry of the square
  // (and moved rigidly) fits back exactly, and a grid of another size, a ragged grid or a missing one fits nothing.
  await test('grid-fit-eight-orientations', () => { const g = grid((x, y) => [x, y, 0.7 * x * x + 0.2 * x * y - 0.4 * y * y + 0.1 * x * x * y]), n = g.length, T = poseOf(rotationAbout([1, -2, 0.5], 25, [1, 1, 1]));
    const maps = [(i, j) => [i, j], (i, j) => [j, n - 1 - i], (i, j) => [n - 1 - i, n - 1 - j], (i, j) => [n - 1 - j, i], (i, j) => [j, i], (i, j) => [i, n - 1 - j], (i, j) => [n - 1 - j, n - 1 - i], (i, j) => [n - 1 - i, j]];
    return maps.every(f => { const b = Array.from({ length: n }, () => new Array(n)); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const [p, q] = f(i, j); b[p][q] = place(T, g[i][j]); } return gridFit(g, b).max < 1e-12; })
      && gridFit(g, grid((x, y) => [x, y, 0], 4)).max === Infinity && gridFit(g, g.map((r, i) => (i === 2 ? r.slice(1) : r))).max === Infinity && gridFit(null, g).max === Infinity; });
  await test('panel-id-order', () => same(['P2', 'P10', 'P1', 'P3', 'P10'].map(id => ({ id })).sort(byId).map(p => p.id), ['P1', 'P10', 'P10', 'P2', 'P3']) && byId({ id: 'a' }, { id: 'a' }) === 0);
  await test('pose-rigid-only', () => poseOf([[1, 0, 0, 1], [0, 1, 0, 2], [0, 0, 1, 3]]) && !poseOf([[1.01, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]]) && !poseOf([[-1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]]) && !poseOf([[1, 0, 0], [0, 1, 0], [0, 0, 1]]) && !poseOf(null));
  await test('allowed-moulds', () => allowedMoulds(9, 0.1) === 10 && allowedMoulds(25, 0.1) === 27 && allowedMoulds(10, 0.15) === 11 && allowedMoulds(9, null) === null && allowedMoulds(40, 0) === 41 && allowedMoulds(0, 0.1) === 1);
  // Greedy cover by hand: P10, P2 and P3 are one shape (moved and turned), P1 another. Each of the three covers three panels,
  // so the tie goes to P10, first in string order; P1 is left for a mould of its own.
  await test('greedy-ties-by-id', () => { const s = grid((x, y) => [x, y, (x * x + y * y) / 4]), other = grid((x, y) => [x, y, (x * x - y * y) / 4]), mv = (g, T) => g.map(r => r.map(p => place(poseOf(T), p)));
    const picks = greedyMoulds([{ id: 'P2', grid: mv(s, rotationAbout([0, 0, 1], 0, [0, 0, 0]).map((r, k) => [...r.slice(0, 3), [5, 0, 0][k]])) }, { id: 'P3', grid: mv(s, rotationAbout([1, 1, 0], 40, [2, 2, 2])) }, { id: 'P1', grid: other }, { id: 'P10', grid: s }], 0.003);
    return same(picks, [{ id: 'P10', panels: ['P10', 'P2', 'P3'] }, { id: 'P1', panels: ['P1'] }]); });
  // Seams on two flat plates sharing the border x = 0: moved 9 mm along the normal, a 9 mm gap and no kink; turned 4 degrees
  // about the shared border, a 4 degree kink and no gap.
  await test('seam-gap-and-kink', () => { const A = { id: 'A', grid: grid((x, y) => [x - 0.5, y, 0]) }, B = { id: 'B', grid: grid((x, y) => [x + 0.5, y, 0.009]) }, T = poseOf(rotationAbout([0, 1, 0], 4, [0, 0, 0]));
    const C = { id: 'C', grid: grid((x, y) => place(T, [x + 0.5, y, 0])) }, d = { panels: { items: [] } }, f = p => fabricated(d, p), e1 = sharedEdges([A, B]), e2 = sharedEdges([A, C]);
    const s1 = e1.length === 0 ? null : seam(f(A), f(B), e1[0].points), s2 = seam(f(A), f(C), e2[0].points);
    return e1.length === 0 && sharedEdges([A, B], 0.01).length === 1 && near(seam(f(A), f(B), sharedEdges([A, B], 0.01)[0].points).gap, 0.009, 1e-12) && s1 === null && near(s2.kink, 4, 1e-6) && s2.gap < 1e-12 && e2.length === 1; });
  await test('envelope-box', () => { const env = { length_m: 4, width_m: 2, depth_m: 0.1, allowance_m: 0.1 }, plate = grid((x, y) => [x * 3, y, 0]), T = poseOf(rotationAbout([0, 0, 1], 30, [0, 0, 0]));
    return near(envelopeRatio(plate, env).ratio, 0.8, 1e-9) && near(envelopeRatio(plate.map(r => r.map(p => place(T, p))), env).ratio, 0.8, 1e-9); });
  // The fixtures are what the builder makes, and the saved cases carry the builder's ops unchanged.
  const all = buildAll(), base = n => readJson(join(JUDGE, 'fixtures', 'design', 'base', n + '.json')), absurd = n => readJson(join(JUDGE, 'fixtures', 'design', 'absurd', n + '.json'));
  await test('bases-reproducible', () => same(all.own, base('rationalise-own')) && same(all.greedy, base('rationalise-greedy')) && same(all.absurd.flat, absurd('r1-one-flat-mould')) && same(all.absurd.empty, absurd('r2-moulds-missing')));
  // The greedy pre-filter never rules out a pair that fits: on the free job's 36 panels at 3, 20 and 60 mm, every pair whose
  // gridFit is within the tolerance passes the chord test.
  await test('greedy-prefilter-sound', () => { const ps = all.own.panels.items; let fits = 0;
    for (const tol of [0.003, 0.02, 0.06]) for (const a of ps) for (const b of ps) if (gridFit(a.grid, b.grid).max <= tol) { fits++; if (!mayFit(chordSignature(a.grid), chordSignature(b.grid), tol)) return false; }
    return fits > 3 * 36 * 4; });
  await test('greedy-clusters', () => all.picks.length === 9 && all.picks.every(p => p.panels.length === 4));
  for (const [id, list] of Object.entries(rationaliseCases(all))) await test(`cases-in-sync:${id}`, () => { const saved = readJson(join(JUDGE, 'fixtures', 'design', id + '.cases.json'));
    // fs-judge22: the cage seam cases (bases cage-*) are written by hand beside the builder's, as panel-class-allowed's and the suite's
    return same(JSON.parse(JSON.stringify(list)), (id === 'panel-class-allowed' || id === '_suite') ? saved.filter(c => c.id.startsWith('rationalise-')) : saved.filter(c => !String(c.base).startsWith('cage-'))); });
  // Reach: no document without the contract, among every saved base and absurd design, gets anything but n/a from the six rows;
  // fs-judge22: except divergence and kink-angle on a cage with panels, which read every cage panel (lib/rationalise.mjs seamDesign).
  const seamOnCage = (c, doc) => (c.id === 'divergence' || c.id === 'kink-angle') && doc.surface?.kind === 'cage' && (doc.panels?.items ?? []).length > 0;
  const checks = await Promise.all(RATIONALISE_CHECKS.map(async id => (await import(`../checks/design/${id}.mjs`)).default)), ctxs = ['conventional-2026', 'robotic-forming'].map(profile => loadContext({ data: join(JUDGE, 'fixtures', 'data'), profile }));
  await test('n/a-without-the-contract', async () => { let seen = 0;
    for (const dir of ['base', 'absurd']) for (const name of readdirSync(join(JUDGE, 'fixtures', 'design', dir)).filter(n => n.endsWith('.json') && n !== 'index.json' && !/^(rationalise-|r\d-)/.test(n))) {
      const doc = readJson(join(JUDGE, 'fixtures', 'design', dir, name)); if (rationalised(doc)) return false;
      for (const ctx of ctxs) for (const c of checks) { if (seamOnCage(c, doc)) continue; seen++; if ((await runCheck(c, doc, ctx)).status !== 'n/a') return false; } }
    return seen > 600; });
  return out;
}
