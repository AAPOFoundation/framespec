import type { Grid, Point3, Rigid } from './types.ts';

export const add = (a: Point3, b: Point3): Point3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Point3, k: number): Point3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Point3, b: Point3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const acosDeg = (a: Point3, b: Point3): number => Math.acos(Math.min(1, Math.abs(dot(a, b)))) * 180 / Math.PI;
export const len = (a: Point3): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Point3): Point3 => { const l = len(a); return l > 0 ? mul(a, 1 / l) : [0, 0, 0]; };
export const centroid = (pts: Point3[]): Point3 => mul(pts.reduce(add, [0, 0, 0] as Point3), 1 / pts.length);
export const place = (pose: Rigid, x: Point3): Point3 => add(pose.R.map(r => dot(r as Point3, x)) as Point3, pose.t);
export const unplace = (pose: Rigid, y: Point3): Point3 => {
  const q = sub(y, pose.t);
  return [0, 1, 2].map(j => pose.R[0]![j]! * q[0] + pose.R[1]![j]! * q[1] + pose.R[2]![j]! * q[2]) as Point3;
};
export const turn = (pose: Rigid, v: Point3): Point3 => pose.R.map(r => dot(r as Point3, v)) as Point3;

/** Cyclic Jacobi on a symmetric matrix: eigenvalues with unit eigenvectors (columns of V), sorted by eigenvalue, largest first. */
export function eigenSym(A: number[][]): { value: number; vector: number[] }[] {
  const n = A.length, a = A.map(r => [...r]), V = a.map((_, i) => a.map((_, j) => +(i === j)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i]![j]! ** 2;
    if (off < 1e-30) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(a[p]![q]!) < 1e-300) continue;
      const theta = (a[q]![q]! - a[p]![p]!) / (2 * a[p]![q]!), t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const kp = a[k]![p]!, kq = a[k]![q]!; a[k]![p] = c * kp - s * kq; a[k]![q] = s * kp + c * kq; }
      for (let k = 0; k < n; k++) { const pk = a[p]![k]!, qk = a[q]![k]!; a[p]![k] = c * pk - s * qk; a[q]![k] = s * pk + c * qk; }
      for (let k = 0; k < n; k++) { const vp = V[k]![p]!, vq = V[k]![q]!; V[k]![p] = c * vp - s * vq; V[k]![q] = s * vp + c * vq; }
    }
  }
  return a.map((r, i) => ({ value: r[i]!, vector: V.map(row => row[i]!) })).sort((x, y) => y.value - x.value);
}
/** Gaussian elimination with partial pivoting; null when singular. */
export function solve(M: number[][], b: number[]): number[] | null {
  const n = b.length, A = M.map((r, i) => [...r, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[p]![c]!)) p = r;
    if (!(Math.abs(A[p]![c]!) > 1e-18)) return null;
    [A[c], A[p]] = [A[p]!, A[c]!];
    for (let r = c + 1; r < n; r++) { const f = A[r]![c]! / A[c]![c]!; for (let k = c; k <= n; k++) A[r]![k]! -= f * A[c]![k]!; }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = A[r]![n]!; for (let k = r + 1; k < n; k++) s -= A[r]![k]! * x[k]!; x[r] = s / A[r]![r]!; }
  return x;
}
/** The best-fit plane of a point set: centroid, in-plane axes (most spread first) and the unit normal (least spread). */
export function planeOf(pts: Point3[]): { c: Point3; e1: Point3; e2: Point3; n: Point3 } {
  const c = centroid(pts), S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of pts) { const q = sub(p, c); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i]![j]! += q[i]! * q[j]!; }
  const e = eigenSym(S);
  return { c, e1: unit(e[0]!.vector as Point3), e2: unit(e[1]!.vector as Point3), n: unit(e[2]!.vector as Point3) };
}
/** Horn (1987): the rigid motion taking points a onto b by least squares, from the unit quaternion of the largest eigenvalue of a 4 x 4 matrix. */
export function rigidFit(a: Point3[], b: Point3[]): { pose: Rigid; max: number } {
  const ca = centroid(a), cb = centroid(b), S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let k = 0; k < a.length; k++) { const p = sub(a[k]!, ca), q = sub(b[k]!, cb); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i]![j]! += p[i]! * q[j]!; }
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S as [number[], number[], number[]] as [[number, number, number], [number, number, number], [number, number, number]];
  const N = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, -xx + yy - zz, yz + zy], [xy - yx, zx + xz, yz + zy, -xx - yy + zz]];
  const [w, x, y, z] = eigenSym(N)[0]!.vector as [number, number, number, number];
  const R = [[w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z]];
  const pose: Rigid = { R, t: sub(cb, R.map(r => dot(r as Point3, ca)) as Point3) };
  let worst = 0;
  for (let k = 0; k < a.length; k++) worst = Math.max(worst, len(sub(place(pose, a[k]!), b[k]!)));
  return { pose, max: worst };
}
// The eight ways one n x n grid can lie on another (the symmetries of the square), as index maps.
const ORIENT: ((i: number, j: number, n: number) => [number, number])[] = [(i, j) => [i, j], (i, j, n) => [j, n - 1 - i], (i, j, n) => [n - 1 - i, n - 1 - j],
  (i, j, n) => [n - 1 - j, i], (i, j) => [j, i], (i, j, n) => [i, n - 1 - j], (i, j, n) => [n - 1 - j, n - 1 - i], (i, j, n) => [n - 1 - i, j]];
export const isSquare = (g: unknown): g is Grid => Array.isArray(g) && g.length >= 3 && g.every(r => Array.isArray(r) && r.length === g.length && r.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)));
/** Grid a placed on grid b by corresponding grid points, the best of the eight orientations: the pose and the worst point-to-point residual. */
export function gridFit(a: Grid, b: Grid): { max: number; pose: Rigid | null } {
  if (!isSquare(a) || !isSquare(b) || a.length !== b.length) return { max: Infinity, pose: null };
  const n = a.length, flatA = a.flat();
  let best: { max: number; pose: Rigid | null } = { max: Infinity, pose: null };
  for (const f of ORIENT) {
    const target: Point3[] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const [p, q] = f(i, j, n); target.push(b[p]![q]!); }
    const r = rigidFit(flatA, target);
    if (r.max < best.max) best = r;
  }
  return best;
}
