// patch.mjs: the judge's own evaluator for the free-form surface kind:
//   { kind: 'patch', control: rows of [x, y, z] or [x, y, z, w] }   a clamped uniform bicubic B-spline, rational when w is given.
// u runs down the rows and v along each row, both 0..1. Rows and columns need at least 4 points; 4 x 4 is one Bezier patch.
// Basis by the Cox-de Boor recursion; derivatives by central differences, so nothing here resembles a de Boor or
// de Casteljau product implementation. Curvature comes from the two fundamental forms.
import { cross, dot, len, sub } from './geom.mjs';
const P = 3;
const knots = n => [...Array(P + 1).fill(0), ...Array.from({ length: n - P - 1 }, (_, i) => (i + 1) / (n - P)), ...Array(P + 1).fill(1)];
function basis(n, t) {   // all n cubic basis values at t
  const k = knots(n), x = Math.min(Math.max(t, 0), 1 - 1e-12);
  let b = Array.from({ length: n + P }, (_, i) => (x >= k[i] && x < k[i + 1] ? 1 : 0));
  for (let d = 1; d <= P; d++) b = Array.from({ length: n + P - d }, (_, i) =>
    (k[i + d] > k[i] ? (x - k[i]) / (k[i + d] - k[i]) * b[i] : 0) + (k[i + d + 1] > k[i + 1] ? (k[i + d + 1] - x) / (k[i + d + 1] - k[i + 1]) * b[i + 1] : 0));
  return b;
}
export function patchPoint(surface, u, v) {
  const c = surface.control, bu = basis(c.length, u), bv = basis(c[0].length, v); let x = 0, y = 0, z = 0, w = 0;
  for (let i = 0; i < c.length; i++) for (let j = 0; j < c[0].length; j++) { const p = c[i][j], k = bu[i] * bv[j] * (p[3] ?? 1); x += k * p[0]; y += k * p[1]; z += k * p[2]; w += k; }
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
