import type { Grid, Point3 } from './types.ts';
import type { Envelope } from './limits.ts';
import { add, cross, dot, len, mul, planeOf, solve, sub, unit } from './linalg.ts';

/** Unit normal of a grid at (i, j) from second-order differences (central inside, one-sided on the border). */
export function gridNormal(g: Grid, i: number, j: number): Point3 {
  const n = g.length, d = (k: number, along: boolean): Point3 => {
    const P = (s: number) => (along ? g[s]![j]! : g[i]![s]!);
    return k === 0 ? mul(add(sub(mul(P(1), 4), mul(P(0), 3)), mul(P(2), -1)), 0.5) : k === n - 1 ? mul(add(sub(mul(P(k), 3), mul(P(k - 1), 4)), P(k - 2)), 0.5) : mul(sub(P(k + 1), P(k - 1)), 0.5);
  };
  return unit(cross(d(i, true), d(j, false)));
}
/**
 * Largest |Gaussian curvature| K and largest |principal curvature| kappa at the interior grid points: in the tangent frame at each point fit
 * z = a x^2 + b x y + c y^2 + d x + e y to its eight neighbours by least squares, then K = (4ac - b^2) / (1 + d^2 + e^2)^2 and kappa are the
 * eigenvalues of I^-1 II (I the first fundamental form of the fit at the point, II its second, [[2a, b], [b, 2c]] / sqrt(1 + d^2 + e^2)).
 * Both are Infinity when a fit is singular.
 */
export function gridCurvature(g: Grid): { gauss: number; kappa: number } {
  let gauss = 0, kappa = 0;
  for (let i = 1; i < g.length - 1; i++) for (let j = 1; j < g.length - 1; j++) {
    const c = g[i]![j]!, n = unit(cross(sub(g[i + 1]![j]!, g[i - 1]![j]!), sub(g[i]![j + 1]!, g[i]![j - 1]!))), du = sub(g[i + 1]![j]!, g[i - 1]![j]!);
    const e1 = unit(sub(du, mul(n, dot(du, n)))), e2 = cross(n, e1), M = Array.from({ length: 5 }, () => new Array<number>(5).fill(0)), b = new Array<number>(5).fill(0);
    for (const [di, dj] of [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]] as const) {
      const q = sub(g[i + di]![j + dj]!, c), x = dot(q, e1), y = dot(q, e2), z = dot(q, n), row = [x * x, x * y, y * y, x, y];
      for (let r = 0; r < 5; r++) { b[r]! += row[r]! * z; for (let k = 0; k < 5; k++) M[r]![k]! += row[r]! * row[k]!; }
    }
    const s = solve(M, b);
    if (!s) return { gauss: Infinity, kappa: Infinity };
    const [a, bb, cc, d, e] = s as [number, number, number, number, number], w = Math.sqrt(1 + d * d + e * e), E = 1 + d * d, F = d * e, G = 1 + e * e, detI = E * G - F * F;
    const L = 2 * a / w, Mm = bb / w, N = 2 * cc / w, mean = (G * L - 2 * F * Mm + E * N) / detI / 2, K = (L * N - Mm * Mm) / detI;
    gauss = Math.max(gauss, Math.abs((4 * a * cc - bb ** 2) / (1 + d ** 2 + e ** 2) ** 2));
    kappa = Math.max(kappa, Math.abs(mean) + Math.sqrt(Math.max(0, mean * mean - K)));
  }
  return { gauss, kappa };
}
export type Curvatures = { gauss: number; kappa: number };
/** Half the longer corner diagonal of a grid: the r of the membrane strain |K| r^2 / 6. */
const halfDiagonal = (g: Grid): number => { const n = g.length - 1; return Math.max(len(sub(g[n]![n]!, g[0]![0]!)), len(sub(g[n]![0]!, g[0]![n]!))) / 2; };
/**
 * Largest |Gaussian curvature| and largest |principal curvature| of the design surface over a panel's parameter rectangle, border included
 * (fs-fix13, review s11 finding 1): `curvature` is the surface's own analytic curvature, read on a 17 x 17 lattice (steps 16), equally
 * spaced in parameter, corners and edges among them. The grid fit above reads only the interior nodes and so missed a bend that is tightest
 * on the border (R 0.69 m on a panel whose interior fit gave R 0.81 m). Null when no sampled point has a finite curvature.
 */
export function surfaceCurvature(curvature: (u: number, v: number) => { gauss_per_m2: number; k_max_per_m: number }, uv: [number, number, number, number], steps = 16): Curvatures | null {
  let gauss = 0, kappa = 0, any = false;
  for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) {
    let c: { gauss_per_m2: number; k_max_per_m: number };
    try { c = curvature(uv[0] + (uv[2] - uv[0]) * i / steps, uv[1] + (uv[3] - uv[1]) * j / steps); } catch { continue; }
    if (!Number.isFinite(c.gauss_per_m2) || !Number.isFinite(c.k_max_per_m)) continue;
    any = true; gauss = Math.max(gauss, Math.abs(c.gauss_per_m2)); kappa = Math.max(kappa, c.k_max_per_m);
  }
  return any ? { gauss, kappa } : null;
}
/**
 * Membrane strain a flat sheet needs to take this shape: |K| r^2 / 6, r half the longer corner diagonal (Bertrand-Diguet-Puiseux). K is the
 * largest Gaussian curvature over the panel when `over` gives it, else the grid fit's.
 */
export const strainOf = (g: Grid, over?: Curvatures | null): number => (over ?? gridCurvature(g)).gauss * halfDiagonal(g) ** 2 / 6;
/**
 * Bending strain a sheet of thickness s (m) takes where the surface bends with principal curvature kappa: s kappa / 2, the strain of its
 * faces (the cylinder's s / 2R at kappa = 1 / R). The outer face of a cold-bent double panel carries this plus its membrane strain.
 */
export const gridBendStrain = (g: Grid, thickness_m: number, over?: Curvatures | null): number => thickness_m * (over ?? gridCurvature(g)).kappa / 2;
/** Largest departure from the best-fit plane, and the largest angle between a local normal and that plane's normal (degrees). */
export function flatness(g: Grid): { off: number; wall: number } {
  const pts = g.flat(), pl = planeOf(pts);
  let off = 0, wall = 0;
  for (const p of pts) off = Math.max(off, Math.abs(dot(sub(p, pl.c), pl.n)));
  for (let i = 0; i < g.length; i++) for (let j = 0; j < g.length; j++) wall = Math.max(wall, Math.acos(Math.min(1, Math.abs(dot(gridNormal(g, i, j), pl.n)))) * 180 / Math.PI);
  return { off, wall };
}
/** The least envelope ratio over in-plane box orientations every 5 degrees: [length + 2a, width + 2a, depth] against the machine's (both longest first). */
export function envelopeRatio(g: Grid, env: Envelope): number {
  const pts = g.flat(), pl = planeOf(pts), heights = pts.map(p => dot(sub(p, pl.c), pl.n)), depth = Math.max(...heights) - Math.min(...heights);
  const [EL, EW] = [env.length_m, env.width_m].sort((x, y) => y - x) as [number, number], allow = 2 * env.allowance_m;
  let best = Infinity;
  for (let deg = 0; deg < 90; deg += 5) {
    const t = deg * Math.PI / 180, a = add(mul(pl.e1, Math.cos(t)), mul(pl.e2, Math.sin(t))), b = cross(pl.n, a);
    const span = (axis: Point3) => { const s = pts.map(p => dot(sub(p, pl.c), axis)); return Math.max(...s) - Math.min(...s); };
    const [L, W] = [span(a), span(b)].sort((x, y) => y - x) as [number, number];
    best = Math.min(best, Math.max((L + allow) / EL, (W + allow) / EW, depth / env.depth_m));
  }
  return best;
}
/** Bending strain of a sheet of thickness s (m) bent to radius R (m): s / 2R, the strain of its faces; 0 for a flat sheet. */
export const bendStrain = (thickness_m: number, radius_m: number): number => (Number.isFinite(radius_m) && radius_m > 0 ? thickness_m / (2 * radius_m) : 0);
/**
 * A flat, cylinder or cone piece, which carries corners and no grid: its tightest radius (a cylinder's radius_m; a cone's tightest ring
 * radius from its corners, or small ring radius x slant / rise for a cone with unequal rings), the sagitta of its longest chord at that
 * radius, and how far it stands off its best-fit plane (the corners' distance, or the sagitta for a curved kind). Read as the judge reads it.
 */
export function plainPiece(p: { kind: string; corners: Point3[]; radius_m?: number }): { radius: number; off: number; sagitta: number; box: Grid } {
  const c = p.corners, pl = planeOf(c), corner = Math.max(...c.map(x => Math.abs(dot(sub(x, pl.c), pl.n))));
  let radius = Infinity;
  if (p.kind === 'cylinder') radius = p.radius_m ?? Infinity;
  else if (p.kind === 'cone') {
    const rA = Math.hypot(c[0]![0], c[0]![1]), rB = Math.hypot(c[3]![0], c[3]![1]), slant = len(sub(c[0]!, c[3]!)), rise = Math.abs(c[3]![2] - c[0]![2]);
    radius = Math.abs(rA - rB) < 1e-9 ? rA : rise > 1e-9 ? Math.min(rA, rB) * slant / rise : Infinity;
  }
  const chord = Math.max(len(sub(c[0]!, c[1]!)), len(sub(c[3]!, c[2]!))), sagitta = Number.isFinite(radius) ? radius - Math.sqrt(Math.max(0, radius * radius - chord * chord / 4)) : 0;
  return { radius, off: Math.max(corner, p.kind === 'flat' ? 0 : sagitta), sagitta, box: [[c[0]!, c[1]!], [c[3]!, c[2]!]] };
}
