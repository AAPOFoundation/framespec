import type { Grid, Point3 } from './types.ts';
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
 * Largest |Gaussian curvature| at the interior grid points: in the tangent frame at each point fit z = a x^2 + b x y + c y^2 + d x + e y
 * to its eight neighbours by least squares, then K = (4ac - b^2) / (1 + d^2 + e^2)^2. Infinity when a fit is singular.
 */
export function gridGauss(g: Grid): number {
  let worst = 0;
  for (let i = 1; i < g.length - 1; i++) for (let j = 1; j < g.length - 1; j++) {
    const c = g[i]![j]!, n = unit(cross(sub(g[i + 1]![j]!, g[i - 1]![j]!), sub(g[i]![j + 1]!, g[i]![j - 1]!))), du = sub(g[i + 1]![j]!, g[i - 1]![j]!);
    const e1 = unit(sub(du, mul(n, dot(du, n)))), e2 = cross(n, e1), M = Array.from({ length: 5 }, () => new Array<number>(5).fill(0)), b = new Array<number>(5).fill(0);
    for (const [di, dj] of [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]] as const) {
      const q = sub(g[i + di]![j + dj]!, c), x = dot(q, e1), y = dot(q, e2), z = dot(q, n), row = [x * x, x * y, y * y, x, y];
      for (let r = 0; r < 5; r++) { b[r]! += row[r]! * z; for (let k = 0; k < 5; k++) M[r]![k]! += row[r]! * row[k]!; }
    }
    const s = solve(M, b);
    if (!s) return Infinity;
    worst = Math.max(worst, Math.abs((4 * s[0]! * s[2]! - s[1]! ** 2) / (1 + s[3]! ** 2 + s[4]! ** 2) ** 2));
  }
  return worst;
}
/** Membrane strain a flat sheet needs to take this shape: |K| r^2 / 6, r half the longer corner diagonal (Bertrand-Diguet-Puiseux). */
export function strainOf(g: Grid): number {
  const n = g.length - 1, r = Math.max(len(sub(g[n]![n]!, g[0]![0]!)), len(sub(g[n]![0]!, g[0]![n]!))) / 2;
  return gridGauss(g) * r * r / 6;
}
/** Largest departure from the best-fit plane, and the largest angle between a local normal and that plane's normal (degrees). */
export function flatness(g: Grid): { off: number; wall: number } {
  const pts = g.flat(), pl = planeOf(pts);
  let off = 0, wall = 0;
  for (const p of pts) off = Math.max(off, Math.abs(dot(sub(p, pl.c), pl.n)));
  for (let i = 0; i < g.length; i++) for (let j = 0; j < g.length; j++) wall = Math.max(wall, Math.acos(Math.min(1, Math.abs(dot(gridNormal(g, i, j), pl.n)))) * 180 / Math.PI);
  return { off, wall };
}
export type Envelope = { length_m: number; width_m: number; depth_m: number; allowance_m: number };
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
