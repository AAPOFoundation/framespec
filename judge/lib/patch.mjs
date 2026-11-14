// patch.mjs: the judge's own evaluator for the free-form surface kind:
//   { kind: 'patch', control: rows of [x, y, z] or [x, y, z, w] }   a clamped uniform bicubic B-spline, rational when w is given.
// u runs down the rows and v along each row, both 0..1. Rows and columns need at least 4 points; 4 x 4 is one Bezier patch.
// Basis by the Cox-de Boor recursion; derivatives by central differences, so nothing here resembles a de Boor or
// de Casteljau product implementation. Curvature comes from the two fundamental forms.
import { cross, dot, len, sub } from './geom.mjs';
const P = 3;
const knotsOf = n => [...Array(P + 1).fill(0), ...Array.from({ length: n - P - 1 }, (_, i) => (i + 1) / (n - P)), ...Array(P + 1).fill(1)];
// Knot vectors depend only on the integer count n: a bounded memo of read-only copies (cleared when it reaches 64 counts).
const knotMemo = new Map();
const knots = n => { let k = knotMemo.get(n); if (!k) { if (knotMemo.size >= 64) knotMemo.clear(); k = Object.freeze(knotsOf(n)); knotMemo.set(n, k); } return k; };
let scratchA = new Float64Array(16), scratchB = new Float64Array(16);   // reused work rows; span() is synchronous
// Cox-de Boor as before, evaluated only on the triangle of indices that can be nonzero: degree 0 is 1 on the one span
// k[s] <= x < k[s + 1] and 0 elsewhere, so degree d can be nonzero only for s - d <= i <= s; every other entry of the full
// recursion is a product with an exact 0. The kept entries use the same expressions in the same order. The span is found
// by bisection (the knots never decrease, so for x in [0, 1) the largest k[i] <= x is the one span the linear scan found).
// Returns s (-1 when x is NaN: no span, every value 0) and leaves the values for s - 3 .. s in the work row it returns.
function span(n, t) {
  const k = knots(n), x = Math.min(Math.max(t, 0), 1 - 1e-12), m0 = n + P;
  if (!(x >= 0 && x < 1)) { for (let i = 0; i < m0; i++) if (x >= k[i] && x < k[i + 1]) return run(k, x, i, m0); return { s: -1, b: null }; }
  let lo = 0, hi = m0 - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (k[mid] <= x) lo = mid; else hi = mid - 1; }
  return run(k, x, lo, m0);
}
function run(k, x, s, m0) {
  if (scratchA.length < m0 + 2) { scratchA = new Float64Array(2 * m0 + 2); scratchB = new Float64Array(2 * m0 + 2); }
  let b = scratchA, next = scratchB; b[s] = 1;
  for (let d = 1; d <= P; d++) {
    const lo = Math.max(0, s - d); b[s + 1] = 0; b[lo] = lo === s - d ? 0 : b[lo];
    for (let i = lo; i <= s; i++) next[i] = (k[i + d] > k[i] ? (x - k[i]) / (k[i + d] - k[i]) * b[i] : 0) + (k[i + d + 1] > k[i + 1] ? (k[i + d + 1] - x) / (k[i + d + 1] - k[i + 1]) * b[i + 1] : 0);
    const swap = b; b = next; next = swap; }
  return { s, b };
}
function basis(n, t) {   // all n cubic basis values at t
  const out = new Array(n).fill(0), { s, b } = span(n, t);
  if (s >= 0) for (let i = Math.max(0, s - P); i <= s; i++) out[i] = b[i];
  return out;
}
export function patchPoint(surface, u, v) {
  const c = surface.control, bu = basis(c.length, u), bv = basis(c[0].length, v); let x = 0, y = 0, z = 0, w = 0;
  for (let i = 0; i < c.length; i++) for (let j = 0; j < c[0].length; j++) { const p = c[i][j], k = bu[i] * bv[j] * (p[3] ?? 1); x += k * p[0]; y += k * p[1]; z += k * p[2]; w += k; }
  return [x / w, y / w, z / w];
}
// patchPoint for a control net already known to be rectangular with finite coordinates and finite weights (the closest-point
// search's own validation). Only the at most 4 x 4 nonzero basis products are summed, in the same order: each omitted term
// is a finite number times an exact 0, a signed zero that leaves a running sum unchanged (the sums start at +0 and an exact
// cancellation gives +0, so no partial sum is -0). The result is bitwise that of patchPoint.
export function patchPointFinite(surface, u, v) {
  const c = surface.control, n = c.length, m = c[0].length, U = span(n, u), su = U.s, bu = su >= 0 ? [U.b[su - 3], U.b[su - 2], U.b[su - 1], U.b[su]] : null;
  const V = span(m, v), sv = V.s; let x = 0, y = 0, z = 0, w = 0;
  if (su >= 0 && sv >= 0) {
    const bv = [V.b[sv - 3], V.b[sv - 2], V.b[sv - 1], V.b[sv]];
    for (let i = Math.max(0, su - P); i <= su; i++) { const row = c[i], a = bu[i - su + P];
      for (let j = Math.max(0, sv - P); j <= sv; j++) { const p = row[j], k = a * bv[j - sv + P] * (p[3] ?? 1); x += k * p[0]; y += k * p[1]; z += k * p[2]; w += k; } }
  }
  return [x / w, y / w, z / w];
}
// Gaussian curvature and the largest principal curvature of any point function S(u, v), by central differences.
export function fdCurvature(S, u, v, h = 1e-3) {
  const cu = Math.min(Math.max(u, h), 1 - h), cv = Math.min(Math.max(v, h), 1 - h), s = S(cu, cv);
  const d1 = (a, b) => a.map((x, i) => (x - b[i]) / (2 * h)), d2 = (a, m, b) => a.map((x, i) => (x - 2 * m[i] + b[i]) / (h * h));
  const su = d1(S(cu + h, cv), S(cu - h, cv)), sv = d1(S(cu, cv + h), S(cu, cv - h)), suu = d2(S(cu + h, cv), s, S(cu - h, cv)), svv = d2(S(cu, cv + h), s, S(cu, cv - h));
  const pp = S(cu + h, cv + h), pm = S(cu + h, cv - h), mp = S(cu - h, cv + h), mm = S(cu - h, cv - h), suv = pp.map((x, i) => (x - pm[i] - mp[i] + mm[i]) / (4 * h * h));
  return forms(su, sv, suu, suv, svv);
}
export function forms(su, sv, suu, suv, svv) {   // curvature from first and second derivatives
  const nrm = cross(su, sv), n = nrm.map(x => x / len(nrm)), E = dot(su, su), F = dot(su, sv), G = dot(sv, sv), L = dot(suu, n), M = dot(suv, n), N = dot(svv, n);
  const gauss = (L * N - M * M) / (E * G - F * F), mean = (E * N - 2 * F * M + G * L) / (2 * (E * G - F * F)), root = Math.sqrt(Math.max(0, mean * mean - gauss));
  return { gauss_per_m2: gauss, k_max_per_m: Math.max(Math.abs(mean + root), Math.abs(mean - root)) };
}
export const patchCurvature = (surface, u, v) => fdCurvature((a, b) => patchPoint(surface, a, b), u, v);
export function patchArea(surface, n = 48) {   // midpoint rule on |Su x Sv| from a lattice of points
  const g = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => patchPoint(surface, i / n, j / n))); let area = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) area += len(cross(sub(g[i + 1][j + 1], g[i][j]), sub(g[i][j + 1], g[i + 1][j]))) / 2;
  return area;
}
