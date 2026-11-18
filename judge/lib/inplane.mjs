// inplane.mjs: an in-plane frame analysis of one member line (fs-judge33, review s20 finding 1). PRELIMINARY: linear, small
// deflection, no buckling, no out-of-plane action; a cross-check of the stretch, not a design check.
// The line is laid out in its developed elevation: x is the distance along the line measured in plan (the plan length of each
// step, so a line curved in plan is unrolled and every element keeps its true length and slope), z is height. Euler-Bernoulli
// beam elements, three degrees of freedom a node (ux, uz, rotation), one section for the whole line (the weakest it runs
// through, as the beam rows take it). Load, all vertical: q per plan metre on each element's plan length, w per member metre
// on its length (self-weight), and point loads at nodes; each element's load is lumped half to each of its nodes, so elements
// are kept short (at most 1 / 200 of the line and 0.05 m) for the lumped moments to converge (a straight simply supported beam
// reads 5 q L^4 / (384 E I) to under 0.1 %, measure cases fj33-inplane-*).
// Ends: 'pin' (ux and uz held), 'roller' (uz held, ux free: no horizontal reaction, so no thrust), 'fixed' (all three held) and
// 'free'. Returns the largest vertical deflection of any node (mm, either sign), the largest bending moment at any element end
// (N mm), the vertical reactions at the two ends (N) and the node count (after the merge below).
// Units: x, z in mm; E in MPa (N / mm2); I in mm4; A in mm2; q and w in N / mm; point loads in N.
const DOF = 3, BAND = 5;   // a chain couples node i only with node i + 1: dofs 3i .. 3i + 5
// fs-judge36 (review s22 finding 1a): the path a stretch is laid out on merges uniform samples, the line's own vertices and the
// landing points, so two of them can fall micrometres apart (0.004 mm elements beside 50 mm ones on a span-10 vault rib), and the
// elimination below, which does not pivot, then loses the answer (that rib read 3.6 mm against 33.0 mm by fe3d). Before the solve
// a point within MERGE_MM of the last point kept is dropped (the last point of the line is always kept, in place of a kept point
// within MERGE_MM of it) and each point load moves to its nearest kept node. A path with no element that short is solved as given.
export const MERGE_MM = 1;
export function inPlaneSolve(P0, { E, I, A, q, w, points: points0 = [], ends }) {
  const keep = [0];
  for (let i = 1; i < P0.length; i++) if (Math.hypot(P0[i][0] - P0[keep.at(-1)][0], P0[i][1] - P0[keep.at(-1)][1]) > MERGE_MM) keep.push(i);
  if (keep.at(-1) !== P0.length - 1) { if (keep.length > 1) keep[keep.length - 1] = P0.length - 1; else keep.push(P0.length - 1); }
  const merged = keep.length !== P0.length, P = merged ? keep.map(i => P0[i]) : P0;
  const nearest = node => { let b = 0; P.forEach((p, i) => { if (Math.hypot(p[0] - P0[node][0], p[1] - P0[node][1]) < Math.hypot(P[b][0] - P0[node][0], P[b][1] - P0[node][1])) b = i; }); return b; };
  const points = merged ? points0.map(p => ({ ...p, node: nearest(p.node) })) : points0;
  const n = P.length, N = DOF * n, K = Array.from({ length: N }, () => new Float64Array(2 * BAND + 1)), F = new Float64Array(N);
  const at = (i, j) => j - i + BAND;   // banded storage: row i, column j at index j - i + BAND
  const els = [];
  for (let e = 0; e < n - 1; e++) { const [x1, z1] = P[e], [x2, z2] = P[e + 1], L = Math.hypot(x2 - x1, z2 - z1); if (!(L > 0)) throw new Error('inplane: zero element');
    const c = (x2 - x1) / L, s = (z2 - z1) / L, a = E * A / L, b = 12 * E * I / L ** 3, d = 6 * E * I / L ** 2, f = 4 * E * I / L, g = 2 * E * I / L;
    const kl = [[a, 0, 0, -a, 0, 0], [0, b, d, 0, -b, d], [0, d, f, 0, -d, g], [-a, 0, 0, a, 0, 0], [0, -b, -d, 0, b, -d], [0, d, g, 0, -d, f]];
    const T = [[c, s, 0, 0, 0, 0], [-s, c, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0], [0, 0, 0, c, s, 0], [0, 0, 0, -s, c, 0], [0, 0, 0, 0, 0, 1]];
    const kg = Array.from({ length: 6 }, () => new Float64Array(6));
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { let v = 0; for (let k = 0; k < 6; k++) { if (!T[k][i]) continue; for (let l = 0; l < 6; l++) v += T[k][i] * kl[k][l] * T[l][j]; } kg[i][j] = v; }
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) K[DOF * e + i][at(DOF * e + i, DOF * e + j)] += kg[i][j];
    const load = q * Math.abs(x2 - x1) + w * L; F[DOF * e + 1] -= load / 2; F[DOF * e + 4] -= load / 2; els.push({ kl, T }); }
  for (const p of points) F[DOF * p.node + 1] -= p.P;
  const F0 = Float64Array.from(F), K0 = K.map(r => Float64Array.from(r));
  const held = { pin: [1, 1, 0], roller: [0, 1, 0], fixed: [1, 1, 1], free: [0, 0, 0] }, fixedDofs = [];
  ends.forEach((kind, k) => { const node = k ? n - 1 : 0; held[kind].forEach((on, j) => { if (on) fixedDofs.push(DOF * node + j); }); });
  for (const r of fixedDofs) { for (let j = Math.max(0, r - BAND); j <= Math.min(N - 1, r + BAND); j++) { K[r][at(r, j)] = 0; K[j][at(j, r)] = 0; } K[r][at(r, r)] = 1; F[r] = 0; }
  // Gaussian elimination in the band (symmetric positive definite once held, so no pivoting)
  for (let i = 0; i < N; i++) { const piv = K[i][at(i, i)]; if (!(Math.abs(piv) > 0)) throw new Error('inplane: mechanism');
    for (let r = i + 1; r <= Math.min(N - 1, i + BAND); r++) { const m = K[r][at(r, i)] / piv; if (!m) continue;
      for (let c = i; c <= Math.min(N - 1, i + BAND); c++) K[r][at(r, c)] -= m * K[i][at(i, c)]; F[r] -= m * F[i]; } }
  const u = new Float64Array(N);
  for (let i = N - 1; i >= 0; i--) { let v = F[i]; for (let c = i + 1; c <= Math.min(N - 1, i + BAND); c++) v -= K[i][at(i, c)] * u[c]; u[i] = v / K[i][at(i, i)]; }
  if (!u.every(Number.isFinite)) throw new Error('inplane: no solution');
  let deflection = 0, moment = 0;
  for (let i = 0; i < n; i++) deflection = Math.max(deflection, Math.abs(u[DOF * i + 1]));
  els.forEach(({ kl, T }, e) => { const ue = Array.from({ length: 6 }, (_, i) => u[DOF * e + i]), ul = T.map(r => r.reduce((s, v, j) => s + v * ue[j], 0));
    const f = kl.map(r => r.reduce((s, v, j) => s + v * ul[j], 0)); moment = Math.max(moment, Math.abs(f[2]), Math.abs(f[5])); });
  // vertical reaction at a held end: what the held vertical dof must supply, from the unconstrained stiffness rows
  const reaction = node => { const r = DOF * node + 1; let v = -F0[r]; for (let j = Math.max(0, r - BAND); j <= Math.min(N - 1, r + BAND); j++) v += K0[r][at(r, j)] * u[j]; return v; };
  return { deflection, moment, reactions: [reaction(0), reaction(n - 1)], nodes: n };
}
// The developed elevation of a 3D polyline (m) in mm: x the cumulative plan length, z the height above the first point.
export function developed(pts) {
  const out = [[0, 0]]; let x = 0;
  for (let k = 1; k < pts.length; k++) { x += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]) * 1000; out.push([x, (pts[k][2] - pts[0][2]) * 1000]); }
  return out;
}
