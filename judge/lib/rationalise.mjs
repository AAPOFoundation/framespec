// rationalise.mjs: the judge's own measurements for cladding rationalisation (judge/RATIONALISE-CONTRACT.md).
// A panel on a mould is the mould's reference shape, cut to the panel's outline and placed by the panel's pose; every
// quantity here is measured on that fabricated shape, never on figures the design states about it. Nothing here imports
// product code. Rigid fits use Horn's quaternion method (a 4 x 4 symmetric eigenproblem by cyclic Jacobi rotations),
// curvature a least-squares quadric in the local tangent frame, and the closest points the judge's own patch search.
import { add, cross, dot, len, mul, sub } from './geom.mjs';
import { patchPoint } from './patch.mjs';
import { closestPatch } from './patch-search.mjs';
import { surfaceDist, profileSegments } from './geom.mjs';

export const PROCESSES = ['flat', 'cold-bent', 'moulded', 'robotic'];
const unit = a => { const l = len(a); return l > 0 ? mul(a, 1 / l) : [0, 0, 0]; };
// The contract applies when the design records a moulds list or any panel records a process; otherwise every row is n/a.
export const rationalised = d => Array.isArray(d?.panels?.moulds) || (d?.panels?.items ?? []).some(p => p && typeof p === 'object' && 'process' in p);
const onMould = p => (p.mould !== undefined && p.mould !== null) || p.process === 'moulded';
// The profile's rationalisation limits (thresholds.json rationalise.profiles); an unlisted profile is held to the default one.
export function limitsOf(ctx) {
  const r = ctx.thresholds.rationalise, own = r.profiles[ctx.profile?.id] ?? r.profiles[r.default_profile];
  const v = node => (node && typeof node === 'object' && 'value' in node ? node.value : node);
  const map = node => Object.fromEntries(Object.entries(node ?? {}).map(([k, x]) => [k, v(x)]));
  return { processes: own.processes, min_family: v(own.min_family), mould_fit_m: v(own.mould_fit_m), margin_share: v(own.mould_margin_share), kink_deg: v(own.kink_deg), divergence_m: v(own.divergence_m),
    wall_angle_deg: v(own.wall_angle_deg), strain: map(own.strain), envelope: Object.fromEntries(Object.entries(own.envelope ?? {}).map(([k, e]) => [k, map(e)])), greedy: r.greedy };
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
// Moulds a design may use beside the judge's greedy count G: G + floor(share x G), or no limit (null) when the profile sets no share.
export const allowedMoulds = (G, share) => (Number.isFinite(share) ? G + Math.floor(share * G) : null);
export const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
// A rigid motion keeps distances, so two points each moved within tol change their distance by at most 2 tol. Every orientation
// maps corner diagonals to diagonals and border chords to border chords, so if the sorted lists differ by more than 2 tol
// anywhere, no placement is within tol and gridFit need not be asked. (Sorted matching is the best matching of two lists.)
export const chordSignature = g => { const n = g.length - 1, c = [g[0][0], g[n][0], g[n][n], g[0][n]], d = (a, b) => len(sub(a, b));
  return [[d(c[0], c[2]), d(c[1], c[3])].sort((a, b) => a - b), [d(c[0], c[1]), d(c[1], c[2]), d(c[2], c[3]), d(c[3], c[0])].sort((a, b) => a - b)].flat(); };
export const mayFit = (a, b, tol) => a.every((x, k) => Math.abs(x - b[k]) <= 2 * tol);
export function greedyMoulds(panels, tol, { mould_cost = 1, panel_cost = 0.1 } = {}) {
  const list = panels.filter(p => square(p.grid)).sort(byId), sig = list.map(p => chordSignature(p.grid));
  const cover = list.map((a, i) => list.filter((b, j) => b === a || (mayFit(sig[i], sig[j], tol) && gridFit(a.grid, b.grid).max <= tol)).map(b => b.id));
  const open = new Set(list.map(p => p.id)), picks = [];
  while (open.size) {
    let best = null;
    list.forEach((p, i) => { const fresh = cover[i].filter(id => open.has(id)), n = fresh.length; if (!n) return;
      const cost = (mould_cost + n * panel_cost) / n; if (!best || cost < best.cost) best = { cost, id: p.id, panels: fresh }; });
    for (const id of best.panels) open.delete(id); picks.push({ id: best.id, panels: best.panels });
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
// What was made for a panel: for a panel on a mould, project(x) carries an outline point x to the mould by the inverse pose,
// takes the closest mould point (u, v) and places it back: { p, n, uv }; for any other panel with a grid, the grid itself is
// the panel, and project(x) is the closest point of the grid's border or nodes. { error } when it cannot be built.
export function fabricated(d, p, moulds = mouldTable(d)) {
  if (!square(p.grid)) return { error: 'panel has no square grid' };
  if (!onMould(p)) {
    const g = p.grid, n = g.length, nodes = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) nodes.push({ p: g[i][j], n: gridNormal(g, i, j) });
    return { own: true, grid: g, project: x => { let best = null; for (const q of nodes) { const dd = len(sub(q.p, x)); if (!best || dd < best.d) best = { ...q, d: dd }; } return best; } };
  }
  if (p.mould === undefined || p.mould === null) return { error: 'moulded panel names no mould' };
  const m = moulds.get(p.mould); if (!m) return { error: 'mould is not in panels.moulds' }; if (m.bad) return { error: 'mould ' + m.bad };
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
