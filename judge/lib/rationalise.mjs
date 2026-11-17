// rationalise.mjs: the judge's own measurements for cladding rationalisation (judge/RATIONALISE-CONTRACT.md).
// A panel on a mould is the mould's reference shape, cut to the panel's outline and placed by the panel's pose; every
// quantity here is measured on that fabricated shape, never on figures the design states about it. Nothing here imports
// product code. Rigid fits use Horn's quaternion method (a 4 x 4 symmetric eigenproblem by cyclic Jacobi rotations),
// curvature a least-squares quadric in the local tangent frame, and the closest points the judge's own patch search.
import { add, cross, dot, len, mul, sub } from './geom.mjs';
import { fdCurvature, patchPoint, patchPointFinite } from './patch.mjs';
import { closestPatch } from './patch-search.mjs';
import { faceClosest, facePoint } from './bilinear.mjs';
import { surfaceDist, profileSegments, panelGeom } from './geom.mjs';
import { deviationOf } from './surface.mjs';
import { cageEdges } from './cage.mjs';

export const PROCESSES = ['flat', 'cold-bent', 'moulded', 'robotic'];
const unit = a => { const l = len(a); return l > 0 ? mul(a, 1 / l) : [0, 0, 0]; };
// The contract applies when the design records a moulds list or any panel records a process; otherwise every row is n/a.
export const rationalised = d => Array.isArray(d?.panels?.moulds) || (d?.panels?.items ?? []).some(p => p && typeof p === 'object' && 'process' in p);
const onMould = p => (p.mould !== undefined && p.mould !== null) || p.process === 'moulded';
// The profile's rationalisation limits: the profile's own `rationalise` block (data/profiles/<id>.json, which the product reads
// too), else thresholds.json rationalise.profiles.<id> (the same figures; fs-judge11 audits that they agree), else the default.
export function limitsOf(ctx) {
  const r = ctx.thresholds.rationalise, own = ctx.profile?.rationalise ?? r.profiles[ctx.profile?.id] ?? r.profiles[r.default_profile];
  const v = node => (node && typeof node === 'object' && 'value' in node ? node.value : node);
  const map = node => Object.fromEntries(Object.entries(node ?? {}).map(([k, x]) => [k, v(x)]));
  return { processes: own.processes, min_family: v(own.min_family), mould_fit_m: v(own.mould_fit_m), margin_share: v(own.mould_margin_share), kink_deg: v(own.kink_deg), divergence_m: v(own.divergence_m),
    wall_angle_deg: v(own.wall_angle_deg), strain: map(own.strain), envelope: Object.fromEntries(Object.entries(own.envelope ?? {}).map(([k, e]) => [k, map(e)])), greedy: r.greedy,
    grid_share: r.grid_share_of_tolerance, bound_share: r.bound_share_of_tolerance };
}

// --- small linear algebra -------------------------------------------------------------------------------------------
// Cyclic Jacobi on a symmetric matrix: eigenvalues and unit eigenvectors (columns of V), sorted by eigenvalue, descending.
export function eigenSym(A) {
  const n = A.length, a = A.map(r => [...r]), V = a.map((_, i) => a.map((_, j) => +(i === j)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
    if (off < 1e-30) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(a[p][q]) < 1e-300) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const kp = a[k][p], kq = a[k][q]; a[k][p] = c * kp - s * kq; a[k][q] = s * kp + c * kq; }
      for (let k = 0; k < n; k++) { const pk = a[p][k], qk = a[q][k]; a[p][k] = c * pk - s * qk; a[q][k] = s * pk + c * qk; }
      for (let k = 0; k < n; k++) { const vp = V[k][p], vq = V[k][q]; V[k][p] = c * vp - s * vq; V[k][q] = s * vp + c * vq; }
    }
  }
  return a.map((r, i) => ({ value: r[i], vector: V.map(row => row[i]) })).sort((x, y) => y.value - x.value);
}
function solve(M, b) {   // Gaussian elimination with partial pivoting; null when singular
  const n = b.length, A = M.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (!(Math.abs(A[p][c]) > 1e-18)) return null; [A[c], A[p]] = [A[p], A[c]];
    for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = A[r][n]; for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]; x[r] = s / A[r][r]; }
  return x;
}
const centroid = pts => mul(pts.reduce(add, [0, 0, 0]), 1 / pts.length);
// The best-fit plane of a point set: centroid, unit normal (least spread) and the two in-plane axes (most spread first).
export function planeOf(pts) {
  const c = centroid(pts), S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of pts) { const q = sub(p, c); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i][j] += q[i] * q[j]; }
  const e = eigenSym(S); return { c, e1: unit(e[0].vector), e2: unit(e[1].vector), n: unit(e[2].vector) };
}

// --- poses and rigid fits ------------------------------------------------------------------------------------------------
// A pose is a 3 x 4 matrix [R | t]: world = R x + t. It is rigid when R is orthonormal with determinant +1 (to 1e-6).
export function poseOf(m) {
  if (!Array.isArray(m) || m.length !== 3 || !m.every(r => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite))) return null;
  const R = m.map(r => r.slice(0, 3)), t = m.map(r => r[3]);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let s = 0; for (let k = 0; k < 3; k++) s += R[k][i] * R[k][j]; if (Math.abs(s - (i === j)) > 1e-6) return null; }
  if (!(dot(R[0], cross(R[1], R[2])) > 0)) return null;
  return { R, t };
}
export const place = (pose, x) => add(pose.R.map(r => dot(r, x)), pose.t);
export const unplace = (pose, y) => { const q = sub(y, pose.t); return [0, 1, 2].map(j => pose.R[0][j] * q[0] + pose.R[1][j] * q[1] + pose.R[2][j] * q[2]); };
const turn = (pose, v) => pose.R.map(r => dot(r, v));
// Horn (1987): the rotation taking the centred points a onto the centred points b is the unit quaternion of the largest
// eigenvalue of a 4 x 4 symmetric matrix built from their cross-covariance; it is proper by construction.
export function rigidFit(a, b) {
  const ca = centroid(a), cb = centroid(b), S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let k = 0; k < a.length; k++) { const p = sub(a[k], ca), q = sub(b[k], cb); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i][j] += p[i] * q[j]; }
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const N = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, -xx + yy - zz, yz + zy], [xy - yx, zx + xz, yz + zy, -xx - yy + zz]];
  const [w, x, y, z] = eigenSym(N)[0].vector;
  const R = [[w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z]];
  const t = sub(cb, R.map(r => dot(r, ca))), pose = { R, t };
  let worst = 0; for (let k = 0; k < a.length; k++) worst = Math.max(worst, len(sub(place(pose, a[k]), b[k])));
  return { pose, max: worst };
}
// The eight ways one n x n grid can lie on another (the symmetries of the square), as index maps.
const ORIENT = [(i, j, n) => [i, j], (i, j, n) => [j, n - 1 - i], (i, j, n) => [n - 1 - i, n - 1 - j], (i, j, n) => [n - 1 - j, i],
  (i, j, n) => [j, i], (i, j, n) => [i, n - 1 - j], (i, j, n) => [n - 1 - j, n - 1 - i], (i, j, n) => [n - 1 - i, j]];
const square = g => Array.isArray(g) && g.length >= 3 && g.every(r => Array.isArray(r) && r.length === g.length && r.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)));
// Grid a placed on grid b by corresponding grid points, the best of the eight orientations: the worst point-to-point residual.
// It bounds the true shape distance from above, so a cover built on it never claims a fit that is not there.
export function gridFit(a, b) {
  if (!square(a) || !square(b) || a.length !== b.length) return { max: Infinity, pose: null, orient: -1 };
  const n = a.length, flatA = a.flat(); let best = { max: Infinity, pose: null, orient: -1 };
  ORIENT.forEach((f, o) => { const target = []; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const [p, q] = f(i, j, n); target.push(b[p][q]); }
    const r = rigidFit(flatA, target); if (r.max < best.max) best = { ...r, orient: o }; });
  return best;
}

// --- greedy weighted set cover -------------------------------------------------------------------------------------------
// Candidates: one per panel, the panel's own shape. Candidate i covers panel j when gridFit(i, j) is within `tol`. At each
// step the candidate with the least cost per newly covered panel, (mould_cost + n x panel_cost) / n, is chosen, ties going to
// the candidate whose panel id comes first in JavaScript string order; it takes every uncovered panel it covers. With one
// mould cost for every candidate this is "most newly covered panels, then lowest id". Returns the picks in order.
// Moulds a design may use beside the judge's greedy count G: G + max(1, floor(share x G)), or no limit (null) when the profile
// sets no share. The margin is at least one mould (fs-judge11) so that another correct implementation of the same cover is
// not refused on round-off. Derivation: two correct implementations of gridFit differ by round-off (about 1e-15 m here), so
// they can disagree only on a pair whose residual lies within round-off of mould_fit_m; such a pair changes one step's
// choice, and with it the count by one mould in every case worked here. Computing G at 0.99 x mould_fit_m instead was
// rejected: it would oblige the product to reproduce a second tolerance, and greedy cover is not monotone in its cover
// graph, so a tighter G is not an upper bound on the product's count either. One mould absorbs one such disagreement; it is
// not a bound for disagreements at several steps, which need several pairs within round-off of the limit.
export const allowedMoulds = (G, share) => (Number.isFinite(share) ? G + Math.max(1, Math.floor(share * G)) : null);
export const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
// A rigid motion keeps distances, so two points each moved within tol change their distance by at most 2 tol. Every orientation
// maps corner diagonals to diagonals and border chords to border chords, so if the sorted lists differ by more than 2 tol
// anywhere, no placement is within tol and gridFit need not be asked. (Sorted matching is the best matching of two lists.)
// fs-judge14 (review s10 finding 7): the signature also carries an interior chord, the distance from the grid's centre (its
// middle node, or the mean of its four middle nodes on an even grid) to the corners' centroid. Every orientation maps the
// centre to the centre and the corners to the corners, the centroid of four points each moved within tol moves within tol, so
// this distance too changes by at most 2 tol. (The distance to the corners' best-fit plane was not taken: the plane can tilt by
// more than tol / size when the corners move, so it has no 2 tol bound.)
// fs-judge15 (review s11 finding 7): panels with the same corners and centre but different shapes (an antisymmetric bulge,
// zero on the centre row) all passed the signature, so every pair was fitted. The signature now also carries the grid's three
// principal spreads, rho_k = sigma_k / sqrt(N), sigma_k the singular values (descending) of the N x 3 matrix X of its N = n^2
// points less their centroid (the square roots of the eigenvalues of X^T X / N). If grid b is grid a rigidly placed within tol
// at every point, b_k = R a_k + t + delta_k with |delta_k| <= tol, then b's centred matrix is X R^T + (Delta less its column
// means); X R^T has X's singular values, and by Weyl's inequality each singular value moves by at most the spectral norm of the
// perturbation, which is at most its Frobenius norm, at most that of Delta, at most sqrt(N) tol. So each rho_k moves by at most
// tol, within the 2 tol every other entry is held to. Every orientation of the square only re-indexes the points, which
// leaves the spreads unchanged. The bulge of amplitude a moves the least spread by about 0.4 a on a 5 x 5 grid, so panels more
// than a few bulge steps apart no longer pass.
const centreOf = g => { const n = g.length - 1, a = Math.floor(n / 2), b = Math.ceil(n / 2); return mul(add(add(g[a][a], g[a][b]), add(g[b][a], g[b][b])), 0.25); };
export function spreadsOf(g) {
  const pts = g.flat(), c = centroid(pts), S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of pts) { const q = sub(p, c); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i][j] += q[i] * q[j] / pts.length; }
  return eigenSym(S).map(e => Math.sqrt(Math.max(0, e.value)));
}
export const chordSignature = g => { const n = g.length - 1, c = [g[0][0], g[n][0], g[n][n], g[0][n]], d = (a, b) => len(sub(a, b));
  return [[d(c[0], c[2]), d(c[1], c[3])].sort((a, b) => a - b), [d(c[0], c[1]), d(c[1], c[2]), d(c[2], c[3]), d(c[3], c[0])].sort((a, b) => a - b), d(centreOf(g), mul(c.reduce(add, [0, 0, 0]), 0.25)), spreadsOf(g)].flat(); };
export const mayFit = (a, b, tol) => a.every((x, k) => Math.abs(x - b[k]) <= 2 * tol);
// The same cover, found faster (fs-judge11; the cover is identical, proved on every fixture by .agent-work/greedy-equal.mjs
// and pinned by the judge11 audit against the eager form kept in fixtures/judge11-audit.mjs).
//   Buckets. Panels are bucketed by their two sorted corner diagonals in cells of 2 tol. mayFit needs both diagonals within
//   2 tol, so a pair that may fit lies in buckets at most one cell apart on each axis; two are searched (round-off in the
//   division), and mayFit itself still decides, so the neighbour lists are exactly the pairs mayFit admits.
//   Lazy fits. A candidate's newly covered count n is at most ub, the open panels among itself and its neighbours, kept by
//   decrementing as panels are covered. With mould_cost >= 0 the cost c(n) = mould_cost / n + panel_cost does not increase
//   with n, so c(n) >= c(ub): a candidate whose c(ub) is not strictly below the best so far (scanned in id order) cannot win,
//   exactly as in the eager scan, where only a strictly lower cost replaces the best. Only the others are fitted, against
//   the panels still open (those covered later are a subset), and each result is kept. A negative mould_cost scans eagerly.
// The cost is bounded (fs-judge16, review s12 finding 5): exact[i] is computed at most once per candidate and fits only its
// neighbours, so at most N (N - 1) gridFit calls (8 Horn fits of n^2 points each) are made, whatever the panels; review s12's
// equal-spreads adversary, where every pair passes the signature, reaches exactly that (144,020 calls at the 380-panel cap,
// 4.9 s at load average 7). No sound signature entry separates those panels: they differ by about 2.3 mould_fit_m at the
// best placement, inside the 2 tol slack every rigid invariant needs (the sorted distances from the centroid, review s12's
// proposal, move by z^2 / 2 rho, micrometres, and passed all 19,900 pairs of 200 such panels). `stats.fits`, when given,
// counts the gridFit calls.
export function greedyMoulds(panels, tol, { mould_cost = 1, panel_cost = 0.1 } = {}, stats = null) {
  const list = panels.filter(p => square(p.grid)).sort(byId), N = list.length, sig = list.map(p => chordSignature(p.grid)), w = 2 * tol;
  const cost = n => (mould_cost + n * panel_cost) / n, cellOf = s => [Math.floor(s[0] / w), Math.floor(s[1] / w)], buckets = new Map();
  list.forEach((_, i) => { const [a, b] = cellOf(sig[i]), k = a + ',' + b; if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(i); });
  const nbr = list.map((_, i) => { const [a, b] = cellOf(sig[i]), out = [];
    for (let x = a - 2; x <= a + 2; x++) for (let y = b - 2; y <= b + 2; y++) for (const j of buckets.get(x + ',' + y) ?? []) if (j !== i && mayFit(sig[i], sig[j], tol)) out.push(j);
    return out.sort((x, y) => x - y); });
  const open = new Uint8Array(N).fill(1), ub = nbr.map(l => l.length + 1), exact = new Array(N), lazy = mould_cost >= 0, picks = [];
  let left = N;
  while (left) {
    let best = null;
    for (let i = 0; i < N; i++) {
      if (!ub[i] || (lazy && best && !(cost(ub[i]) < best.cost))) continue;
      exact[i] ??= [i, ...nbr[i].filter(j => open[j] && (stats && stats.fits++, gridFit(list[i].grid, list[j].grid).max <= tol))].sort((x, y) => x - y);
      const fresh = exact[i].filter(j => open[j]), n = fresh.length; if (!n) continue;
      const c = cost(n); if (!best || c < best.cost) best = { cost: c, i, fresh };
    }
    for (const j of best.fresh) { open[j] = 0; left--; ub[j]--; for (const k of nbr[j]) ub[k]--; }
    picks.push({ id: list[best.i].id, panels: best.fresh.map(j => list[j].id) });
  }
  return picks;
}

// --- curvature, planes and sizes of a sampled panel ----------------------------------------------------------------------
// Unit normal of a grid at (i, j) from second-order differences (central inside, one-sided on the border).
export function gridNormal(g, i, j) {
  const n = g.length, d = (a, k, along) => { const P = s => (along ? g[s][j] : g[i][s]);
    return k === 0 ? mul(add(sub(mul(P(1), 4), mul(P(0), 3)), mul(P(2), -1)), 0.5) : k === n - 1 ? mul(add(sub(mul(P(k), 3), mul(P(k - 1), 4)), P(k - 2)), 0.5) : mul(sub(P(k + 1), P(k - 1)), 0.5); };
  return unit(cross(d(g, i, true), d(g, j, false)));
}
// Gaussian curvature at the interior grid points: in the tangent frame at each point fit z = a x^2 + b x y + c y^2 + d x + e y to
// its eight neighbours by least squares; then K = (4ac - b^2) / (1 + d^2 + e^2)^2. Returns the largest |K|.
export function gridGauss(g) {
  let worst = 0;
  for (let i = 1; i < g.length - 1; i++) for (let j = 1; j < g.length - 1; j++) {
    const c = g[i][j], n = unit(cross(sub(g[i + 1][j], g[i - 1][j]), sub(g[i][j + 1], g[i][j - 1]))), du = sub(g[i + 1][j], g[i - 1][j]);
    const e1 = unit(sub(du, mul(n, dot(du, n)))), e2 = cross(n, e1), M = Array.from({ length: 5 }, () => new Array(5).fill(0)), b = new Array(5).fill(0);
    for (const [di, dj] of [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]]) {
      const q = sub(g[i + di][j + dj], c), x = dot(q, e1), y = dot(q, e2), z = dot(q, n), row = [x * x, x * y, y * y, x, y];
      for (let r = 0; r < 5; r++) { b[r] += row[r] * z; for (let k = 0; k < 5; k++) M[r][k] += row[r] * row[k]; } }
    const s = solve(M, b); if (!s) return Infinity;
    worst = Math.max(worst, Math.abs((4 * s[0] * s[2] - s[1] * s[1]) / (1 + s[3] * s[3] + s[4] * s[4]) ** 2));
  }
  return worst;
}
// Both principal curvatures from the same quadric fit (fs-judge14, review s10 finding 2): with gradient (d, e), E = 1 + d^2,
// F = d e, G = 1 + e^2, W = sqrt(1 + d^2 + e^2), L = 2a / W, M = b / W, N = 2c / W; K = (LN - M^2) / (EG - F^2) (= gridGauss's)
// and H = (EN - 2FM + GL) / (2 (EG - F^2)), so the principal curvatures are H +- sqrt(H^2 - K). Returns the largest |K| and the
// largest |kappa| = |H| + sqrt(max(0, H^2 - K)) over the interior grid points.
export function gridCurvature(g) {
  let K = 0, kmax = 0;
  for (let i = 1; i < g.length - 1; i++) for (let j = 1; j < g.length - 1; j++) {
    const c = g[i][j], n = unit(cross(sub(g[i + 1][j], g[i - 1][j]), sub(g[i][j + 1], g[i][j - 1]))), du = sub(g[i + 1][j], g[i - 1][j]);
    const e1 = unit(sub(du, mul(n, dot(du, n)))), e2 = cross(n, e1), M = Array.from({ length: 5 }, () => new Array(5).fill(0)), b = new Array(5).fill(0);
    for (const [di, dj] of [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]]) {
      const q = sub(g[i + di][j + dj], c), x = dot(q, e1), y = dot(q, e2), z = dot(q, n), row = [x * x, x * y, y * y, x, y];
      for (let r = 0; r < 5; r++) { b[r] += row[r] * z; for (let k = 0; k < 5; k++) M[r][k] += row[r] * row[k]; } }
    const s = solve(M, b); if (!s) return { K: Infinity, kmax: Infinity };
    const [qa, qb, qc, qd, qe] = s, E = 1 + qd * qd, F = qd * qe, G = 1 + qe * qe, W = Math.sqrt(1 + qd * qd + qe * qe), Lf = 2 * qa / W, Mf = qb / W, Nf = 2 * qc / W, det = E * G - F * F;
    const k = (Lf * Nf - Mf * Mf) / det, H = (E * Nf - 2 * F * Mf + G * Lf) / (2 * det);
    K = Math.max(K, Math.abs((4 * qa * qc - qb * qb) / (1 + qd * qd + qe * qe) ** 2)); kmax = Math.max(kmax, Math.abs(H) + Math.sqrt(Math.max(0, H * H - k)));
  }
  return { K, kmax };
}
// The fs-judge9 disc figure |K| r^2 / 6 at the interior nodes, r half the longer corner diagonal (Bertrand-Diguet-Puiseux: a
// geodesic circle of radius r has circumference 2 pi r (1 - K r^2 / 6 + ...)). Kept for the fixture builder, which picks its
// most strained panel by it; the rows read panelStrain (fs-judge16: the panel's width, its centre radius and its middle lines).
export const halfDiagonal = g => { const n = g.length - 1; return Math.max(len(sub(g[n][n], g[0][0])), len(sub(g[n][0], g[0][n]))) / 2; };
export function strainOf(g) { const r = halfDiagonal(g); return gridGauss(g) * r * r / 6; }
// The same quadric fit at every node of the grid, border included (fs-judge15, review s11 finding 1): node (i, j) is fitted
// to the other eight nodes of the 3 x 3 window centred at (clamp(i, 1, n - 2), clamp(j, 1, n - 2)), so a border or corner
// node takes a one-sided window inside the grid; at an interior node the window is gridCurvature's. The fit is exact to
// second order for any surface sampled at the nodes (the quadric's five terms are the surface's Taylor terms through the
// node), one-sided windows only lose an order of accuracy in the cubic terms. Returns the largest |K| and |kappa|.
export function gridCurvatureAll(g) {
  const n = g.length, cl = k => Math.min(n - 2, Math.max(1, k)); let K = 0, kmax = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const a = cl(i), b = cl(j), c = g[i][j], nn = unit(cross(sub(g[a + 1][b], g[a - 1][b]), sub(g[a][b + 1], g[a][b - 1]))), du = sub(g[a + 1][b], g[a - 1][b]);
    const e1 = unit(sub(du, mul(nn, dot(du, nn)))), e2 = cross(nn, e1), M = Array.from({ length: 5 }, () => new Array(5).fill(0)), rhs = new Array(5).fill(0);
    for (let x = a - 1; x <= a + 1; x++) for (let y = b - 1; y <= b + 1; y++) { if (x === i && y === j) continue;
      const q = sub(g[x][y], c), px = dot(q, e1), py = dot(q, e2), pz = dot(q, nn), row = [px * px, px * py, py * py, px, py];
      for (let r = 0; r < 5; r++) { rhs[r] += row[r] * pz; for (let k = 0; k < 5; k++) M[r][k] += row[r] * row[k]; } }
    const s = solve(M, rhs); if (!s) return { K: Infinity, kmax: Infinity };
    const [qa, qb, qc, qd, qe] = s, E = 1 + qd * qd, F = qd * qe, G = 1 + qe * qe, W = Math.sqrt(1 + qd * qd + qe * qe), Lf = 2 * qa / W, Mf = qb / W, Nf = 2 * qc / W, det = E * G - F * F;
    const k = (Lf * Nf - Mf * Mf) / det, H = (E * Nf - 2 * F * Mf + G * Lf) / (2 * det);
    K = Math.max(K, Math.abs(k)); kmax = Math.max(kmax, Math.abs(H) + Math.sqrt(Math.max(0, H * H - k)));
  }
  return { K, kmax };
}
// Curvature over the whole fabricated panel, border included (fs-judge15, review s11 finding 1; until then gridCurvature at
// the interior nodes only, which read the tight cylinder's border-row panels at R 0.815 m where they bend to 0.687 m). The
// panel's surface is sampled on an L x L lattice, L = 4 (n - 1) + 1 (17 on a 5 x 5 grid: every node, every edge midpoint and
// the points between), and at each lattice point K and the largest |kappa| are read from the first and second fundamental
// forms by central differences (lib/patch.mjs fdCurvature, step 1e-3 in parameter):
//   on a mould      the mould at parameters bilinear between the four pulled-back parameters of the cut's cell (a rigid pose
//                   keeps curvature, so the mould frame is read);
//   an own grid on the design surface (every node within onLimit of its lattice point of S, as normalMode)  S over the
//                   panel's region, uniformly in parameter;
//   any other own grid  gridCurvatureAll, the quadric fit at every node with one-sided windows on the border.
// Returns { K, kmax, over } (over names the reading).
const finite = new WeakMap();
const pointFn = S => { let ok = finite.get(S); if (ok === undefined) { ok = patchOk(S) && S.control.every(r => r.every(p => (p[3] ?? 1) > 0 && Number.isFinite(p[3] ?? 1))); finite.set(S, ok); }
  return ok ? (a, b) => patchPointFinite(S, a, b) : (a, b) => patchPoint(S, a, b); };
// fs-judge16 (review s12 finding 4): a clamped bicubic B-spline is C2 and its second derivatives are linear within a knot span,
// so a curvature ridge from a raised control row peaks on a knot line; review s12 placed that line midway between two lattice
// lines and the 17 x 17 lattice under-read kappa_max by up to 13 %. On a spline reading the lattice now also takes every
// interior knot line of the shape that crosses the panel: on the design surface the lattice's u values are the L uniform
// values plus the u knots strictly inside (u0, u1), likewise v, and every (u, v) of the two lists is read; on a mould every
// lattice line (fixed a, or fixed b) is cut, cell by cell, where its parameter (linear along the line inside a cell, the cut
// being bilinear) crosses a u or v knot, and that point is read too. Interior knots of an n-row clamped uniform spline are
// k / (n - 3), k = 1 .. n - 4 (lib/patch.mjs knotsOf).
export const interiorKnots = n => Array.from({ length: Math.max(0, n - 4) }, (_, k) => (k + 1) / (n - 3));
const knotsInside = (n, lo, hi) => interiorKnots(n).filter(k => k > lo && k < hi);
const cutUv = (c, x, y) => { const n = c.length, i = Math.min(n - 2, Math.floor(x)), j = Math.min(n - 2, Math.floor(y)), s = x - i, t = y - j;
  return [0, 1].map(k => (1 - s) * (1 - t) * c[i][j].uv[k] + s * (1 - t) * c[i + 1][j].uv[k] + s * t * c[i + 1][j + 1].uv[k] + (1 - s) * t * c[i][j + 1].uv[k]); };
export function panelCurvature(f, onLimit = 0.0005) {
  const g = f.grid, n = g.length, L = 4 * (n - 1) + 1; let K = 0, kmax = 0;
  const read = (S, u, v) => { const c = fdCurvature(S, u, v); if (!Number.isFinite(c.gauss_per_m2) || !Number.isFinite(c.k_max_per_m)) { K = Infinity; kmax = Infinity; return; } K = Math.max(K, Math.abs(c.gauss_per_m2)); kmax = Math.max(kmax, c.k_max_per_m); };
  if (!f.own) { const P = pointFn(f.shape), c = f.cut, kn = [interiorKnots(f.shape.control.length), interiorKnots(f.shape.control[0].length)];
    for (let a = 0; a < L; a++) for (let b = 0; b < L; b++) read(P, ...cutUv(c, a / 4, b / 4));
    // knot crossings along every lattice line: along x at y = b / 4 (dir 0), along y at x = a / 4 (dir 1), cell by cell
    for (let dir = 0; dir < 2; dir++) for (let l = 0; l < L; l++) for (let i = 0; i < n - 1; i++) {
      const at = s => (dir === 0 ? cutUv(c, i + s, l / 4) : cutUv(c, l / 4, i + s)), A = at(0), B = at(1);
      for (let k = 0; k < 2; k++) { const lo = Math.min(A[k], B[k]), hi = Math.max(A[k], B[k]);
        for (const kv of kn[k]) if (kv > lo && kv < hi) { const s = (kv - A[k]) / (B[k] - A[k]); read(P, A[0] + s * (B[0] - A[0]), A[1] + s * (B[1] - A[1])); } } }
    return { K, kmax, over: 'mould' }; }
  const lat = f.lattice;
  if (lat && lat.off <= onLimit) { const P = pointFn(lat.surface), r = lat.region, S = lat.surface;
    const us = [...Array.from({ length: L }, (_, a) => r[0] + (r[2] - r[0]) * a / (L - 1)), ...knotsInside(S.control.length, r[0], r[2])];
    const vs = [...Array.from({ length: L }, (_, b) => r[1] + (r[3] - r[1]) * b / (L - 1)), ...knotsInside(S.control[0].length, r[1], r[3])];
    for (const u of us) for (const v of vs) read(P, u, v);
    return { K, kmax, over: 'surface' }; }
  return { ...gridCurvatureAll(g), over: 'grid' };
}
// The panel's surface on the uniform L x L lattice, L = 4 (n - 1) + 1, read as panelCurvature reads it (fs-judge16): on a mould
// the mould at the cut's bilinear parameters (mould frame: a rigid pose keeps every length), an own grid on the design surface
// S over its region, any other own grid its bilinear cells at grid coordinates (a / 4, b / 4).
export function panelLattice(f, onLimit = 0.0005) {
  const g = f.grid, n = g.length, L = 4 * (n - 1) + 1, idx = Array.from({ length: L }, (_, a) => a);
  if (!f.own) { const P = pointFn(f.shape); return idx.map(a => idx.map(b => P(...cutUv(f.cut, a / 4, b / 4)))); }
  const lat = f.lattice;
  if (lat && lat.off <= onLimit) { const P = pointFn(lat.surface), r = lat.region; return idx.map(a => idx.map(b => P(r[0] + (r[2] - r[0]) * a / (L - 1), r[1] + (r[3] - r[1]) * b / (L - 1)))); }
  return idx.map(a => idx.map(b => { const x = a / 4, y = b / 4, i = Math.min(n - 2, Math.floor(x)), j = Math.min(n - 2, Math.floor(y)), s = x - i, t = y - j;
    return [0, 1, 2].map(k => (1 - s) * (1 - t) * g[i][j][k] + s * (1 - t) * g[i + 1][j][k] + s * t * g[i + 1][j + 1][k] + (1 - s) * t * g[i][j + 1][k]); }));
}
// The lengths of the membrane rule (fs-judge16, review s12 finding 1), on the lattice X (L x L, c = (L - 1) / 2):
//   r       the largest distance from the centre point X[c][c] to any lattice point;
//   y1, y2  the half widths about the two middle lattice lines: y1 the longest polyline from the line a = c to either border
//           along the lattice lines of fixed b (the larger of sum_{a<c} |X[a+1][b] - X[a][b]| and sum_{a>=c}, the largest
//           over b), y2 the same with a and b exchanged;
//   g1, g2  the largest geodesic curvature of those middle lines (X[c][b] over b, X[a][c] over a): at each lattice point b
//           with 4 <= b <= L - 5, p0, p1, p2 = X[c][b - 4], X[c][b], X[c][b + 4] (one grid spacing apart), the curvature
//           vector k = 2 ((p2 - p1) / l2 - (p1 - p0) / l1) / (l1 + l2), l1 = |p1 - p0|, l2 = |p2 - p1|, the tangent
//           T = (p2 - p0) / |p2 - p0| and the normal N = unit((X[c+1][b] - X[c-1][b]) x (X[c][b+1] - X[c][b-1])), so
//           kappa_g = |k . (N x T)|; 0 on a grid smaller than 3 x 3 spacings. g2 likewise along X[a][c].
export function membraneLengths(X) {
  const L = X.length, c = (L - 1) / 2, d = (p, q) => len(sub(p, q)); let r = 0;
  for (let a = 0; a < L; a++) for (let b = 0; b < L; b++) r = Math.max(r, d(X[a][b], X[c][c]));
  const at = (dir, m, k) => (dir === 0 ? X[m][k] : X[k][m]);   // dir 0: the middle line is X[c][.], transverse lines X[.][b]
  const half = dir => { let y = 0;
    for (let l = 0; l < L; l++) { let s1 = 0, s2 = 0; for (let k = 0; k < L - 1; k++) { const e = d(at(dir, k + 1, l), at(dir, k, l)); if (k < c) s1 += e; else s2 += e; } y = Math.max(y, s1, s2); }
    return y; };
  const bend = dir => { let g = 0;
    for (let b = 4; b <= L - 5; b++) { const p0 = at(dir, c, b - 4), p1 = at(dir, c, b), p2 = at(dir, c, b + 4), l1 = d(p1, p0), l2 = d(p2, p1);
      const k = mul(sub(mul(sub(p2, p1), 1 / l2), mul(sub(p1, p0), 1 / l1)), 2 / (l1 + l2)), T = unit(sub(p2, p0));
      const N = unit(cross(sub(at(dir, c + 1, b), at(dir, c - 1, b)), sub(at(dir, c, b + 1), at(dir, c, b - 1))));
      g = Math.max(g, Math.abs(dot(k, cross(N, T)))); }
    return g; };
  return { r, y1: half(0), y2: half(1), g1: bend(0), g2: bend(1) };
}
// The strip factor of the Fermi map about a middle line of geodesic curvature at most g, to the distance y:
// |K| y^2 (1 / 2 + g y / 6) / (1 - g y), Infinity when g y >= 1 (the flat image of the transverse lines would cross).
export const stripArea = (y, g) => (g * y < 1 ? y * y * (0.5 + g * y / 6) / (1 - g * y) : Infinity);
// The strains a panel's forming must hold (fs-judge15, review s11 finding 2). A sheet of thickness s whose mid-surface is
// stretched by the membrane strain e_m and bent to curvature kappa strains at height z from the mid-surface by
// e(z) = e_m + z kappa (Kirchhoff: plane sections stay plane and normal), so its outer face, z = +-s / 2, carries
// e_m + s kappa / 2 where the two are of one sign. The judge does not know the membrane strain's direction or sign at the
// point where kappa is largest, so the bound for every face and direction is the triangle inequality on the strain tensor,
// |e| <= |e_m| + s |kappa|max / 2, and the outer fibre is their sum. Exact for a developable panel (K = 0: bending alone, the
// cylinder's s / 2R). Until fs-judge15 the larger of the two was held, which under-reads by up to a factor of 2.
// The membrane strain (fs-judge16, review s12 finding 1) is |K|max min(r^2 / 6, y1^2 (1/2 + g1 y1 / 6) / (1 - g1 y1),
// y2^2 (1/2 + g2 y2 / 6) / (1 - g2 y2)), the lengths from membraneLengths. Each term is the leading-order strain in |K| of one
// explicit flat-to-shape map with one principal strain 0, so the sheet needs at most the smallest:
//   the geodesic polar map about X[c][c]: the circle of geodesic radius rho has J(rho) with J'' = -K J, J(0) = 0, J'(0) = 1
//     (Jacobi), mapped to the flat circle of radius rho, circumferential strain J / rho - 1, |.| <= |K|max rho^2 / 6
//     (Bertrand-Diguet-Puiseux), rho at most r (the chord for the geodesic distance);
//   the Fermi map about a middle lattice line of geodesic curvature kappa_g, |kappa_g| <= g: a point at geodesic distance t
//     has J(t) with J'' = -K J, J(0) = 1, J'(0) = -kappa_g along the line, mapped to the flat curve of the same geodesic
//     curvature, J_flat = 1 - kappa_g t; with delta = J - J_flat, delta'' = -K J and |J| <= 1 + g |t| give
//     |delta| <= |K|max (t^2 / 2 + g |t|^3 / 6), and the strain delta / J_flat is at most |K|max t^2 (1/2 + g t / 6) / (1 - g t),
//     increasing in t, with t at most the arc along a transverse lattice line, at most y.
// Until fs-judge16 the disc alone was read with r half the longer corner diagonal, so a 0.25 x 2.4 m strip read as a 1.2 m
// disc: 16 to 424 times the strain of a least-squares flat blank of the product's own strips. A strip curved within the
// surface needs the kappa_g factor: on a horseshoe strip around a dome's crown (kappa_g y = 0.4) the plain y^2 / 2 read 0.70
// of the blank. The rule is a bound to leading order in |K| y^2; the neglected relative terms are O(|K| y^2) (K's variation
// along t: cosh(sqrt|K| t) - 1 against |K| t^2 / 2), the chord-for-geodesic and polyline-for-arc substitutions
// (O(kappa^2 r^2)), the discrete kappa_g, and the surface outside the panel that a polar geodesic crosses on a panel that is
// not star-shaped about its centre, or the middle line's extension past its ends for a corner that lies beyond them.
// fixtures/judge16-audit.mjs checks it against a converged least-squares flat blank on squares, strips (aligned, skewed and
// curved within the surface), triangle-like cells, saddles and domes and on the review's panels, where it never reads below.
export function panelStrain(f, thickness_m, onLimit) {
  const c = panelCurvature(f, onLimit), m = membraneLengths(panelLattice(f, onLimit)), disc = m.r * m.r / 6, s1 = stripArea(m.y1, m.g1), s2 = stripArea(m.y2, m.g2), area = Math.min(disc, s1, s2);
  const membrane = c.K === 0 ? 0 : Number.isFinite(area) ? c.K * area : Infinity, bending = thickness_m > 0 ? thickness_m * c.kmax / 2 : 0;
  return { membrane, bending, outer: membrane + bending, kmax: c.kmax, K: c.K, over: c.over, r: m.r, y: s1 <= s2 ? m.y1 : m.y2, g: s1 <= s2 ? m.g1 : m.g2, by: area === disc ? 'disc' : 'strip' };
}
// Off-plane departure and the largest angle between a local normal and the best-fit plane's normal (degrees).
export function flatness(g) {
  const pts = g.flat(), pl = planeOf(pts); let off = 0, wall = 0;
  for (const p of pts) off = Math.max(off, Math.abs(dot(sub(p, pl.c), pl.n)));
  for (let i = 0; i < g.length; i++) for (let j = 0; j < g.length; j++) wall = Math.max(wall, Math.acos(Math.min(1, Math.abs(dot(gridNormal(g, i, j), pl.n)))) * 180 / Math.PI);
  return { off, wall };
}
// The least envelope ratio over in-plane box orientations every 5 degrees: [length + 2a, width + 2a, depth] against the
// machine's [length_m, width_m, depth_m] (both pairs longest first); also the box that gave it.
export function envelopeRatio(g, env) {
  const pts = g.flat(), pl = planeOf(pts); let best = { ratio: Infinity };
  const depth = Math.max(...pts.map(p => dot(sub(p, pl.c), pl.n))) - Math.min(...pts.map(p => dot(sub(p, pl.c), pl.n)));
  for (let deg = 0; deg < 90; deg += 5) {
    const t = deg * Math.PI / 180, a = add(mul(pl.e1, Math.cos(t)), mul(pl.e2, Math.sin(t))), b = cross(pl.n, a);
    const span = axis => { const s = pts.map(p => dot(sub(p, pl.c), axis)); return Math.max(...s) - Math.min(...s); };
    const [L, W] = [span(a), span(b)].sort((x, y) => y - x), allow = 2 * (env.allowance_m ?? 0), [EL, EW] = [env.length_m, env.width_m].sort((x, y) => y - x);
    const ratio = Math.max((L + allow) / EL, (W + allow) / EW, depth / env.depth_m);
    if (ratio < best.ratio) best = { ratio, length_m: L + allow, width_m: W + allow, depth_m: depth };
  }
  return best;
}

// --- panels without a grid (fs-judge11) ---------------------------------------------------------------------------------
// A flat, cylinder or cone piece that is not on a mould carries corners and no grid. Its forming is judged from its own
// geometry (lib/geom.mjs panelGeom, the judge's reading of the corners): flat pieces by the corners' distance from their
// best-fit plane, a cylinder by its recorded radius_m and a cone by its tightest ring radius computed from its corners. A
// cylinder or cone is developable (K = 0), so it needs no membrane strain; bending a sheet of thickness s to radius R strains
// its faces by s / 2R (the bending strain of a plate), which is what a cold bend must hold within the elastic strain limit of
// the profile (strain.cold-bent, sigma_y / E). The depth across the best-fit plane is the larger of the corners' and the
// sagitta R - sqrt(R^2 - (c/2)^2) of the longest chord c at the tightest radius (an upper bound for the curved side).
export function plainPiece(p) {
  let g; try { g = panelGeom(p); } catch (e) { return { error: String(e.message) }; }
  const c = p.corners, pl = planeOf(c), off = Math.max(...c.map(x => Math.abs(dot(sub(x, pl.c), pl.n))));
  const R = g.minRadius, chord = Math.max(len(sub(c[0], c[1])), len(sub(c[3], c[2]))), sag = Number.isFinite(R) ? R - Math.sqrt(Math.max(0, R * R - chord * chord / 4)) : 0;
  return { kind: p.kind, radius: R, off: Math.max(off, p.kind === 'flat' ? 0 : sag), points: c, sagitta: sag };
}
export const bendStrain = (thickness_m, R) => (Number.isFinite(R) && R > 0 ? thickness_m / (2 * R) : 0);

// --- the fabricated panel ----------------------------------------------------------------------------------------------
const patchOk = s => s?.kind === 'patch' && Array.isArray(s.control) && s.control.length >= 4 && s.control.every(r => Array.isArray(r) && r.length === s.control[0].length && r.length >= 4 && r.every(p => Array.isArray(p) && p.length >= 3 && p.every(Number.isFinite)));
function patchNormal(shape, u, v, h = 1e-4) {
  const cu = Math.min(Math.max(u, h), 1 - h), cv = Math.min(Math.max(v, h), 1 - h), P = (a, b) => patchPoint(shape, a, b);
  return unit(cross(sub(P(cu + h, cv), P(cu - h, cv)), sub(P(cu, cv + h), P(cu, cv - h))));
}
// The moulds a design records, by id: { shape, tol } or a reason it cannot be used.
export function mouldTable(d) {
  const out = new Map();
  for (const m of Array.isArray(d.panels?.moulds) ? d.panels.moulds : []) {
    if (typeof m?.id !== 'string' || out.has(m.id)) continue;
    out.set(m.id, !patchOk(m.shape) ? { bad: 'shape is not a bicubic patch' } : !(m.tolerance_m > 0) ? { bad: 'no placement tolerance_m' } : { shape: m.shape, tol: m.tolerance_m });
  }
  return out;
}
// A panel with its own grid and no mould is that grid (fs-judge13; until then the nearest node, which quantised a T-junction's
// stretch points to the node spacing). The fabricated surface is the grid's bilinear cells, as panel-surface-deviation
// (lib/surface.mjs deviationOf, which samples each cell bilinearly) reads a grid: cell (i, j) is the bilinear face on
// g[i][j], g[i+1][j], g[i+1][j+1], g[i][j+1], with u along i. project(x) is the closest point of all the cells (lib/bilinear.mjs
// faceClosest, exact to round-off; the first cell in row order of the least distance wins), and its normal is the four corner nodes' normals (gridNormal)
// blended with the same bilinear weights and made unit: continuous across cells, and at a node exactly that node's normal.
// A stretch point that is a node of the grid therefore projects to the node with the node's normal, as before, so every
// border shared whole (whose stretch points are shared nodes) keeps its gap and kink. Returns { p, n, d, cell: [i, j, u, v] }.
// fs-judge14: the seam rows no longer read this n; they take the normal by normalMode and sampleOn (the design surface's at the
// projected parameter for a grid on the surface, else the cell's own).
export function ownGridProjector(g) {
  const n = g.length, cells = [], N = g.map((row, i) => row.map((_, j) => gridNormal(g, i, j)));
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) {
    const ij = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], c = ij.map(([a, b]) => g[a][b]);
    cells.push({ i, j, c, nn: ij.map(([a, b]) => N[a][b]) });
  }
  return x => {
    let best = null;
    for (const cell of cells) { const r = faceClosest(cell.c, x); if (!best || r.d < best.d) best = { cell, ...r }; }
    const { cell, u, v } = best, w = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v], at = w.indexOf(1);
    const nrm = at >= 0 ? cell.nn[at] : unit(cell.nn.reduce((s, q, k) => add(s, mul(q, w[k])), [0, 0, 0]));
    return { p: facePoint(cell.c, u, v), n: nrm, d: best.d, cell: [cell.i, cell.j, u, v] };
  };
}
// What was made for a panel: for a panel on a mould, project(x) carries an outline point x to the mould by the inverse pose,
// takes the closest mould point (u, v) and places it back: { p, n, uv }; for any other panel with a grid, the grid itself is
// the panel, and project(x) is ownGridProjector's closest point of that grid's bilinear cells. { error } when it cannot be built.
// A panel that is not on a mould and has no grid (a flat, cylinder or cone piece with corners) is its own panel too: { own,
// nogrid }. surface-deviation, kink-angle and divergence leave it to panel-surface-deviation; panel-formable judges a
// cold-bent cylinder or cone by the bending strain of its radius and a flat one by its corners (fs-judge11).
export function fabricated(d, p, moulds = mouldTable(d)) {
  // fs-judge22: on a cage a piece recorded by its four corners alone is the 2 x 2 grid of them, as panel-surface-deviation reads it there
  // (lib/surface.mjs deviationOf: corners in uv order u0 v0, u1 v0, u1 v1, u0 v1), so its seams with its neighbours are measured too.
  if (!square(p.grid) && d.surface?.kind === 'cage' && !onMould(p) && Array.isArray(p.corners) && p.corners.length === 4) { const c = p.corners, g = [[c[0], c[3]], [c[1], c[2]]];
    if (c.every(q => Array.isArray(q) && q.length === 3 && q.every(Number.isFinite))) { const cell = [c[0], c[1], c[2], c[3]], F = faceParts(cell);
      return { own: true, grid: g, lattice: null, project: x => { const r = faceClosest(cell, x); return { p: facePoint(cell, r.u, r.v), n: unit(faceCross(F, r.u, r.v)), d: r.d, cell: [0, 0, r.u, r.v] }; } }; } }
  if (!square(p.grid)) return onMould(p) ? { error: 'panel has no square grid' } : { own: true, nogrid: true };
  if (!onMould(p)) {
    return { own: true, grid: p.grid, project: ownGridProjector(p.grid), lattice: latticeOf(d, p) };
  }
  if (p.mould === undefined || p.mould === null) return { error: 'moulded panel names no mould' };
  const m = moulds.get(p.mould); if (!m) return { error: 'mould is not in panels.moulds' }; if (m.bad) return { error: 'mould ' + m.bad };
  if (m.shape.control.some(r => r.some(q => q.length > 3 && q[3] !== 1))) return { error: 'mould is rational; the contract takes [x, y, z] control points' };
  const pose = poseOf(p.pose); if (!pose) return { error: 'pose is not a rigid 3 x 4 transform' };
  const at = (r) => ({ p: place(pose, patchPoint(m.shape, r.u, r.v)), n: turn(pose, patchNormal(m.shape, r.u, r.v)), uv: [r.u, r.v], d: r.d });
  const project = x => at(closestPatch(m.shape, unplace(pose, x)));
  // The closest point by the local search alone from mould parameters `hint` (fs-judge14: a stretch point refined between two
  // samples, started from the middle of their parameters).
  const projectNear = (x, hint) => at(closestPatch(m.shape, unplace(pose, x), hint, Infinity));
  const cut = p.grid.map(row => row.map(project));
  // The fabricated panel sampled on the cut: mould points at the pulled-back outline and grid (mould frame, rigid-invariant).
  const local = cut.map(row => row.map(c => patchPoint(m.shape, ...c.uv)));
  return { own: false, mould: p.mould, tol: m.tol, pose, shape: m.shape, project, projectNear, cut, grid: local };
}
// Fabricated points between the cut samples: the mould at parameters halfway between neighbouring pulled-back points (9 x 9 on 5 x 5).
export function finerSamples(f) {
  const c = f.cut, n = c.length, out = [];
  for (let i = 0; i <= 2 * (n - 1); i++) for (let j = 0; j <= 2 * (n - 1); j++) {
    const a = c[Math.floor(i / 2)][Math.floor(j / 2)].uv, b = c[Math.ceil(i / 2)][Math.ceil(j / 2)].uv, e = c[Math.floor(i / 2)][Math.ceil(j / 2)].uv, h = c[Math.ceil(i / 2)][Math.floor(j / 2)].uv;
    const uv = [0, 1].map(k => (a[k] + b[k] + e[k] + h[k]) / 4); out.push(place(f.pose, patchPoint(f.shape, ...uv)));
  }
  return out;
}
// Distance from a point to the design surface: the judge's patch search on a patch, the profile distance otherwise.
export function surfaceDistance(surface, x, segments) {
  if (surface?.kind === 'patch') return closestPatch(surface, x).d;
  return surfaceDist(surface, x, segments ?? profileSegments(surface)).dist;
}

// --- measured on the design surface (fs-judge11) -------------------------------------------------------------------------
// A panel's region of the design surface: its recorded `uv` rectangle [u0, v0, u1, v1] on a patch surface, else the
// rectangle of its grid's four corners pulled back onto the surface (closest points); null on a surface that is not a patch.
const rect = r => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite) && r[0] < r[2] && r[1] < r[3] && r[0] >= 0 && r[1] >= 0 && r[2] <= 1 && r[3] <= 1;
export function panelRegion(d, p) {
  if (d.surface?.kind !== 'patch') return null;
  if (rect(p.uv)) return p.uv;
  if (!square(p.grid)) return null;
  const n = p.grid.length - 1, q = [p.grid[0][0], p.grid[n][0], p.grid[n][n], p.grid[0][n]].map(x => closestPatch(d.surface, x));
  const r = [Math.min(...q.map(c => c.u)), Math.min(...q.map(c => c.v)), Math.max(...q.map(c => c.u)), Math.max(...q.map(c => c.v))];
  return rect(r) ? r : null;
}
// The design surface over a region, sampled n x n uniformly in parameter (rows follow u): what the greedy cover compares.
export const designGrid = (surface, r, n = 5) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => patchPoint(surface, r[0] + (r[2] - r[0]) * i / (n - 1), r[1] + (r[3] - r[1]) * j / (n - 1))));
// How far a panel's recorded grid stands from the design surface: the largest closest-point distance of its points, and on a
// patch with a recorded uv the distance of each grid corner from the surface point at the matching uv corner (the grid is
// then the outline of that region, not of another). The judge requires it within grid_share x t (mould-reuse).
export function gridOffSurface(d, p, segments) {
  if (!square(p.grid)) return null;
  let off = 0; for (const row of p.grid) for (const x of row) off = Math.max(off, surfaceDistance(d.surface, x, segments));
  if (d.surface?.kind === 'patch' && rect(p.uv)) { const n = p.grid.length - 1, [u0, v0, u1, v1] = p.uv;
    for (const [i, j, u, v] of [[0, 0, u0, v0], [n, 0, u1, v0], [n, n, u1, v1], [0, n, u0, v1]]) off = Math.max(off, len(sub(p.grid[i][j], patchPoint(d.surface, u, v)))); }
  return off;
}
// Bounds on the second derivatives of a non-rational clamped cubic B-spline patch over a parameter box, from the convex-hull
// property of its derivative patches: S_uu is a spline of degree (1, 3) whose control points are the second differences
// 6 (P[i+2] - 2 P[i+1] + P[i]) scaled by its knot spans (in general R_i = 2 (Q[i+1] - Q[i]) / (t[i+4] - t[i+2]) with
// Q_i = 3 (P[i+1] - P[i]) / (t[i+4] - t[i+1])), so |S_uu| on the box is at most the largest |R_ij| whose basis support meets
// the box; S_vv likewise, and S_uv from the mixed differences 9 dP / (spans). A rational patch takes derivBounds (fs-judge14).
const knotVector = n => [0, 0, 0, 0, ...Array.from({ length: n - 4 }, (_, i) => (i + 1) / (n - 3)), 1, 1, 1, 1];
export function secondBounds(shape, box = [0, 0, 1, 1]) {
  const c = shape.control; if (c.some(r => r.some(q => q.length > 3 && q[3] !== 1))) { const r = derivBounds(shape, box); return r && { uu: r.uu, vv: r.vv, uv: r.uv }; }
  const n = c.length, m = c[0].length, K = knotVector(n), L = knotVector(m), meets = (a, b, lo, hi) => a <= hi && b >= lo;
  const P = (i, j) => c[i][j].slice(0, 3);
  const first = (k, i) => 3 / (k[i + 4] - k[i + 1]);
  let uu = 0, vv = 0, uv = 0;
  for (let i = 0; i + 2 < n; i++) for (let j = 0; j < m; j++) { if (!meets(K[i + 2], K[i + 4], box[0], box[2]) || !meets(L[j], L[j + 4], box[1], box[3])) continue;
    const q0 = mul(sub(P(i + 1, j), P(i, j)), first(K, i)), q1 = mul(sub(P(i + 2, j), P(i + 1, j)), first(K, i + 1)); uu = Math.max(uu, len(mul(sub(q1, q0), 2 / (K[i + 4] - K[i + 2])))); }
  for (let i = 0; i < n; i++) for (let j = 0; j + 2 < m; j++) { if (!meets(K[i], K[i + 4], box[0], box[2]) || !meets(L[j + 2], L[j + 4], box[1], box[3])) continue;
    const q0 = mul(sub(P(i, j + 1), P(i, j)), first(L, j)), q1 = mul(sub(P(i, j + 2), P(i, j + 1)), first(L, j + 1)); vv = Math.max(vv, len(mul(sub(q1, q0), 2 / (L[j + 4] - L[j + 2])))); }
  for (let i = 0; i + 1 < n; i++) for (let j = 0; j + 1 < m; j++) { if (!meets(K[i + 1], K[i + 4], box[0], box[2]) || !meets(L[j + 1], L[j + 4], box[1], box[3])) continue;
    uv = Math.max(uv, len(mul(add(sub(P(i + 1, j + 1), P(i + 1, j)), sub(P(i, j), P(i, j + 1))), first(K, i) * first(L, j)))); }
  return { uu, vv, uv };
}
// The same convex-hull bounds for control points of any dimension (fs-judge14): the largest norm of the value's, the first
// derivatives' and the second derivatives' control points whose basis support meets the box. Value controls P_ij have support
// [K[i], K[i+4]] x [L[j], L[j+4]]; S_u's controls 3 (P[i+1] - P[i]) / (K[i+4] - K[i+1]) have u-support [K[i+1], K[i+4]];
// S_uu's as in secondBounds, [K[i+2], K[i+4]]; S_uv's [K[i+1], K[i+4]] x [L[j+1], L[j+4]].
const norm = a => Math.hypot(...a), dif = (a, b, s) => a.map((x, k) => (x - b[k]) * s);
export function hullBounds(c, box) {
  const n = c.length, m = c[0].length, K = knotVector(n), L = knotVector(m), meets = (a, b, lo, hi) => a <= hi && b >= lo, first = (k, i) => 3 / (k[i + 4] - k[i + 1]);
  const inU = (i, d) => meets(K[i + d], K[i + 4], box[0], box[2]), inV = (j, d) => meets(L[j + d], L[j + 4], box[1], box[3]);
  let v0 = 0, u = 0, v = 0, uu = 0, vv = 0, uv = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    if (inU(i, 0) && inV(j, 0)) v0 = Math.max(v0, norm(c[i][j]));
    if (i + 1 < n && inU(i, 1) && inV(j, 0)) u = Math.max(u, norm(dif(c[i + 1][j], c[i][j], first(K, i))));
    if (j + 1 < m && inU(i, 0) && inV(j, 1)) v = Math.max(v, norm(dif(c[i][j + 1], c[i][j], first(L, j))));
    if (i + 2 < n && inU(i, 2) && inV(j, 0)) { const q0 = dif(c[i + 1][j], c[i][j], first(K, i)), q1 = dif(c[i + 2][j], c[i + 1][j], first(K, i + 1)); uu = Math.max(uu, norm(dif(q1, q0, 2 / (K[i + 4] - K[i + 2])))); }
    if (j + 2 < m && inU(i, 0) && inV(j, 2)) { const q0 = dif(c[i][j + 1], c[i][j], first(L, j)), q1 = dif(c[i][j + 2], c[i][j + 1], first(L, j + 1)); vv = Math.max(vv, norm(dif(q1, q0, 2 / (L[j + 4] - L[j + 2])))); }
    if (i + 1 < n && j + 1 < m && inU(i, 1) && inV(j, 1)) uv = Math.max(uv, norm(c[i + 1][j + 1].map((x, k) => (x - c[i + 1][j][k] - c[i][j + 1][k] + c[i][j][k]) * first(K, i) * first(L, j)))); }
  return { v0, u, v, uu, vv, uv };
}
// First and second derivative bounds of a patch over a parameter box, rational or not (fs-judge14, review s10 finding 6). The
// box is cut at the knots into pieces
// each inside one knot span; on a piece [a, b] x [c, e] the surface is one rational Bezier patch whose homogeneous control
// points are the blossoms of that span's polynomial at (a, a, a), (a, a, b), (a, b, b), (b, b, b) in u (and c, e in v), found
// by de Boor's algorithm with one parameter per level. In the piece's own parameters (s, r) = ((u - a) / (b - a), (v - c) /
// (e - c)), S = A / w with A = sum w_ij P_ij B_ij and w = sum w_ij B_ij, every weight positive. Shift by c0 (the middle of the
// piece's control points' box), so S - c0 = N / w with N's controls w_ij (P_ij - c0). Then |S - c0| <= s0 = max |P_ij - c0|
// (a convex combination), w >= wmin, the least weight, and from N = (S - c0) w differentiated once and twice (the quotient rule)
//   |S_s| <= (|N_s| + s0 |w_s|) / wmin,   |S_ss| <= (|N_ss| + 2 |S_s| |w_s| + s0 |w_ss|) / wmin,
//   |S_sr| <= (|N_sr| + |S_s| |w_r| + |S_r| |w_s| + s0 |w_sr|) / wmin,
// each |N_..| and |w_..| the hull bound of its own Bezier control points; d/du = d/ds / (b - a). The largest over the pieces is
// returned (a non-rational patch is the case of every weight 1, where the w terms vanish and wmin = 1). The pieces' hulls are
// those of the surface over the box itself, not over the four knot spans each control point's support covers, so they close
// on the true derivatives as the box shrinks. null when a weight is not positive.
function blossomAt(P, K, s, ts) {   // de Boor with parameter ts[r - 1] at level r: the blossom of span s's polynomial
  const d = [0, 1, 2, 3].map(i => [...P[s - 3 + i]]);
  for (let r = 1; r <= 3; r++) for (let i = 3; i >= r; i--) { const I = s - 3 + i, a = (ts[r - 1] - K[I]) / (K[I + 4 - r] - K[I]); d[i] = d[i].map((x, k) => (1 - a) * d[i - 1][k] + a * x); }
  return d[3];
}
const spanOf = (K, n, x) => { let s = 3; while (s < n - 1 && K[s + 1] <= x) s++; return s; };
const cutsOf = (K, lo, hi) => [lo, ...[...new Set(K)].filter(k => k > lo && k < hi), hi];
function rationalPiece(H, K, L, [a, c, b, e]) {
  const n = H.length, m = H[0].length, su = spanOf(K, n, (a + b) / 2), sv = spanOf(L, m, (c + e) / 2), T = (x, y) => [[x, x, x], [x, x, y], [x, y, y], [y, y, y]];
  const rows = [0, 1, 2, 3].map(i => T(c, e).map(ts => blossomAt(H[su - 3 + i], L, sv, ts)));
  const col = l => { const P = []; rows.forEach((r, i) => { P[su - 3 + i] = r[l]; }); return P; };
  return T(a, b).map(ts => [0, 1, 2, 3].map(l => blossomAt(col(l), K, su, ts)));
}
export function derivBounds(shape, box = [0, 0, 1, 1]) {
  const c = shape.control;
  if (c.some(r => r.some(q => !((q[3] ?? 1) > 0)))) return null;
  // A piece narrower than 1e-3 is widened to 1e-3 inside its knot span (a bound over a larger box still holds): on a piece of
  // width h the controls' differences are of order h^2 |S''|, and below about 1e-3 the blossoms' round-off would swamp them.
  const grow = (lo, hi, k0, k1) => { const w = Math.min(1e-3, k1 - k0); if (hi - lo >= w) return [lo, hi]; const c0 = Math.min(Math.max((lo + hi) / 2, k0 + w / 2), k1 - w / 2); return [c0 - w / 2, c0 + w / 2]; };
  const spanEnds = (Kn, len, x0, x1) => { const s = spanOf(Kn, len, (x0 + x1) / 2); return [Kn[s], Kn[s + 1]]; };
  const n = c.length, m = c[0].length, K = knotVector(n), L = knotVector(m), H = c.map(r => r.map(q => { const w = q[3] ?? 1; return [q[0] * w, q[1] * w, q[2] * w, w]; }));
  const out = { u: 0, v: 0, uu: 0, vv: 0, uv: 0 }, us = cutsOf(K, box[0], box[2]), vs = cutsOf(L, box[1], box[3]);
  for (let x = 0; x + 1 < us.length; x++) for (let y = 0; y + 1 < vs.length; y++) {
    const [a, b] = grow(us[x], us[x + 1], ...spanEnds(K, n, us[x], us[x + 1])), [cc, e] = grow(vs[y], vs[y + 1], ...spanEnds(L, m, vs[y], vs[y + 1])), net = rationalPiece(H, K, L, [a, cc, b, e]), pts = net.flat().map(h => [h[0] / h[3], h[1] / h[3], h[2] / h[3]]);
    const mid = [0, 1, 2].map(k => (Math.min(...pts.map(q => q[k])) + Math.max(...pts.map(q => q[k]))) / 2), s0 = Math.max(...pts.map(q => norm(sub(q, mid)))), wmin = Math.min(...net.flat().map(h => h[3]));
    if (!(wmin > 0)) return null;
    const N = hullBounds(net.map(r => r.map(h => [h[0] - mid[0] * h[3], h[1] - mid[1] * h[3], h[2] - mid[2] * h[3]])), [0, 0, 1, 1]), W = hullBounds(net.map(r => r.map(h => [h[3]])), [0, 0, 1, 1]);
    const su = (N.u + s0 * W.u) / wmin, sv = (N.v + s0 * W.v) / wmin, du = Math.max(b - a, 1e-300), dv = Math.max(e - cc, 1e-300);
    out.u = Math.max(out.u, su / du); out.v = Math.max(out.v, sv / dv);
    out.uu = Math.max(out.uu, (N.uu + 2 * su * W.u + s0 * W.uu) / wmin / (du * du)); out.vv = Math.max(out.vv, (N.vv + 2 * sv * W.v + s0 * W.vv) / wmin / (dv * dv));
    out.uv = Math.max(out.uv, (N.uv + su * W.v + sv * W.u + s0 * W.uv) / wmin / (du * dv)); }
  return out;
}
// The fabricated panel's largest distance from the design surface, bounded between samples (fs-judge11; the review's 45 mm
// bump between the old 9 x 9 samples). The cut's parameter box on the mould, [a0, a1] x [b0, b1], is sampled on a c x c lattice
// of cells; each lattice point x_k = pose(M(a, b)) has its closest design point S(q_k) at distance f_k. For a point p of a cell
// with bilinear weights l_k, write B_M(p) = sum l_k x_k and q(p) = sum l_k q_k. Then, since every point of S is no nearer than
// the closest (and for any q_k, closest or not, with f_k = |x_k - S(q_k)|),
// dist(pose(M(p)), S) <= |M(p) - B_M(p)| + |B_M(p) - sum l_k S(q_k)| + |sum l_k S(q_k) - S(q(p))|
//   <= E_M + max f_k + E_S,
// where E_M = (da^2 |M_aa| + db^2 |M_bb|) / 8 is the bilinear interpolation error of the mould over a cell of sides da, db
// (one-dimensional linear interpolation errs by at most h^2 max|F''| / 8, and bilinear is two such steps, the second a convex
// combination), and E_S = (G_ss + G_tt) / 8 with G_ss <= du^2 |S_uu| + 2 |du dv| |S_uv| + dv^2 |S_vv| for the largest parameter
// steps (du, dv) of q along the cell's s edges (q is bilinear, so G = S o q has no first-order term in its second derivative),
// G_tt likewise. The derivative bounds are secondBounds (convex hull), the mould's over the cut box and the surface's over the
// box of the q_k. The lattice starts at max(8, 2 per knot span of the box) cells a side and doubles to at most 128 until each
// term is within bound_share x t / 2. The bound is returned with the largest sampled distance; it is exact arithmetic up to
// round-off and the closest-point search's own 1e-7 m. On a rational patch S2 is derivBounds' quotient-rule bound (fs-judge14).
// On a surface other than a patch E_S is not available and `bounded` is false: the samples and E_M are reported, and the row
// scores the sampled figure plus E_M.
export function deviationBound(f, surface, segments, t, share = 0.1) {
  const uvs = f.cut.flat().map(c => c.uv), a0 = Math.min(...uvs.map(q => q[0])), a1 = Math.max(...uvs.map(q => q[0])), b0 = Math.min(...uvs.map(q => q[1])), b1 = Math.max(...uvs.map(q => q[1]));
  const box = [a0, b0, Math.max(a1, a0 + 1e-9), Math.max(b1, b0 + 1e-9)], M2 = secondBounds(f.shape, box), eps = share * t / 2, patch = surface?.kind === 'patch';
  const spans = k => (k === 0 ? f.shape.control.length : f.shape.control[0].length) - 3;
  let cells = Math.min(128, Math.max(8, Math.ceil(2 * spans(0) * (box[2] - box[0])), Math.ceil(2 * spans(1) * (box[3] - box[1])))), out;
  for (;;) {
    const lat = [], c = cells;
    for (let i = 0; i <= c; i++) { const row = []; for (let j = 0; j <= c; j++) {
      const x = place(f.pose, patchPoint(f.shape, box[0] + (box[2] - box[0]) * i / c, box[1] + (box[3] - box[1]) * j / c));
      // The derivation holds for any surface parameters q_k (|x_k - S(q_k)| bounds the distance from above), so after one global
      // closest-point search each sample takes the local search (Newton, epsilon Infinity) from its neighbour's parameters.
      if (patch) { const prev = j ? row[j - 1] : i ? lat[i - 1][0] : null, r = prev ? closestPatch(surface, x, prev.q, Infinity) : closestPatch(surface, x); row.push({ d: r.d, q: [r.u, r.v] }); }
      else row.push({ d: surfaceDistance(surface, x, segments) }); }
      lat.push(row); }
    const da = (box[2] - box[0]) / c, db = (box[3] - box[1]) / c, EM = (da * da * M2.uu + db * db * M2.vv) / 8;
    let sampled = 0; for (const row of lat) for (const x of row) sampled = Math.max(sampled, x.d);
    let S2 = null; if (patch) { const qs = lat.flat().map(x => x.q); S2 = secondBounds(surface, [Math.min(...qs.map(q => q[0])), Math.min(...qs.map(q => q[1])), Math.max(...qs.map(q => q[0])), Math.max(...qs.map(q => q[1]))]); }
    let bound = 0, ES = 0;
    for (let i = 0; i < c; i++) for (let j = 0; j < c; j++) {
      const k = [lat[i][j], lat[i + 1][j], lat[i + 1][j + 1], lat[i][j + 1]], worst = Math.max(...k.map(x => x.d));
      let es = 0; if (S2) { const step = (p, q) => [Math.abs(q.q[0] - p.q[0]), Math.abs(q.q[1] - p.q[1])], G = (e1, e2) => { const du = Math.max(e1[0], e2[0]), dv = Math.max(e1[1], e2[1]); return du * du * S2.uu + 2 * du * dv * S2.uv + dv * dv * S2.vv; };
        es = (G(step(k[0], k[1]), step(k[3], k[2])) + G(step(k[0], k[3]), step(k[1], k[2]))) / 8; ES = Math.max(ES, es); }
      bound = Math.max(bound, worst + EM + es); }
    out = { sampled, bound, bounded: !!S2, cells: c, mould_term: EM, surface_term: ES };
    if ((EM <= eps && ES <= eps) || cells >= 128) return out;
    cells = Math.min(128, cells * 2);
  }
}

// --- neighbours ----------------------------------------------------------------------------------------------------------
const border = g => { const n = g.length - 1; return [g[0], g.map(r => r[n]), [...g[n]].reverse(), g.map(r => r[0]).reverse()]; };
// Pairs of panels that share a whole border (both end points within `tol`), with the shared outline's points from the first.
export function sharedEdges(panels, tol = 1e-3) {
  const edges = []; panels.forEach((p, k) => { if (square(p.grid)) border(p.grid).forEach(line => edges.push({ k, line })); });
  const out = [];
  for (let a = 0; a < edges.length; a++) for (let b = a + 1; b < edges.length; b++) {
    const A = edges[a], B = edges[b]; if (A.k === B.k) continue;
    const s = A.line[0], e = A.line.at(-1), s2 = B.line[0], e2 = B.line.at(-1);
    if ((len(sub(s, s2)) <= tol && len(sub(e, e2)) <= tol) || (len(sub(s, e2)) <= tol && len(sub(e, s2)) <= tol)) out.push({ a: panels[A.k], b: panels[B.k], points: A.line });
  }
  return out;
}
// Borders paired piecewise on the design surface (fs-judge12; fs-judge11 paired them whole). On a patch surface every panel
// with a region (panelRegion) has four parameter edges, each with a side: the panel lies at larger u (or v) than an edge at
// u0 (v0) and at smaller than one at u1 (v1). Two edges face each other when they lie on the same parameter line (within
// 1e-9) on opposite sides; where their intervals overlap (more than 1e-9, ends within 1e-9 snapped to the first edge's), that
// covered sub-segment is one pair. So a T-junction, where one panel's border meets two neighbours, is two pairs, each measured
// against the neighbour that covers it. The pair's points are the design surface at m equal parameter steps along the
// sub-segment, m - 1 = ceil((n - 1) l / L) (n the first edge's panel's grid size, else 5; l and L the surface lengths of the
// sub-segment and of that whole edge): today's density per metre, and n points on a border shared whole. A stretch of an
// interior edge (off the patch boundary) that no facing edge covers, a hole or an overlap's gap, is returned in `open` with
// its length. On a surface that is not a patch, the recorded grids are paired whole as before (sharedEdges) and `open` is
// empty. Lengths are the surface polyline at 16 equal parameter steps.
export function surfaceEdges(d, panels) {
  if (d.surface?.kind !== 'patch') return { pairs: sharedEdges(panels), open: [], onSurface: false };
  const S = d.surface, eps = 1e-9, edges = [];
  const at = (e, s) => (e.axis === 0 ? patchPoint(S, e.at, s) : patchPoint(S, s, e.at));
  const length = (e, s0, s1) => { let l = 0, p = at(e, s0); for (let i = 1; i <= 16; i++) { const q = at(e, s0 + (s1 - s0) * i / 16); l += len(sub(q, p)); p = q; } return l; };
  panels.forEach((p, k) => { const r = panelRegion(d, p); if (!r) return; const [u0, v0, u1, v1] = r, n = square(p.grid) ? p.grid.length : 5;
    // border order as sharedEdges reads a grid: u = u0 (row 0), v = v1, u = u1, v = v0; side +1 when the panel lies beyond the line
    for (const [axis, at, from, to, side] of [[0, u0, v0, v1, 1], [1, v1, u0, u1, -1], [0, u1, v0, v1, -1], [1, v0, u0, u1, 1]]) edges.push({ k, axis, at, from, to, side, n, cover: [] }); });
  const pairs = [];
  for (let a = 0; a < edges.length; a++) for (let b = a + 1; b < edges.length; b++) {
    const A = edges[a], B = edges[b]; if (A.k === B.k || A.axis !== B.axis || A.side === B.side || Math.abs(A.at - B.at) > eps) continue;
    let s0 = Math.max(A.from, B.from), s1 = Math.min(A.to, B.to); if (s1 - s0 <= eps) continue;
    if (Math.abs(s0 - A.from) <= eps) s0 = A.from; if (Math.abs(s1 - A.to) <= eps) s1 = A.to;
    A.cover.push([s0, s1]); B.cover.push([s0, s1]);
    A.L ??= length(A, A.from, A.to); const l = s0 === A.from && s1 === A.to ? A.L : length(A, s0, s1), m = Math.max(1, Math.ceil((A.n - 1) * l / A.L - 1e-9)) + 1;
    const points = Array.from({ length: m }, (_, i) => at(A, s0 + (s1 - s0) * i / (m - 1)));
    pairs.push({ a: panels[A.k], b: panels[B.k], points, length_m: l, interval: [s0, s1], line: { axis: A.axis, at: A.at } }); }
  const open = [];
  for (const e of edges) { if (e.at <= eps || e.at >= 1 - eps) continue;
    let s = e.from; for (const [c0, c1] of e.cover.sort((x, y) => x[0] - y[0])) { if (c0 - s > eps) open.push({ panel: panels[e.k], axis: e.axis, at: e.at, interval: [s, c0], length_m: length(e, s, c0) }); s = Math.max(s, c1); }
    if (e.to - s > eps) open.push({ panel: panels[e.k], axis: e.axis, at: e.at, interval: [s, e.to], length_m: length(e, s, e.to) }); }
  return { pairs, open, onSurface: true };
}
// Gap and kink across one shared outline: the largest distance between the two panels' fabricated points for the same outline
// point, and the largest angle between their normals there (degrees, either facing).
export function seam(fa, fb, points) {
  let gap = 0, kink = 0;
  for (const x of points) { const a = fa.project(x), b = fb.project(x); gap = Math.max(gap, len(sub(a.p, b.p))); kink = Math.max(kink, Math.acos(Math.min(1, Math.abs(dot(a.n, b.n)))) * 180 / Math.PI); }
  return { gap, kink };
}

// --- seams bounded between samples (fs-judge14, review s10 finding 1) and own-grid normals (finding 3) ----------------------
// An own-grid panel lies on the design surface when every node (i, j) of its n x n grid is within `onLimit` (the record limit
// grid_share x t, 0.5 mm) of S at the matching point of its region's lattice, S(u0 + (u1 - u0) i / (n - 1), v0 + ...). Then its
// normal at a projected point (cell i, j at u, v) is S's normal at the lattice parameter of grid coordinate (i + u, j + v): the
// panel is the surface sampled at those parameters, so that is the normal of what the grid records. Otherwise its normal is the
// cell's own (the bilinear face's), and the kink at that seam is judged against kink_deg plus half the chord angle of each
// such panel's cell (the largest angle between S's normals at the cell's four lattice corners, 0 without a region): an honest
// faceted panel's cell normal stands up to about that far from the surface it chords.
export function latticeOf(d, p) {
  const S = d.surface; if (S?.kind !== 'patch' || !square(p.grid)) return null;
  const r = panelRegion(d, p); if (!r) return null;
  const n = p.grid.length, at = (I, J) => [r[0] + (r[2] - r[0]) * I / (n - 1), r[1] + (r[3] - r[1]) * J / (n - 1)];
  let off = 0; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) off = Math.max(off, len(sub(p.grid[i][j], patchPoint(S, ...at(i, j)))));
  return { region: r, off, at, surface: S, panel: p };
}
// fs-judge20 (review s14 finding 1): the panel's own cells against S, read as panel-surface-deviation reads them (lib/surface.mjs
// deviationOf, the grid's bilinear cells), once per lattice; a panel that cannot be read there is not within any tolerance.
export function cellsOff(L) {
  if (L.cells === undefined) { try { L.cells = deviationOf(L.surface, L.panel, null); } catch { L.cells = Infinity; } }
  return L.cells;
}
// The tangent cross product S_u x S_v of a patch (central differences, h inside [0, 1]).
function crossAt(shape, u, v, h = 1e-6) {
  const cu = Math.min(Math.max(u, h), 1 - h), cv = Math.min(Math.max(v, h), 1 - h), P = (a, b) => patchPoint(shape, a, b);
  return cross(mul(sub(P(cu + h, cv), P(cu - h, cv)), 1 / (2 * h)), mul(sub(P(cu, cv + h), P(cu, cv - h)), 1 / (2 * h)));
}
const angleDeg = (a, b) => Math.acos(Math.min(1, Math.abs(dot(a, b)))) * 180 / Math.PI;
const cellCorners = (g, i, j) => [g[i][j], g[i + 1][j], g[i + 1][j + 1], g[i][j + 1]];
// The bilinear face c0 + u a + v b + u v w of a cell: its tangents at (u, v) and their cross product.
const faceParts = c => ({ a: sub(c[1], c[0]), b: sub(c[3], c[0]), w: add(sub(c[2], c[1]), sub(c[0], c[3])) });
const faceCross = (F, u, v) => cross(add(F.a, mul(F.w, v)), add(F.b, mul(F.w, u)));
// A sample on one panel: point, unit normal, and what the between-sample terms need (mould parameters, or grid coordinates).
export function sampleOn(f, x, mode, L, R) {
  const r = L && R && !f.own ? f.projectNear(x, [0, 1].map(k => (L.uv[k] + R.uv[k]) / 2)) : f.project(x);
  if (!f.own) return { p: r.p, n: r.n, uv: r.uv };
  const [i, j, u, v] = r.cell, G = [i + u, j + v];
  if (mode.on) { const L = f.lattice, h = L.at(...G), c = closestPatch(L.surface, r.p, h, Infinity), q = [c.u, c.v]; return { p: r.p, n: unit(crossAt(L.surface, ...q)), G, q }; }
  return { p: r.p, n: unit(faceCross(faceParts(cellCorners(f.grid, i, j)), u, v)), G, cell: [i, j] };
}
// fs-judge17: an own grid on the design surface, read at a seam as the surface over its region (as panelCurvature reads it,
// fs-judge16). Its point for the stretch parameter uv is S at the parameter of its region nearest uv (uv clamped into the
// region: the stretch lies on the region's edge to 1e-9), its normal S's there; q carries the parameter to the bound.
const clampTo = (r, uv) => [Math.min(Math.max(uv[0], r[0]), r[2]), Math.min(Math.max(uv[1], r[1]), r[3])];
function onSurfaceAt(f, q) { const S = f.lattice.surface; return { p: patchPoint(S, ...q), n: unit(crossAt(S, ...q)), q }; }
// Every weight of a patch positive (derivBounds is null otherwise, and the surface reading then has no bound).
const positiveWeights = S => S.control.every(r => r.every(q => (q[3] ?? 1) > 0));
// Two panels read on the same surface S at q_A(t) and q_B(t), each linear in t: the gap at t is |S(q_A(t)) - S(q_B(t))|, at
// most |d_u| max|S_u| + |d_v| max|S_v| along the segment between them, d(t) = q_B(t) - q_A(t) linear, so each |d| at most its
// larger end; the segment lies in the box of the four end parameters, over which derivBounds' hulls bound |S_u| and |S_v|.
function sameSurfaceGap(S, L, R) {
  const qs = [L.A.q, L.B.q, R.A.q, R.B.q], box = [Math.min(...qs.map(q => q[0])), Math.min(...qs.map(q => q[1])), 0, 0]; box[2] = Math.max(box[0] + 1e-9, ...qs.map(q => q[0])); box[3] = Math.max(box[1] + 1e-9, ...qs.map(q => q[1]));
  const D = derivBounds(S, box); if (!D) return Infinity;
  const du = Math.max(Math.abs(L.B.q[0] - L.A.q[0]), Math.abs(R.B.q[0] - R.A.q[0])), dv = Math.max(Math.abs(L.B.q[1] - L.A.q[1]), Math.abs(R.B.q[1] - R.A.q[1]));
  return du * D.u + dv * D.v;
}
// The normal's turning along a curve t -> X(a + t da, b + t db), t in [0, 1], on a patch with derivative bounds D over the
// curve's box: N = X_a x X_b, |N'| <= (|X_aa||da| + |X_ab||db|) |X_b| + |X_a| (|X_ab||da| + |X_bb||db|), and |N| >= the
// smaller end's |N| less |N'| / 2 (every t is within 1/2 of an end). The unit normal turns by at most |N'| / min |N| radians.
function turning(shape, D, q0, q1) {
  const da = Math.abs(q1[0] - q0[0]), db = Math.abs(q1[1] - q0[1]), dN = (D.uu * da + D.uv * db) * D.v + D.u * (D.uv * da + D.vv * db);
  const nmin = Math.min(len(crossAt(shape, ...q0)), len(crossAt(shape, ...q1))) - dN / 2;
  return nmin > 0 ? dN / nmin : Infinity;
}
const boxOf = (q0, q1) => [Math.min(q0[0], q1[0]), Math.min(q0[1], q1[1]), Math.max(q0[0], q1[0], Math.min(q0[0], q1[0]) + 1e-9), Math.max(q0[1], q1[1], Math.min(q0[1], q1[1]) + 1e-9)];
// One panel's terms between two neighbouring samples A and B. Between them the panel's border is its p-curve: on a mould, the
// mould at parameters linear between the samples' pulled-back parameters; on an own grid, the cells at grid coordinates linear
// between the samples' (i + u, j + v). Returns e, a bound on the curve's departure from the chord of its two end points, and
// T (radians), a bound on its normal's turning, split into s (smooth) and j (an own grid's cell-to-cell normal jumps).
//   Mould: f(t) = M(q(t)) with q linear, f'' = da^2 M_aa + 2 da db M_ab + db^2 M_bb, so |f - chord| <= max|f''| / 8 (linear
//   interpolation error), with the hulls of derivBounds over the box of q0, q1; the turning as above.
//   Own grid: f is continuous and piecewise quadratic (f'' = 2 dI dJ w inside a cell) with kinks where it crosses a cell edge;
//   f - chord = -int G(t, s) df'(s) with Green's function G <= t (1 - t) <= 1/4, so |f - chord| <= TV(f') / 4, TV(f') the sum
//   of |2 dI dJ w| over each piece's length and of the jumps |f'+ - f'-| at the crossings. On the surface, the normal is S's at
//   the lattice parameters, linear in t too, so its turning is that of S over their box; otherwise each piece's cell normal turns
//   by at most |N'| / min |N| times the piece's length (N = X_u x X_v of the face, |N'| <= |w| (|dJ| max|X_v| + |dI| max|X_u|),
//   X_u and X_v linear in t so their largest norms are at the piece's ends), plus the angle between the two cells' normals at
//   each crossing (j).
export function pcurveTerms(f, A, B, mode) {
  if (mode.surf) { const S = f.lattice.surface, D = derivBounds(S, boxOf(A.q, B.q)), da = Math.abs(B.q[0] - A.q[0]), db = Math.abs(B.q[1] - A.q[1]);
    return { e: (da * da * D.uu + 2 * da * db * D.uv + db * db * D.vv) / 8, s: turning(S, D, A.q, B.q), j: 0 }; }
  if (!f.own) { const D = derivBounds(f.shape, boxOf(A.uv, B.uv)), da = Math.abs(B.uv[0] - A.uv[0]), db = Math.abs(B.uv[1] - A.uv[1]);
    return { e: (da * da * D.uu + 2 * da * db * D.uv + db * db * D.vv) / 8, s: turning(f.shape, D, A.uv, B.uv), j: 0 }; }
  const g = f.grid, n = g.length - 1, dI = B.G[0] - A.G[0], dJ = B.G[1] - A.G[1], cuts = [0, 1];
  for (const [k, d] of [[0, dI], [1, dJ]]) if (d) { const lo = Math.min(A.G[k], B.G[k]), hi = Math.max(A.G[k], B.G[k]);
    for (let c = Math.floor(lo) + 1; c < hi; c++) cuts.push((c - A.G[k]) / d); }
  cuts.sort((x, y) => x - y);
  const at = t => [A.G[0] + dI * t, A.G[1] + dJ * t], cellOf = G => G.map(x => Math.min(n - 1, Math.max(0, Math.floor(x))));
  const deriv = (F, ij, G) => { const u = G[0] - ij[0], v = G[1] - ij[1]; return add(mul(add(F.a, mul(F.w, v)), dI), mul(add(F.b, mul(F.w, u)), dJ)); };
  let tv = 0, s = 0, j = 0, prev = null;
  for (let k = 0; k + 1 < cuts.length; k++) { const t0 = cuts[k], t1 = cuts[k + 1]; if (!(t1 - t0 > 1e-12)) continue;
    const ij = cellOf(at((t0 + t1) / 2)), F = faceParts(cellCorners(g, ...ij)), G0 = at(t0), G1 = at(t1);
    tv += len(mul(F.w, 2 * dI * dJ)) * (t1 - t0);
    if (prev) { tv += len(sub(deriv(F, ij, G0), deriv(prev.F, prev.ij, G0)));
      if (!mode.on) { const na = faceCross(prev.F, G0[0] - prev.ij[0], G0[1] - prev.ij[1]), nb = faceCross(F, G0[0] - ij[0], G0[1] - ij[1]); j += Math.acos(Math.min(1, Math.max(-1, dot(unit(na), unit(nb))))); } }
    if (!mode.on) { const loc = G => [G[0] - ij[0], G[1] - ij[1]], [u0, v0] = loc(G0), [u1, v1] = loc(G1), Xu = (u, v) => len(add(F.a, mul(F.w, v))), Xv = (u, v) => len(add(F.b, mul(F.w, u)));
      const dN = len(F.w) * (Math.abs(dJ) * Math.max(Xv(u0, v0), Xv(u1, v1)) + Math.abs(dI) * Math.max(Xu(u0, v0), Xu(u1, v1))) * (t1 - t0);
      const nmin = Math.min(len(faceCross(F, u0, v0)), len(faceCross(F, u1, v1))) - dN / 2; s += nmin > 0 ? dN / nmin : Infinity; }
    prev = { F, ij }; }
  if (mode.on) { const S = f.lattice.surface, D = derivBounds(S, boxOf(A.q, B.q)); s = D ? turning(S, D, A.q, B.q) : Infinity; }
  return { e: tv / 4, s, j };
}
// Two own grids on the same design surface S: both normals are S's, at q_A(t) and q_B(t), each linear in t, so the kink at t is
// at most the normal's turning along the segment from q_A(t) to q_B(t). Its step d(t) = q_B(t) - q_A(t) is linear too, so
// |d_u(t)| <= max of the ends' |d_u| (and d_v likewise); along it |N'| <= (|S_uu||d_u| + |S_uv||d_v|) |S_v| + |S_u| (|S_uv||d_u| +
// |S_vv||d_v|) with the hulls over the box of the four end parameters, and |N| >= the least |N| at those four less the steepest
// |N| change across the box's diagonal (the same bound per unit step, times the diagonal). Returns the kink bound in radians.
export function sameSurface(S, L, R) {
  const qs = [L.A.q, L.B.q, R.A.q, R.B.q], box = [Math.min(...qs.map(q => q[0])), Math.min(...qs.map(q => q[1])), 0, 0]; box[2] = Math.max(box[0] + 1e-9, ...qs.map(q => q[0])); box[3] = Math.max(box[1] + 1e-9, ...qs.map(q => q[1]));
  const D = derivBounds(S, box); if (!D) return Infinity;
  const du = Math.max(Math.abs(L.B.q[0] - L.A.q[0]), Math.abs(R.B.q[0] - R.A.q[0])), dv = Math.max(Math.abs(L.B.q[1] - L.A.q[1]), Math.abs(R.B.q[1] - R.A.q[1]));
  const rate = (a, b) => (D.uu * a + D.uv * b) * D.v + D.u * (D.uv * a + D.vv * b), diag = Math.hypot(box[2] - box[0], box[3] - box[1]);
  const nmin = Math.min(...qs.map(q => len(crossAt(S, ...q)))) - rate(1, 1) * diag;
  return nmin > 0 ? rate(du, dv) / nmin : Infinity;
}
// How a panel's normal is read at a seam: { on } for an own grid on the surface; chord(cell) the allowance for one off it.
export function normalMode(f, onLimit) {
  if (!f.own) return { on: false, chord: () => 0 };
  const L = f.lattice, on = !!L && L.off <= onLimit;
  if (on || !L) return { on, chord: () => 0 };
  const memo = new Map();
  return { on, chord: ([i, j]) => { const k = i + ',' + j; if (!memo.has(k)) { const ns = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => unit(crossAt(L.surface, ...L.at(a, b)))); let c = 0;
    for (let x = 0; x < 4; x++) for (let y = x + 1; y < 4; y++) c = Math.max(c, angleDeg(ns[x], ns[y])); memo.set(k, c); } return memo.get(k); } };
}
// Gap and kink along one stretch, bounded between its samples. at(s), s in [0, 1], is the stretch (the design surface along
// the shared parameter line, or the recorded outline's polyline); the samples are the stretch's points, at s_k = k / (m - 1),
// as before. For two
// neighbouring samples with gaps g0, g1, kinks k0, k1 and the two panels' terms, for every t between them
//   gap(t) <= |chord of A(t) - B(t)| + e_A + e_B <= max(g0, g1) + e_A + e_B
//   kink(t) <= min(k0 + T_A[0, t] + T_B[0, t], k1 + T_A[t, 1] + T_B[t, 1]) <= (k0 + k1 + T_A + T_B) / 2
// (the angle between lines is a metric, and T[0, t] + T[t, 1] = T). The interval is halved, with the new middle sample taken
// as the stretch point at its middle and projected as every sample is, while e_A + e_B exceeds share x divergence_m or the
// smooth turning s_A + s_B exceeds share x kink_deg, at most `depth` times (64 pieces of each interval). The bound holds at any
// control-net size, since every hull is a bound over its box; the depth cap only leaves it coarser, so no net size is refused.
// Returns the largest sampled gap and kink (over every sample taken), their bounds, and the kink allowance (chord angles).
// fs-judge15 (review s11 finding 4): between two own grids the refined samples are taken on the border the bound describes.
// The bound between two samples is a bound on each panel's p-curve, the cells at grid coordinates linear between the two
// samples' (pcurveTerms), so a sample refined between them is taken on that p-curve too: at the middle of the two grid
// coordinates (s is halved, and the p-curve is linear in s), its point the cell's bilinear face there, its normal S's at the
// middle of the two surface parameters on the design surface (linear in s, as the turning bound takes it) or the cell's own
// off it. Until fs-judge15 the refined samples were closest points, which review s11 measured up to 3.35 mm from the p-curve
// whose bound they were scored against (pav-rob-03 P242|P243: bound 0 mm on a shared chord). A bound for the closest-point
// border itself was derived (the triangle through the stretch point, gap <= d(x, A) + d(x, B) <= the two chords' sags plus
// the nodes' departures) and rejected: it read 10.3 mm on the honest pavilion (dense sampling 2.05 mm) and 16.6 mm on the
// rational patch, so honest designs would lose the row (.agent-work/blocked.md). Pairs with a mould are unchanged.
function onPcurve(f, L, R, mode) {
  const g = f.grid, n = g.length - 1, G = [0, 1].map(k => (L.G[k] + R.G[k]) / 2), ij = G.map(x => Math.min(n - 1, Math.max(0, Math.floor(x)))), c = cellCorners(g, ...ij), u = G[0] - ij[0], v = G[1] - ij[1], p = facePoint(c, u, v);
  if (mode.on) { const q = [0, 1].map(k => (L.q[k] + R.q[k]) / 2); return { p, n: unit(crossAt(f.lattice.surface, ...q)), G, q }; }
  return { p, n: unit(faceCross(faceParts(c), u, v)), G, cell: ij };
}
// fs-judge22 (review s15 finding 2b): an own grid on a cage at grid coordinate G (i + u, j + v), the stretch's parameter on its uv
// rectangle: the point of its bilinear cell there and that cell's normal. A cage has no derivative bounds in the judge, so no cage
// panel is read as the surface (fs-judge20's rule, the surface reading only for a panel whose cells are within tolerance, then
// never applies, which is the stricter reading); its border is its own cells at the shared parameter, as onPcurve reads it
// between samples, so two panels whose border nodes coincide read 0 there and a coarser panel beside a finer one reads the
// difference of their chords.
function cageGrid(f, G0) {
  const g = f.grid, n = g.length - 1, G = G0.map(x => Math.min(n, Math.max(0, x))), ij = G.map(x => Math.min(n - 1, Math.max(0, Math.floor(x)))), c = cellCorners(g, ...ij), u = G[0] - ij[0], v = G[1] - ij[1];
  return { p: facePoint(c, u, v), n: unit(faceCross(faceParts(c), u, v)), G, cell: ij };
}
// fs-judge17: an own grid on the design surface (normalMode on: every node within onLimit, the record limit, of S at its
// lattice point, the test panelCurvature uses) is read as S over its region when the stretch carries its surface parameter
// (at.uv, from stretchOf) and S's weights are positive: its samples are S at the stretch parameter clamped into its region,
// refined samples S at the middle of the two ends' parameters, and its terms those of a mould with S for the mould and the
// identity pose (pcurveTerms). Its border on S is exact to the record limit only at the nodes; between them the reading rests
// on the record-limit claim, as the curvature reading does, so each such panel adds onLimit to the gap bound (rec), inside
// refine so that the refinement test and the bound agree. Two such panels on the same S give gap(t) <= sameSurfaceGap (their
// parameters differ by at most 1e-9), so their stretch bounds at 2 x onLimit, 1 mm, whatever their node spacing: the chord
// facets of two own grids at a staggered joint (pilot 2's P3 | P4, 6.94 mm bounded on robotic 5 x 5 grids on S to 1e-8 mm)
// no longer read as a seam. Any other own grid keeps its bilinear cells, so a seam built by lifting nodes past the record
// limit is read as before; a caller without at.uv (a surface that is not a patch) reads as before.
// fs-judge20 (review s14 finding 1): the surface reading also needs the panel's own cells within `cellLimit` (the surface
// tolerance) by panel-surface-deviation's reading (cellsOff), so that the seam rows and that row read one panel. A grid whose
// nodes lie on S while its bilinear cells stand off it (s14's P8 re-recorded on 3 x 3: 10.45 mm off, its seam read as 1 mm)
// keeps its bilinear cells at the seam. cellLimit defaults to Infinity for callers that pass none.
// fs-judge26 (fs-cage-ops finding 1): across a declared sharp edge of a cage (at.cage.fold, lib/cage.mjs cageEdges: the pair lies on
// a creased cage edge, and fold(s) gives the skin's one-sided unit normals there, inside face A and inside face B) the skin itself
// folds, so the panels are read against that fold, not against a smooth join: each sample's kink is the angle between B's normal
// and A's normal carried through the fold, foldRot(nA', nB') (the least rotation taking the skin's normal on A's side to the
// skin's normal on B's side, about the crease's own tangent). Panels that follow the fold read 0 there; panels folded 20 degrees
// more than the skin read 20, whichever way they twist. Between two samples the fold's own turning (foldTurn: the largest angle
// any direction moves between the two samples' rotations) is added to the panels' turning in the kink bound and in the refinement
// test, since the fold is read only at the samples (a cage has no derivative bounds in the judge); the refinement halves an
// interval while that sum is over kinkEps, so a fold that changes along the crease is sampled where it changes. The gap is read
// exactly as on any other stretch: a crease excuses no seam that opens. An edge that is not declared sharp keeps the reading
// of every other stretch, so a kink there is a kink.
const foldRot = (a, b) => { const k = cross(a, b), sn = len(k), cs = dot(a, b);
  if (!(sn > 1e-12) || !(len(a) > 0) || !(len(b) > 0)) return v => v;
  const u = mul(k, 1 / sn); return v => add(add(mul(v, cs), mul(cross(u, v), sn)), mul(u, dot(u, v) * (1 - cs))); };
const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const foldTurn = (L, R) => (L.rot && R.rot ? Math.max(...L.rot.map((x, i) => Math.acos(Math.min(1, Math.max(-1, dot(x, R.rot[i])))))) * 180 / Math.PI : 0);
export function seamBound(fa, fb, points, at, { onLimit = 0.0005, cellLimit = Infinity, gapEps = 0.0006, kinkEps = 0.3, gapLimit = 0.006, kinkLimit = 3, share = 0.1, depth = 6 } = {}) {
  const m = points.length, fold = at.cage?.fold;
  const surf = f => !!at.uv && normalMode(f, onLimit).on && positiveWeights(f.lattice.surface) && cellsOff(f.lattice) <= cellLimit;
  // fs-judge22: on a cage (at.cage, lib/cage.mjs cageEdges) an own grid is read at the stretch's own parameter on its cells (cageGrid)
  const onCage = (f, c) => (c && f.own && !f.nogrid ? { grid: c.grid, chord: c.chord } : {});
  const ma = { ...normalMode(fa, onLimit), surf: surf(fa), ...onCage(fa, at.cage?.a) }, mb = { ...normalMode(fb, onLimit), surf: surf(fb), ...onCage(fb, at.cage?.b) }, deg = 180 / Math.PI, both = ma.on && mb.on && fa.lattice.surface === fb.lattice.surface;
  const ownPair = fa.own && fb.own, bothSurf = both && ma.surf && mb.surf, rec = (ma.surf ? onLimit : 0) + (mb.surf ? onLimit : 0);
  let gap = 0, kink = 0, gapBound = 0, kinkBound = 0, allow = 0;
  const on = (f, x, mode, l, r, s) => (mode.surf ? onSurfaceAt(f, l && r ? [0, 1].map(k => (l.q[k] + r.q[k]) / 2) : clampTo(f.lattice.region, at.uv(s)))
    : ownPair && l && r ? onPcurve(f, l, r, mode) : mode.grid ? cageGrid(f, mode.grid(s)) : sampleOn(f, x, mode, l, r));
  const sample = (s, x = at(s), L, R) => { const A = on(fa, x, ma, L?.A, R?.A, s), B = on(fb, x, mb, L?.B, R?.B, s), F = fold ? foldRot(...fold(s).map(unit)) : null;
    const r = { s, A, B, gap: len(sub(A.p, B.p)), kink: angleDeg(F ? F(A.n) : A.n, B.n), ...(F ? { rot: AXES.map(F) } : {}) };
    gap = Math.max(gap, r.gap); kink = Math.max(kink, r.kink); allow = Math.max(allow, (A.cell ? ma.chord(A.cell) : 0) / 2 + (B.cell ? mb.chord(B.cell) : 0) / 2); return r; };
  const refine = (L, R, left) => {
    const ta = pcurveTerms(fa, L.A, R.A, ma), tb = pcurveTerms(fb, L.B, R.B, mb), e = ta.e + tb.e, s = (ta.s + tb.s) * deg + foldTurn(L, R);
    const g = Math.min(Math.max(L.gap, R.gap) + e, bothSurf ? sameSurfaceGap(fa.lattice.surface, L, R) : Infinity) + rec, k = Math.max(L.kink, R.kink, Math.min((L.kink + R.kink + s + (ta.j + tb.j) * deg) / 2, both && !fold ? sameSurface(fa.lattice.surface, L, R) * deg : Infinity));
    if (((e > gapEps && g > (1 - share) * gapLimit) || (s > kinkEps && k > (1 - share) * kinkLimit)) && left > 0) { const M = sample((L.s + R.s) / 2, undefined, L, R); refine(L, M, left - 1); refine(M, R, left - 1); return; }
    gapBound = Math.max(gapBound, g); kinkBound = Math.max(kinkBound, k); };
  const pts = points.map((x, k) => sample(m > 1 ? k / (m - 1) : 0, x));
  if (m === 1) { gapBound = pts[0].gap + rec; kinkBound = pts[0].kink; }
  for (let k = 0; k + 1 < m; k++) refine(pts[k], pts[k + 1], depth);
  return { gap, kink, gapBound, kinkBound, allow };
}
// The bounded seam of one stretch (the k-th pair of surfaceEdges, which is deterministic), computed once per document and
// options and shared by kink-angle and divergence.
const seamMemo = new WeakMap();
export function seamOf(d, k, e, fa, fb, opts) {
  let byDoc = seamMemo.get(d); if (!byDoc) seamMemo.set(d, byDoc = new Map());
  const key = JSON.stringify(opts) + '|' + k + '|' + e.a.id + '|' + e.b.id; if (!byDoc.has(key)) byDoc.set(key, seamBound(fa, fb, e.points, stretchOf(d, e), opts));
  return byDoc.get(key);
}
// The stretch as a function of s in [0, 1]: the design surface along a pair's parameter line, else the outline polyline.
export function stretchOf(d, e) {
  if (typeof e.stretch === 'function') return e.stretch;
  if (e.line) { const { axis, at: c } = e.line, [s0, s1] = e.interval, S = d.surface, uv = s => (axis === 0 ? [c, s0 + (s1 - s0) * s] : [s0 + (s1 - s0) * s, c]);
    return Object.assign(s => patchPoint(S, ...uv(s)), { uv }); }
  const P = e.points, m = P.length; return s => { const x = s * (m - 1), k = Math.min(m - 2, Math.floor(x)); return m < 2 ? P[0] : add(P[k], mul(sub(P[k + 1], P[k]), x - k)); };
}
// Every rationalised panel's fabrication, built once per document and kept by the document object (weakly).
const memo = new WeakMap();
export function fabricationOf(d) {
  let f = memo.get(d); if (f) return f;
  const moulds = mouldTable(d), items = (d.panels?.items ?? []).filter(p => p && typeof p === 'object');
  f = new Map(items.map(p => [p, fabricated(d, p, moulds)])); memo.set(d, f); return f;
}
export const isRationalisedPanel = p => 'process' in p || onMould(p);
// fs-judge22 (review s15 finding 2b): the seam rows (divergence, kink-angle) on a cage read every panel, since a cage's panels
// carry no process (stage 9 leaves them unrationalised) and their seams are as real as a patch's. Elsewhere as before.
export const seamDesign = d => rationalised(d) || (d?.surface?.kind === 'cage' && (d.panels?.items ?? []).length > 0);
export const seamPanel = (d, p) => d?.surface?.kind === 'cage' || isRationalisedPanel(p);
export const seamEdges = (d, panels) => (d?.surface?.kind === 'cage' ? cageEdges(d, panels) : surfaceEdges(d, panels));
