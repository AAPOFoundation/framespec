// fs-judge16 audit reference (review s12 finding 1). A converged least-squares flat blank: Gauss-Newton on the edge
// strains (|Pp - Pq| / L - 1) of the triangulated lattice
// (grid edges and both diagonals, as review s12 flatten.mjs), the normal equations solved by banded Cholesky (nodes ordered
// with the shorter side inner, so the band is about 2 (short + 2)). Start: projection onto the plane of the two mid lines.
// The result's largest triangle principal strain is the membrane strain of one achievable flat-to-shape map, so the least
// strain the sheet needs is at most that. Gauss-Newton converges in a few steps at these small strains.
const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), len = a => Math.hypot(...a);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function gnFlatten(X0, steps = 8) {
  const swap = X0.length < X0[0].length, X = swap ? X0[0].map((_, j) => X0.map(r => r[j])) : X0;   // inner dimension the shorter
  const nu = X.length, nv = X[0].length, id = (i, j) => i * nv + j, pts = X.flat(), N = pts.length, D = 2 * N;
  const c = pts.reduce((s, p) => s.map((x, k) => x + p[k] / N), [0, 0, 0]);
  const du = sub(X[nu - 1][(nv - 1) >> 1], X[0][(nv - 1) >> 1]), dv = sub(X[(nu - 1) >> 1][nv - 1], X[(nu - 1) >> 1][0]), n0 = cross(du, dv), n = n0.map(x => x / len(n0));
  const a = du.map(x => x / len(du)), b = cross(n, a), P = new Float64Array(D); pts.forEach((p, k) => { const q = sub(p, c); P[2 * k] = dot(q, a); P[2 * k + 1] = dot(q, b); });
  const E = []; const add = (p, q) => E.push([p, q, len(sub(pts[p], pts[q]))]);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { if (i + 1 < nu) add(id(i, j), id(i + 1, j)); if (j + 1 < nv) add(id(i, j), id(i, j + 1));
    if (i + 1 < nu && j + 1 < nv) { add(id(i, j), id(i + 1, j + 1)); add(id(i + 1, j), id(i, j + 1)); } }
  const B = 2 * (nv + 2);   // band half-width in DOFs
  for (let s = 0; s < steps; s++) {
    const A = new Float64Array(D * (B + 1)), g = new Float64Array(D), at = (r, k) => r * (B + 1) + (k - r);   // upper band, k >= r
    let sum = 0;
    for (const [p, q, L] of E) { const dx = P[2 * q] - P[2 * p], dy = P[2 * q + 1] - P[2 * p + 1], d = Math.hypot(dx, dy), res = d / L - 1, ux = dx / d / L, uy = dy / d / L; sum += res * res;
      const idx = [2 * p, 2 * p + 1, 2 * q, 2 * q + 1], J = [-ux, -uy, ux, uy];
      for (let x = 0; x < 4; x++) { g[idx[x]] += J[x] * res; for (let y = 0; y < 4; y++) if (idx[y] >= idx[x]) A[at(idx[x], idx[y])] += J[x] * J[y]; } }
    // gauge: pin node 0 (x, y) and node 1's y by a stiff diagonal; a tiny damping elsewhere
    let tr = 0; for (let r = 0; r < D; r++) tr += A[at(r, r)]; const big = tr, eps = 1e-12 * tr / D;
    for (let r = 0; r < D; r++) A[at(r, r)] += eps; A[at(0, 0)] += big; A[at(1, 1)] += big; A[at(3, 3)] += big;
    // banded Cholesky A = U^T U, then solve for the step -g
    for (let r = 0; r < D; r++) { const end = Math.min(D - 1, r + B);
      let piv = A[at(r, r)]; for (let k = Math.max(0, r - B); k < r; k++) { const u = A[at(k, r)]; piv -= u * u; } piv = Math.sqrt(piv); A[at(r, r)] = piv;
      for (let col = r + 1; col <= end; col++) { let v = A[at(r, col)]; for (let k = Math.max(0, col - B); k < r; k++) v -= A[at(k, r)] * A[at(k, col)]; A[at(r, col)] = v / piv; } }
    const y = new Float64Array(D); for (let r = 0; r < D; r++) { let v = -g[r]; for (let k = Math.max(0, r - B); k < r; k++) v -= A[at(k, r)] * y[k]; y[r] = v / A[at(r, r)]; }
    const x = new Float64Array(D); for (let r = D - 1; r >= 0; r--) { let v = y[r]; for (let k = r + 1; k <= Math.min(D - 1, r + B); k++) v -= A[at(r, k)] * x[k]; x[r] = v / A[at(r, r)]; }
    let step = 0; for (let r = 0; r < D; r++) { P[r] += x[r]; step = Math.max(step, Math.abs(x[r])); }
    if (step < 1e-13) break;
  }
  let pmax = 0, emax = 0; for (const [p, q, L] of E) emax = Math.max(emax, Math.abs(Math.hypot(P[2 * q] - P[2 * p], P[2 * q + 1] - P[2 * p + 1]) / L - 1));
  const tri = (p, q, r) => { const e1 = sub(pts[q], pts[p]), e2 = sub(pts[r], pts[p]), x = e1.map(v => v / len(e1)), nz = cross(e1, e2), yv = cross(nz.map(v => v / len(nz)), x);
    const R = [[dot(e1, x), dot(e2, x)], [dot(e1, yv), dot(e2, yv)]], C = [[P[2 * q] - P[2 * p], P[2 * r] - P[2 * p]], [P[2 * q + 1] - P[2 * p + 1], P[2 * r + 1] - P[2 * p + 1]]];
    const det = R[0][0] * R[1][1] - R[0][1] * R[1][0], Ri = [[R[1][1] / det, -R[0][1] / det], [-R[1][0] / det, R[0][0] / det]];
    const F = [[C[0][0] * Ri[0][0] + C[0][1] * Ri[1][0], C[0][0] * Ri[0][1] + C[0][1] * Ri[1][1]], [C[1][0] * Ri[0][0] + C[1][1] * Ri[1][0], C[1][0] * Ri[0][1] + C[1][1] * Ri[1][1]]];
    const a11 = F[0][0] ** 2 + F[1][0] ** 2, a22 = F[0][1] ** 2 + F[1][1] ** 2, a12 = F[0][0] * F[0][1] + F[1][0] * F[1][1], m = (a11 + a22) / 2, dd = Math.sqrt(((a11 - a22) / 2) ** 2 + a12 * a12);
    pmax = Math.max(pmax, Math.abs(Math.sqrt(m + dd) - 1), Math.abs(Math.sqrt(Math.max(0, m - dd)) - 1)); };
  for (let i = 0; i + 1 < nu; i++) for (let j = 0; j + 1 < nv; j++) { tri(id(i, j), id(i + 1, j), id(i, j + 1)); tri(id(i + 1, j + 1), id(i, j + 1), id(i + 1, j)); }
  return { principal: pmax, max: emax, nu, nv };
}
