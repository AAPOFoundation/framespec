// fs-judge16 audit: the repairs from review s12, each against a known good and a seeded fault, without product code.
// (1) Membrane strain on the panel's width: |K|max min(r^2 / 6, A(y1, g1), A(y2, g2)) (lib/rationalise.mjs panelStrain,
// membraneLengths, stripArea), checked against a converged least-squares flat blank (fixtures/flat-blank.mjs), which is the
// strain of one achievable flat-to-shape map, so the least strain a sheet needs is at most it; (2) knot lines in the
// curvature lattice (panelCurvature); (3) the greedy cover's cost bound, at most N (N - 1) gridFit calls.
import { join } from 'node:path';
import { JUDGE, dataDirOf, loadContext, readJson, runCheck } from '../lib/api.mjs';
import formable from '../checks/design/panel-formable.mjs';
import { fabricationOf, greedyMoulds, halfDiagonal, membraneLengths, panelCurvature, panelLattice, panelStrain, stripArea } from '../lib/rationalise.mjs';
import { fdCurvature, patchPoint } from '../lib/patch.mjs';
import { gnFlatten } from './flat-blank.mjs';
const doc = n => readJson(join(JUDGE, 'fixtures/design/base', n + '.json')), fitted = d => (d.surface?.kind === 'formfind' ? { ...d, surface: { kind: 'patch', control: d.surface.control } } : d);
// z = a x^2 + b y^2 + c x y over [-A, A]^2 as one bicubic Bezier patch (exact: the Bernstein coefficients of x^2 are the
// blossoms A^2, -A^2 / 3, -A^2 / 3, A^2 and of x the averages -A, -A / 3, A / 3, A).
const quadric = (a, b, c, A) => { const xx = [A * A, -A * A / 3, -A * A / 3, A * A], x = [-A, -A / 3, A / 3, A];
  return { kind: 'patch', control: [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => [x[i], x[j], a * xx[i] + b * xx[j] + c * x[i] * x[j]])) }; };
// A panel on a mould S cut by the parameter quad uvAt(s, t): the mould reading, which takes any quad (squares, skewed and
// curved strips, triangle-like cells with a nearly collapsed side).
const cutPanel = (S, uvAt, n = 5) => { const cut = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => ({ uv: uvAt(i / (n - 1), j / (n - 1)) })));
  return { own: false, shape: S, cut, grid: cut.map(r => r.map(c => patchPoint(S, ...c.uv))) }; };
const A = 1.5, U = x => (x + A) / (2 * A), rect = (u0, v0, u1, v1) => (s, t) => [U(u0) + (U(u1) - U(u0)) * s, U(v0) + (U(v1) - U(v0)) * t];
const quad = (p00, p10, p11, p01) => (s, t) => [0, 1].map(k => U((1 - s) * (1 - t) * p00[k] + s * (1 - t) * p10[k] + s * t * p11[k] + (1 - s) * t * p01[k]));
const arc = (r0, r1, a0, a1) => (s, t) => { const a = a0 + (a1 - a0) * s, r = r0 + (r1 - r0) * t; return [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)]; };
// The converged blank of a mould panel, sampled at 16 cells across its shorter middle line (cap 129).
function blank(f) {
  const n = f.grid.length, c = f.cut, P = (x, y) => { const i = Math.min(n - 2, Math.floor(x)), j = Math.min(n - 2, Math.floor(y)), s = x - i, t = y - j;
    return patchPoint(f.shape, ...[0, 1].map(k => (1 - s) * (1 - t) * c[i][j].uv[k] + s * (1 - t) * c[i + 1][j].uv[k] + s * t * c[i + 1][j + 1].uv[k] + (1 - s) * t * c[i][j + 1].uv[k])); };
  const m = (n - 1) / 2, d = (p, q) => Math.hypot(...p.map((x, k) => x - q[k])), lu = d(P(n - 1, m), P(0, m)), lv = d(P(m, n - 1), P(m, 0)), h = Math.min(lu, lv) / 16;
  const nu = Math.min(129, Math.max(9, Math.round(lu / h) + 1)), nv = Math.min(129, Math.max(9, Math.round(lv / h) + 1));
  return gnFlatten(Array.from({ length: nu }, (_, i) => Array.from({ length: nv }, (_, j) => P((n - 1) * i / (nu - 1), (n - 1) * j / (nv - 1))))).principal;
}
export async function judge16Audit() {
  const out = [], test = async (name, f) => { let ok = false; try { ok = !!(await f()); } catch { ok = false; } out.push({ name, ok }); };
  const dome = quadric(1 / 6, 1 / 6, 0, A), saddle = quadric(1 / 6, -1 / 6, 0, A), twist = quadric(0, 0, 1 / 2, A);
  // (1) Known good, the review's strip: a sphere-like dome R 3 m, strip 0.25 x 2.4 m. The rule reads the strip term
  // |K| y^2 / 2 (y = 0.127 m, about the half width), 1.6 times the converged blank; the disc rule of fs-judge15 (r half the
  // corner diagonal, 1.21 m) read 48 times it.
  await test('membrane-strip-width', () => { const f = cutPanel(dome, rect(-1.2, 0.4, 1.2, 0.65)), e = panelStrain(f, 0), b = blank(f), old = e.K * halfDiagonal(f.grid) ** 2 / 6;
    return e.by === 'strip' && e.membrane >= b && e.membrane <= 2 * b && old > 30 * b; });
  // (1) Known good, never below the blank: squares at the crown and the corner, strips aligned and skewed, a parallelogram, a
  // strip curved within the surface, triangle-like cells (one side 5 % of the other) and a sliver, on a dome, a saddle and a
  // twisted saddle z = x y / 2. The least ratio found was 1.02 (a half-ring strip around the dome's crown).
  await test('membrane-never-below-blank', () => [dome, saddle, twist].every(S => [rect(-0.3, -0.3, 0.3, 0.3), rect(0.8, 0.8, 1.4, 1.4), rect(-0.75, -0.15, 0.75, 0.15),
    quad([-1, -0.8], [0.8, 1], [1, 0.8], [-0.8, -1]), quad([-0.6, -0.3], [0.6, 0], [0.6, 0.6], [-0.6, 0.3]), arc(0.2, 0.26, 0, Math.PI), arc(0.06, 0.14, 0, 1.5 * Math.PI),
    quad([-0.4, -0.02], [0.5, -0.5], [0.5, 0.5], [-0.4, 0.02]), quad([0.2, 0.98], [1.4, 0.3], [1.4, 1.4], [0.2, 1.02]), quad([-1.2, 0], [1.2, -0.2], [1.2, 0.2], [-1.2, 0.01])]
    .every(uv => { const f = cutPanel(S, uv); return panelStrain(f, 0).membrane >= blank(f); })));
  // (1) Seeded fault: the strip term without the geodesic-curvature factor, |K| y^2 / 2, on a strip bent around the dome's
  // crown (three quarters of a ring, radii 0.18 to 0.42 m, g y about 0.4) reads 0.70 of the converged blank; with the factor
  // (1/2 + g y / 6) / (1 - g y) the rule reads 1.58 times it.
  await test('membrane-curved-strip-factor', () => { const f = cutPanel(dome, arc(0.06, 0.14, 0, 1.5 * Math.PI)), e = panelStrain(f, 0), m = membraneLengths(panelLattice(f)), b = blank(f);
    const plain = e.K * Math.min(m.r * m.r / 6, m.y1 * m.y1 / 2, m.y2 * m.y2 / 2); return plain < 0.8 * b && e.membrane > 1.3 * b && e.g * e.y > 0.3; });
  // (1) The factor itself: A(y, 0) = y^2 / 2, A grows with g, and is Infinity at g y >= 1 (the flat image would fold).
  await test('membrane-strip-area', () => Math.abs(stripArea(0.2, 0) - 0.02) < 1e-15 && stripArea(0.2, 2) > 0.02 * 1.5 && stripArea(0.2, 5) === Infinity && stripArea(0.2, 6) === Infinity);
  // (1) Known good, developable: a cylinder R 1 m has K = 0 and membrane 0, so the outer fibre is s / 2R.
  await test('membrane-developable', () => { const g = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => [0.6 * i / 4, Math.sin(-0.4 + 0.8 * j / 4), 1 - Math.cos(-0.4 + 0.8 * j / 4)]));
    const e = panelStrain({ own: true, grid: g, lattice: null }, 0.003); return e.membrane < 2e-5 && Math.abs(e.bending - 0.0015) < 2e-5; });
  // (1) Known good on the review's pavilion (s12, conventional, 176 panels): the ten moulded panels fs-judge15 read past the
  // 0.05 moulded limit (P22 at 0.0964, a 5 cm band of |K| up to 0.99 per m^2 at the patch's free edge spread over a 0.72 m
  // half-diagonal) read within it as strips: P22 0.0181, against a converged blank of 0.0017. panel-formable scores 1.
  await test('membrane-pavilion-moulded', async () => { const d0 = doc('rationalise-s12-pav-conv-05'), d = fitted(d0), fab = fabricationOf(d), p = d.panels.items.find(q => q.id === 'P22'), e = panelStrain(fab.get(p), 0, 0.0005);
    const ctx = { ...loadContext({ data: dataDirOf(join(JUDGE, '..')), thresholds: readJson(join(JUDGE, 'thresholds.json')), profile: 'conventional-2026' }), judge: JUDGE }, r = await runCheck(formable, d, ctx);
    return e.by === 'strip' && e.membrane < 0.02 && e.K * halfDiagonal(p.grid) ** 2 / 6 > 0.09 && r.score === 1 && r.evidence.not_formable === 0; });
  // (1) Known good and seeded fault on form-found recipe 2 (s12 ff2-conv): P12, a 0.13 x 1.15 m strip recorded moulded, now
  // reads outer fibre 0.00017 + 0.00134 = 0.00151, cold-bendable under 0.002 (fs-judge15 read 0.00501 + 0.00134); P46, a
  // 0.26 x 1.54 m strip, still needs 0.00142 + 0.00124 = 0.00266 and stays moulded (its converged blank is 0.00043, so the
  // rule keeps a factor of 3 there).
  await test('membrane-ff2-strips', () => { const d = fitted(doc('rationalise-s12-ff2-conv')), fab = fabricationOf(d), at = id => { const p = d.panels.items.find(q => q.id === id); return { p, e: panelStrain(fab.get(p), 0.003, 0.0005) }; };
    const a = at('P12'), b = at('P46'); return a.e.outer < 0.002 && a.e.K * halfDiagonal(a.p.grid) ** 2 / 6 > 0.004 && b.e.outer > 0.002 && b.e.membrane < 0.05; });
  // (1) Seeded fault that must still fail: a wide strip 0.6 x 1.5 m on a dome R 1.2 m, whose converged blank needs about
  // 0.018, is far past the cold-bent limit under the new rule too.
  await test('membrane-wide-strip-still-fails', () => { const f = cutPanel(quadric(1 / 2.4, 1 / 2.4, 0, A), rect(-0.75, -0.3, 0.75, 0.3)), e = panelStrain(f, 0.003); return e.membrane > 0.02 && e.outer > 0.002; });
  // (2) Knot lines. Review s12's ridge: a 13 x 5 net with the middle row raised 0.15 m puts a curvature ridge on the knot
  // u = 0.5, which a panel three spans long (lattice step 0.01875) has midway between two lattice lines. The uniform 17 x 17
  // lattice under-reads kappa_max by 12.8 % against a dense read (1601 lines along u); with the knot lines the surface and
  // the mould readings both equal the dense read.
  await test('knot-lines-ridge', () => {
    const rows = Array.from({ length: 13 }, (_, i) => Array.from({ length: 5 }, (_, j) => { const x = -3 + i * 0.5, y = -1.2 + j * 0.6; return [x, y, 1 - 0.06 * x * x + 0.03 * y * y + (i === 6 ? 0.15 : 0)]; }));
    const S = { kind: 'patch', control: rows }, P = (u, v) => patchPoint(S, u, v), Lu = 0.3, step = Lu / 16, u0 = 0.5 - 8.5 * step, v0 = 0.3;
    const g = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => P(u0 + Lu * i / 4, v0 + 0.4 * j / 4)));
    const own = panelCurvature({ own: true, grid: g, lattice: { region: [u0, v0, u0 + Lu, v0 + 0.4], off: 0, surface: S } }), mould = panelCurvature(cutPanel(S, (s, t) => [u0 + Lu * s, v0 + 0.4 * t]));
    const read = us => { let k = 0; for (const u of us) for (let j = 0; j <= 16; j++) k = Math.max(k, fdCurvature(P, u, v0 + 0.4 * j / 16).k_max_per_m); return k; };
    const lat = read(Array.from({ length: 17 }, (_, i) => u0 + step * i)), dense = read(Array.from({ length: 1601 }, (_, i) => u0 + Lu * i / 1600));
    return lat < 0.9 * dense && own.kmax >= 0.999 * dense && mould.kmax >= 0.999 * dense; });
  // (3) The greedy cover's cost: review s12's adversary (same corners, centre, edge lengths and principal spreads; z-offsets
  // in the subspace that keeps the centred covariance) passes the signature on every pair, and the cover fits each pair at
  // most once: exactly N (N - 1) gridFit calls, N moulds. A plain sort of 40 such panels.
  await test('greedy-fits-bounded', () => {
    let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; }, dot = (a, b) => a.reduce((s, x, k) => s + x * b[k], 0);
    const nodes = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) nodes.push([i, j]);
    const fixed = new Set(['0,0', '0,4', '4,0', '4,4', '2,2']), free = nodes.filter(([i, j]) => !fixed.has(i + ',' + j)), gs = [];
    for (const c of [free.map(() => 1), free.map(([i]) => i - 2), free.map(([, j]) => j - 2)]) { let v = [...c]; for (const q of gs) { const d = dot(v, q); v = v.map((x, k) => x - d * q[k]); } const n = Math.sqrt(dot(v, v)); gs.push(v.map(x => x / n)); }
    const shape = () => { let v = free.map(() => rnd()); for (const q of gs) { const d = dot(v, q); v = v.map((x, k) => x - d * q[k]); } const n = Math.sqrt(dot(v, v)); v = v.map(x => 0.02 * x / n);
      const z = new Map(free.map(([i, j], k) => [i + ',' + j, v[k]])); return Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => [i * 0.3, j * 0.3, z.get(i + ',' + j) ?? 0])); };
    const N = 40, ps = Array.from({ length: N }, (_, k) => ({ id: 'P' + String(k).padStart(3, '0'), kind: 'double', grid: shape() })), stats = { fits: 0 }, r = greedyMoulds(ps, 0.003, {}, stats);
    return r.length === N && stats.fits === N * (N - 1); });
  return out;
}
