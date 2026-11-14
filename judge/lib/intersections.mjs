// Triangulate an ordered net and test meetings away from its shared topological edges/vertices. No world axis is an
// orientation test: rotating a sound net (including through horizontal) must leave the answer unchanged.
import { add, cross, dist, dot, len, mul, pointSegDist, sub } from './geom.mjs';
import { segSeg } from './frame.mjs';
const EPS = 1e-9;
const edges = [[0, 1], [1, 2], [2, 0]];
function segmentTriangle(p, q, t) {
  const e = sub(t[1], t[0]), f = sub(t[2], t[0]), d = sub(q, p), h = cross(d, f), det = dot(e, h);
  if (Math.abs(det) <= EPS * len(e) * len(f) * len(d)) return null;
  const s = sub(p, t[0]), u = dot(s, h) / det, k = cross(s, e), v = dot(d, k) / det, a = dot(f, k) / det;
  return u >= -EPS && v >= -EPS && u + v <= 1 + EPS && a >= -EPS && a <= 1 + EPS ? add(p, mul(d, a)) : null;
}
function inside(p, t) { // strict interior, in the triangle's plane
  const e = sub(t[1], t[0]), f = sub(t[2], t[0]), s = sub(p, t[0]);
  const ee = dot(e, e), ff = dot(f, f), ef = dot(e, f), den = ee * ff - ef * ef;
  const u = (ff * dot(s, e) - ef * dot(s, f)) / den, v = (ee * dot(s, f) - ef * dot(s, e)) / den;
  return u > EPS && v > EPS && u + v < 1 - EPS;
}
function meets(A, B) {
  const common = A.ids.filter(id => B.ids.includes(id)).map(id => A.t[A.ids.indexOf(id)]);
  const shared = p => common.some(q => dist(p, q) <= EPS) || (common.length === 2 && pointSegDist(p, ...common) <= EPS);
  for (const [X, Y] of [[A, B], [B, A]]) for (const [i, j] of edges) {
    // A segment with an endpoint in Y's plane has exactly that one plane intersection unless it is coplanar.
    // If the endpoint is a shared vertex, its identity proves the contact is allowed: recomputing it by
    // division by a nearly zero determinant can move it outside the metric shared() tolerance (the form-found
    // height graphs). Coplanar segments already return null in segmentTriangle; the coplanar face tests below
    // remain necessary. Opposite edges are still tested, so a pair sharing one vertex can still cross elsewhere.
    if (Y.ids.includes(X.ids[i]) || Y.ids.includes(X.ids[j])) continue;
    const p = segmentTriangle(X.t[i], X.t[j], Y.t); if (p && !shared(p)) return true;
  }
  // Parallel/coplanar faces need a separate test: Moller-Trumbore's determinant is zero. Strict containment,
  // edge crossings and centroids also find a planar fold with reversed winding, including coincident triangles.
  const n = cross(sub(A.t[1], A.t[0]), sub(A.t[2], A.t[0]));
  if (!B.t.every(p => Math.abs(dot(sub(p, A.t[0]), n)) <= EPS * len(n))) return false;
  for (const [X, Y] of [[A, B], [B, A]]) {
    const centre = mul(add(add(X.t[0], X.t[1]), X.t[2]), 1 / 3);
    if (inside(centre, Y.t) || X.t.some(p => inside(p, Y.t))) return true;
  }
  for (const [i, j] of edges) for (const [k, l] of edges) {
    const r = segSeg(A.t[i], A.t[j], B.t[k], B.t[l]);
    if (r.d <= EPS && !shared(add(A.t[i], mul(sub(A.t[j], A.t[i]), r.s)))) return true;
  }
  return false;
}
export function netCrossings(points) {
  const tris = [], width = points[0].length;
  for (let i = 0; i < points.length - 1; i++) for (let j = 0; j < width - 1; j++) {
    for (const indices of [[[i, j], [i + 1, j], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i, j + 1]]]) {
      const t = indices.map(([u, v]) => points[u][v].slice(0, 3));
      if (len(cross(sub(t[1], t[0]), sub(t[2], t[0]))) <= EPS * EPS) continue;
      tris.push({ t, ids: indices.map(([u, v]) => u * width + v), lo: [0, 1, 2].map(k => Math.min(...t.map(p => p[k]))), hi: [0, 1, 2].map(k => Math.max(...t.map(p => p[k]))) });
    }
  }
  let crossings = 0, at = null;
  for (let a = 0; a < tris.length; a++) for (let b = a + 1; b < tris.length; b++) {
    const A = tris[a], B = tris[b];
    if ([0, 1, 2].some(k => A.lo[k] > B.hi[k] + EPS || B.lo[k] > A.hi[k] + EPS)) continue;
    if (meets(A, B)) { crossings++; at ??= A.t[0].map(x => +x.toFixed(2)); }
  }
  return { crossings, at };
}
