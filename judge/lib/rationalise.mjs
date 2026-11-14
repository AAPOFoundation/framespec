// rationalise.mjs: the judge's own measurements for cladding rationalisation (judge/RATIONALISE-CONTRACT.md).
// A panel on a mould is the mould's reference shape, cut to the panel's outline and placed by the panel's pose; every
// quantity here is measured on that fabricated shape, never on figures the design states about it. Nothing here imports
// product code. Rigid fits use Horn's quaternion method (a 4 x 4 symmetric eigenproblem by cyclic Jacobi rotations),
// curvature a least-squares quadric in the local tangent frame, and the closest points the judge's own patch search.
import { add, cross, dot, len, mul, sub } from './geom.mjs';
import { patchPoint } from './patch.mjs';
import { closestPatch } from './patch-search.mjs';
import { faceClosest, facePoint } from './bilinear.mjs';
import { surfaceDist, profileSegments, panelGeom } from './geom.mjs';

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
export const chordSignature = g => { const n = g.length - 1, c = [g[0][0], g[n][0], g[n][n], g[0][n]], d = (a, b) => len(sub(a, b));
  return [[d(c[0], c[2]), d(c[1], c[3])].sort((a, b) => a - b), [d(c[0], c[1]), d(c[1], c[2]), d(c[2], c[3]), d(c[3], c[0])].sort((a, b) => a - b)].flat(); };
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
export function greedyMoulds(panels, tol, { mould_cost = 1, panel_cost = 0.1 } = {}) {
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
      exact[i] ??= [i, ...nbr[i].filter(j => open[j] && gridFit(list[i].grid, list[j].grid).max <= tol)].sort((x, y) => x - y);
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
// Membrane strain a flat sheet needs to take this shape: |K| r^2 / 6 with r the half of the longer corner diagonal
// (Bertrand-Diguet-Puiseux: a geodesic circle of radius r has circumference 2 pi r (1 - K r^2 / 6 + ...)).
export function strainOf(g) { const n = g.length - 1, r = Math.max(len(sub(g[n][n], g[0][0])), len(sub(g[n][0], g[0][n]))) / 2; return gridGauss(g) * r * r / 6; }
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
  if (!square(p.grid)) return onMould(p) ? { error: 'panel has no square grid' } : { own: true, nogrid: true };
  if (!onMould(p)) {
    return { own: true, grid: p.grid, project: ownGridProjector(p.grid) };
  }
  if (p.mould === undefined || p.mould === null) return { error: 'moulded panel names no mould' };
  const m = moulds.get(p.mould); if (!m) return { error: 'mould is not in panels.moulds' }; if (m.bad) return { error: 'mould ' + m.bad };
  if (m.shape.control.some(r => r.some(q => q.length > 3 && q[3] !== 1))) return { error: 'mould is rational; the contract takes [x, y, z] control points' };
  const pose = poseOf(p.pose); if (!pose) return { error: 'pose is not a rigid 3 x 4 transform' };
  const project = x => { const q = unplace(pose, x), r = closestPatch(m.shape, q); return { p: place(pose, patchPoint(m.shape, r.u, r.v)), n: turn(pose, patchNormal(m.shape, r.u, r.v)), uv: [r.u, r.v], d: r.d }; };
  const cut = p.grid.map(row => row.map(project));
  // The fabricated panel sampled on the cut: mould points at the pulled-back outline and grid (mould frame, rigid-invariant).
  const local = cut.map(row => row.map(c => patchPoint(m.shape, ...c.uv)));
  return { own: false, mould: p.mould, tol: m.tol, pose, shape: m.shape, project, cut, grid: local };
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
// the box; S_vv likewise, and S_uv from the mixed differences 9 dP / (spans). null for a rational patch.
const knotVector = n => [0, 0, 0, 0, ...Array.from({ length: n - 4 }, (_, i) => (i + 1) / (n - 3)), 1, 1, 1, 1];
export function secondBounds(shape, box = [0, 0, 1, 1]) {
  const c = shape.control; if (c.some(r => r.some(q => q.length > 3 && q[3] !== 1))) return null;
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
// round-off and the closest-point search's own 1e-7 m. On a surface other than a patch, or a rational one, E_S is not
// available and `bounded` is false: the samples and E_M are reported, and the row scores the sampled figure plus E_M.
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
    pairs.push({ a: panels[A.k], b: panels[B.k], points, length_m: l, interval: [s0, s1] }); }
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
// Every rationalised panel's fabrication, built once per document and kept by the document object (weakly).
const memo = new WeakMap();
export function fabricationOf(d) {
  let f = memo.get(d); if (f) return f;
  const moulds = mouldTable(d), items = (d.panels?.items ?? []).filter(p => p && typeof p === 'object');
  f = new Map(items.map(p => [p, fabricated(d, p, moulds)])); memo.set(d, f); return f;
}
export const isRationalisedPanel = p => 'process' in p || onMould(p);
