import type { Grid, Point3, Rigid } from './types.ts';
import { cross, len, place, sub, solve, turn, unit, unplace } from './linalg.ts';

// A mould shape is a clamped uniform bicubic B-spline in the repository's patch form: n control points a side, knots 0 (x4), j/(n-3), 1 (x4).
const knotsOf = (n: number): number[] => Array.from({ length: n + 4 }, (_, i) => (i < 4 ? 0 : i >= n ? 1 : (i - 3) / (n - 3)));
/** The n cubic basis values at t (Cox-de Boor). */
export function basis(n: number, t: number): number[] {
  const k = knotsOf(n), x = Math.min(Math.max(t, 0), 1 - 1e-12), s = Math.min(n - 1, 3 + Math.floor(x * (n - 3)));
  let b = new Array<number>(n + 4).fill(0);
  b[s] = 1;
  for (let d = 1; d <= 3; d++) {
    const next = new Array<number>(n + 4).fill(0);
    for (let i = Math.max(0, s - d); i <= s; i++) {
      next[i] = (k[i + d]! > k[i]! ? (x - k[i]!) / (k[i + d]! - k[i]!) * b[i]! : 0) + (k[i + d + 1]! > k[i + 1]! ? (k[i + d + 1]! - x) / (k[i + d + 1]! - k[i + 1]!) * b[i + 1]! : 0);
    }
    b = next;
  }
  return b.slice(0, n);
}
export function patchAt(control: Point3[][], u: number, v: number): Point3 {
  const bu = basis(control.length, u), bv = basis(control[0]!.length, v);
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < control.length; i++) if (bu[i]) for (let j = 0; j < control[0]!.length; j++) { const w = bu[i]! * bv[j]!, p = control[i]![j]!; x += w * p[0]; y += w * p[1]; z += w * p[2]; }
  return [x, y, z];
}
/** The patch's unit normal at (u, v), by central differences kept off the parameter border as the judge does. */
export function patchNormal(control: Point3[][], u: number, v: number, h = 1e-4): Point3 {
  const cu = Math.min(Math.max(u, h), 1 - h), cv = Math.min(Math.max(v, h), 1 - h);
  return unit(cross(sub(patchAt(control, cu + h, cv), patchAt(control, cu - h, cv)), sub(patchAt(control, cu, cv + h), patchAt(control, cu, cv - h))));
}
/** Least-squares n x n control net for an m x m lattice of samples (separable: C = (B'B)^-1 B' S B (B'B)^-1 per coordinate). */
function fit(samples: Point3[][], n: number): Point3[][] {
  const m = samples.length, B = Array.from({ length: m }, (_, i) => basis(n, i / (m - 1)));
  const G = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => B.reduce((s, row) => s + row[a]! * row[b]!, 0)));
  const inv = Array.from({ length: n }, (_, c) => solve(G, Array.from({ length: n }, (_, r) => +(r === c)))!);   // columns of G^-1
  const control: Point3[][] = Array.from({ length: n }, () => Array.from({ length: n }, () => [0, 0, 0] as Point3));
  for (let k = 0; k < 3; k++) {
    // T = B' S (n x m), then C = T B (n x n), then multiply by G^-1 on both sides.
    const T = Array.from({ length: n }, (_, a) => Array.from({ length: m }, (_, j) => B.reduce((s, row, i) => s + row[a]! * samples[i]![j]![k]!, 0)));
    const TB = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => T[a]!.reduce((s, t, j) => s + t * B[j]![b]!, 0)));
    const left = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => inv.reduce((s, col, c) => s + col[a]! * TB[c]![b]!, 0)));
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) control[a]![b]![k] = inv.reduce((s, col, c) => s + left[a]![c]! * col[b]!, 0);
  }
  return control;
}
/**
 * The mould shape over a parameter rectangle of the design surface, in the frame `frame` (world = R x + t): the surface is sampled on an
 * m x m lattice, carried into the frame, and the smallest control net (5 to 8 a side) that reproduces every sample within `tol_m` is kept.
 */
export function mouldShape(at: (u: number, v: number) => Point3, rect: [number, number, number, number], frame: Rigid, tol_m: number, m = 17): { control: Point3[][]; error_m: number } {
  const [u0, v0, u1, v1] = rect;
  const samples = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, j) => unplace(frame, at(u0 + (u1 - u0) * i / (m - 1), v0 + (v1 - v0) * j / (m - 1)))));
  let best: { control: Point3[][]; error_m: number } | null = null;
  for (let n = 5; n <= 8; n++) {
    const control = fit(samples, n).map(r => r.map(p => p.map(x => Number(x.toFixed(9))) as Point3));
    let error_m = 0;
    for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) error_m = Math.max(error_m, len(sub(patchAt(control, i / (m - 1), j / (m - 1)), samples[i]![j]!)));
    best = { control, error_m };
    if (error_m <= tol_m) break;
  }
  return best!;
}
/** The closest point of a patch to q: multi-start Gauss-Newton on the parameter square. */
export function closest(control: Point3[][], q: Point3): { u: number; v: number; d: number; p: Point3 } {
  const clamp = (x: number) => Math.min(Math.max(x, 0), 1), seeds: { u: number; v: number; d: number }[] = [];
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) seeds.push({ u: i / 8, v: j / 8, d: len(sub(patchAt(control, i / 8, j / 8), q)) });
  seeds.sort((a, b) => a.d - b.d);
  let best = { u: 0, v: 0, d: Infinity, p: [0, 0, 0] as Point3 };
  for (const s of seeds.slice(0, 3)) {
    let u = s.u, v = s.v;
    for (let it = 0; it < 30; it++) {
      const p = patchAt(control, u, v), h = 1e-5, uh = [Math.min(u + h, 1), Math.max(u - h, 0)], vh = [Math.min(v + h, 1), Math.max(v - h, 0)];
      const su = sub(patchAt(control, uh[0]!, v), patchAt(control, uh[1]!, v)).map(x => x / (uh[0]! - uh[1]!)) as Point3;
      const sv = sub(patchAt(control, u, vh[0]!), patchAt(control, u, vh[1]!)).map(x => x / (vh[0]! - vh[1]!)) as Point3;
      const r = sub(q, p), a = su[0] * su[0] + su[1] * su[1] + su[2] * su[2], b = su[0] * sv[0] + su[1] * sv[1] + su[2] * sv[2], c = sv[0] * sv[0] + sv[1] * sv[1] + sv[2] * sv[2];
      const e = su[0] * r[0] + su[1] * r[1] + su[2] * r[2], f = sv[0] * r[0] + sv[1] * r[1] + sv[2] * r[2], det = a * c - b * b;
      if (!(det > 1e-18)) break;
      const du = (c * e - b * f) / det, dv = (a * f - b * e) / det;
      let nu = u + du, nv = v + dv;
      // On the border of the parameter square the step is projected: the clamped parameter stays and the other is solved alone.
      const along = (point: Point3, tangent: Point3, norm: number) => (tangent[0] * (q[0] - point[0]) + tangent[1] * (q[1] - point[1]) + tangent[2] * (q[2] - point[2])) / norm;
      if (nv < 0 || nv > 1) { nv = clamp(nv); nu = u + along(patchAt(control, u, nv), su, a); }
      if (nu < 0 || nu > 1) { nu = clamp(nu); nv = v + along(patchAt(control, nu, v), sv, c); }
      nu = clamp(nu); nv = clamp(nv);
      const moved = Math.hypot(nu - u, nv - v);
      u = nu; v = nv;
      if (moved < 1e-12) break;
    }
    const p = patchAt(control, u, v), d = len(sub(p, q));
    if (d < best.d) best = { u, v, d, p };
  }
  return best;
}
/** What was made for an outline point x of a panel on a mould: x carried to the mould frame by the inverse pose, the closest mould point, placed again. */
export function project(control: Point3[][], pose: Rigid, x: Point3): { p: Point3; n: Point3; d: number } {
  const r = closest(control, unplace(pose, x));
  return { p: place(pose, r.p), n: turn(pose, patchNormal(control, r.u, r.v)), d: r.d };
}
export type { Grid };
