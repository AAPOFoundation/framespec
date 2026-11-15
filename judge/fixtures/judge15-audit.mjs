// fs-judge15 audit: the repairs from review s11, each against a hand-worked answer (known good) and a seeded fault, without
// product code. (1) Curvature over the whole panel, border included (lib/rationalise.mjs gridCurvatureAll, panelCurvature);
// (2) the outer fibre's strain, membrane plus bending (panelStrain); (3) refined seam samples between two own grids on the
// p-curve their bound describes; (4) the principal spreads in the greedy signature.
import { join } from 'node:path';
import { JUDGE, dataDirOf, loadContext, readJson, runCheck } from '../lib/api.mjs';
import formable from '../checks/design/panel-formable.mjs';
import { chordSignature, fabricationOf, halfDiagonal, panelCurvature, gridCurvature, gridCurvatureAll, gridFit, greedyMoulds, byId, mayFit, panelStrain, seamBound, stretchOf, surfaceEdges } from '../lib/rationalise.mjs';
const doc = n => readJson(join(JUDGE, 'fixtures/design/base', n + '.json')), near = (a, b, tol) => Math.abs(a - b) <= tol;
const grid = (f, n = 5) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => f(i / (n - 1), j / (n - 1))));
// A deterministic generator for the signature trials (mulberry32).
const rng = seed => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// The greedy cover with no pre-filter at all: every pair fitted (the reference the signature must not change).
function plainGreedy(panels, tol) {
  const list = panels.filter(p => Array.isArray(p.grid)).sort(byId), cover = list.map(a => list.filter(b => b === a || gridFit(a.grid, b.grid).max <= tol).map(b => b.id)), open = new Set(list.map(p => p.id)), picks = [];
  while (open.size) { let best = null; list.forEach((p, i) => { const fresh = cover[i].filter(id => open.has(id)), n = fresh.length; if (n && (!best || 1 / n + 0.1 < best.cost)) best = { cost: 1 / n + 0.1, id: p.id, panels: fresh }; });
    for (const id of best.panels) open.delete(id); picks.push({ id: best.id, panels: best.panels }); }
  return picks;
}
export async function judge15Audit() {
  const out = [], test = async (name, f) => { let ok = false; try { ok = !!(await f()); } catch { ok = false; } out.push({ name, ok }); };
  // (1) Known good: a cylinder R = 1 m sampled at its nodes reads 1 / R over the whole panel as at its interior nodes.
  await test('whole-panel-cylinder', () => { const g = grid((s, t) => [0.4 * s, Math.sin(0.4 * t), 1 - Math.cos(0.4 * t)]), a = gridCurvatureAll(g), b = gridCurvature(g);
    return near(a.kmax, 1, 0.005) && near(b.kmax, 1, 0.005) && a.K < 1e-3; });
  // (1) Seeded fault on the design surface: the pavilion's patch-corner panels (pav-rob-03 P68, P215, P282, cold-bent). The
  // interior fit reads R 0.78 to 0.82 m; the design surface over each panel bends to R 0.323 m at the patch corner (review s11
  // measured 0.305 m one step nearer the corner), bending 0.0046 and membrane 0.0046 against 0.002.
  await test('whole-panel-pavilion-corners', () => { const d0 = doc('rationalise-s10-pav-rob-03'), d = { ...d0, surface: { kind: 'patch', control: d0.surface.control } }, fab = fabricationOf(d);
    return ['P68', 'P215', 'P282'].every(id => { const p = d.panels.items.find(q => q.id === id), e = panelStrain(fab.get(p), 0.003, 0.0005);
      // fs-judge16: the membrane on these 0.17 m wide strips is now |K| y^2 / 2, about 0.0002 (blocked.md); the whole-panel K is
      // pinned by the fs-judge15 disc figure |K| d^2 / 6 > 0.0045, and the outer fibre still fails cold-bent on bending alone.
      return e.over === 'surface' && 1 / e.kmax < 0.33 && 1 / gridCurvature(p.grid).kmax > 0.77 && e.bending > 0.0045 && e.K * halfDiagonal(p.grid) ** 2 / 6 > 0.0045 && e.membrane < 0.001 && e.outer > 0.002; }); });
  // (1) Seeded fault on the design surface: review s11's tight cylinder at purlin spacing 0.4 m (tc-rob-p0.4), P31 cold-bent:
  // the interior fit reads R 0.815 m, the design surface over the panel 0.687 m, bending 0.003 / (2 x 0.687) = 0.00218.
  await test('whole-panel-tc-rob-p04', () => { const d = doc('rationalise-s11-tc-rob-p04'), fab = fabricationOf(d), p = d.panels.items.find(q => q.id === 'P31'), f = fab.get(p), e = panelStrain(f, 0.003, 0.0005);
    return e.over === 'surface' && near(1 / e.kmax, 0.687, 0.002) && near(1 / gridCurvature(p.grid).kmax, 0.815, 0.002) && e.bending > 0.002; });
  // (1) A moulded panel is read on its mould between the cut's parameters: on rationalise-own every mould is the design surface cut
  // exactly, so the mould reading equals the design surface's over the same panel recorded as an own grid (to 0.5 %).
  await test('whole-panel-mould-equals-surface', () => { const d = doc('rationalise-own'), fab = fabricationOf(d), p = d.panels.items.find(q => q.id === 'P15'), m = panelCurvature(fab.get(p));
    const own = { ...d, panels: { ...d.panels, items: d.panels.items.map(q => (q === p ? { ...q, process: 'robotic', mould: null, pose: undefined } : q)) } }, q = own.panels.items.find(x => x.id === 'P15'), s = panelCurvature(fabricationOf(own).get(q));
    return m.over === 'mould' && s.over === 'surface' && near(m.kmax, s.kmax, 0.005 * s.kmax) && near(m.K, s.K, 0.005 * s.K) && m.K > 0; });
  // (1) The moulded and robotic membrane ratio is the whole-panel strain over the process limit: with strain.moulded lowered to
  // 0.001 every moulded panel of rationalise-own is past it, and the worst ratio is its membrane strain / 0.001.
  await test('moulded-membrane-ratio', async () => { const d = doc('rationalise-own'), ctx = loadContext({ data: dataDirOf(join(JUDGE, '..')), profile: 'robotic-forming' }), rat = ctx.profile.rationalise;
    const low = { ...ctx, profile: { ...ctx.profile, rationalise: { ...rat, strain: { ...rat.strain, moulded: { value: 0.001 } } } } }, r = await runCheck(formable, d, low), fab = fabricationOf(d);
    const worst = d.panels.items.find(p => p.id === r.evidence.worst), m = panelStrain(fab.get(worst), 0, 0.0005).membrane;
    return r.evidence.not_formable > 0 && near(r.evidence.ratio, +(m / 0.001).toFixed(4), 1e-9); });
  // (2) The outer fibre: a sphere cap R = 1 m, 0.12 m square, half-diagonal r = 0.0849 m. Membrane r^2 / 6 = 0.00120, bending
  // 0.003 / 2 = 0.00150: the larger (0.0015) passes 0.002, the sum (0.0027) does not; outer is exactly their sum.
  await test('outer-fibre-sum', () => { const g = grid((s, t) => { const x = -0.06 + 0.12 * s, y = -0.06 + 0.12 * t; return [x, y, Math.sqrt(1 - x * x - y * y)]; }), e = panelStrain({ own: true, grid: g, lattice: null }, 0.003);
    return e.over === 'grid' && near(e.bending, 0.0015, 0.00002) && near(e.membrane, 0.0012, 0.00003) && e.outer === e.membrane + e.bending && Math.max(e.membrane, e.bending) < 0.002 && e.outer > 0.002; });
  // (2) Known good: a developable panel (the cylinder) has no membrane strain, so the sum is the bending strain s / 2R alone.
  await test('outer-fibre-developable', () => { const g = grid((s, t) => [0.4 * s, Math.sin(0.4 * t), 1 - Math.cos(0.4 * t)]), e = panelStrain({ own: true, grid: g, lattice: null }, 0.003);
    return e.membrane < 1e-6 && near(e.outer, 0.0015, 0.00001); });
  // (3) Two own grids on the design surface that share a whole border: every sample refined between their nodes lies on the shared
  // chord for both, so the sampled gap is 0 and within its bound. Refinement is forced (kink limit 0.01 degrees). Until fs-judge15
  // the refined samples were closest points, up to 3.35 mm apart on this design (review s11 finding 4).
  await test('pcurve-refined-samples', () => { const d0 = doc('rationalise-s10-pav-rob-03'), d = { ...d0, surface: { kind: 'patch', control: d0.surface.control } }, fab = fabricationOf(d);
    const E = surfaceEdges(d, d.panels.items), opts = { onLimit: 0.0005, gapEps: 0.0006, kinkEps: 0, gapLimit: 0.006, kinkLimit: 0.01, share: 0.1, depth: 3 }; let n = 0, worst = 0;
    for (const e of E.pairs) { const fa = fab.get(e.a), fb = fab.get(e.b); const ends = f => { const g = f.grid, k = g.length - 1; return [g[0][0], g[k][0], g[k][k], g[0][k]]; }, whole = [fa, fb].every(f => [e.points[0], e.points.at(-1)].every(x => ends(f).some(c => Math.hypot(c[0] - x[0], c[1] - x[1], c[2] - x[2]) < 1e-6)));
      if (!fa.own || !fb.own || !fa.lattice || !fb.lattice || !whole) continue;
      const r = seamBound(fa, fb, e.points, stretchOf(d, e), opts); worst = Math.max(worst, r.gap); if (!(r.gap <= r.gapBound + 1e-12)) return false; if (++n >= 40) break; }
    return n >= 40 && worst < 1e-6; });
  // (4) The 2 tol argument for the principal spreads: a grid placed rigidly and moved by up to tol at every point never fails
  // mayFit against itself (300 random trials, tol 3 mm), and the spreads of the placed copy move by at most tol.
  await test('signature-spreads-two-tol', () => { const r = rng(15), tol = 0.003;
    for (let k = 0; k < 300; k++) { const a = grid((s, t) => [s * (0.5 + r()), t * (0.5 + r()), 0.3 * (r() - 0.5) * s * t + 0.1 * Math.sin(3 * s * r())]);
      const q = [r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5], m = Math.hypot(...q), [w, x, y, z] = q.map(v => v / m);
      const R = [[w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z]];
      const b = a.map(row => row.map(p => { const d = [r() - 0.5, r() - 0.5, r() - 0.5], l = Math.hypot(...d), s = tol * r() / l; return R.map((rr, i) => rr[0] * p[0] + rr[1] * p[1] + rr[2] * p[2] + 5 + d[i] * s); }));
      const sa = chordSignature(a), sb = chordSignature(b); if (!mayFit(sa, sb, tol) || !sa.slice(-3).every((v, i) => Math.abs(v - sb[sb.length - 3 + i]) <= tol + 1e-12)) return false; }
    return true; });
  // (4) Seeded fault (review s11 greedy-adv2): same corners and centre, an antisymmetric bulge 4 mm per panel; 400 panels need
  // 400 moulds, found in well under a second (5.5 s before the spreads, every pair fitted).
  await test('signature-same-corners-and-centre', () => { const anti = k => grid((s, t) => [k * 2 + s * 1.2, t * 1.2, 0.004 * k * Math.sin(2 * Math.PI * s) * Math.sin(Math.PI * t)]);
    const ps = Array.from({ length: 400 }, (_, k) => ({ id: 'P' + String(k).padStart(4, '0'), kind: 'double', grid: anti(k) })), t0 = performance.now(), picks = greedyMoulds(ps, 0.003);
    return picks.length === 400 && performance.now() - t0 < 3000; });
  // (4) Known good: the cover is the cover of every pair fitted with no pre-filter, on both greedy fixtures.
  await test('signature-cover-unchanged', () => ['rationalise-greedy', 'rationalise-own'].every(n => { const d = doc(n), ps = d.panels.items.filter(p => p.kind === 'double');
    return JSON.stringify(greedyMoulds(ps, 0.003)) === JSON.stringify(plainGreedy(ps, 0.003)); }));
  return out;
}
