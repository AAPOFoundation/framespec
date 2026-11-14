import type { Point3 } from '../../model.ts';
import { fail } from './types.ts';

export type Patch = { kind: 'patch'; control: Point3[][] };
type Jet = { p: Point3; du: Point3; dv: Point3; duu: Point3; duv: Point3; dvv: Point3 };
export type SplineApi = {
  basis(count: number, t: number): { value: number[] };
  patchJet(s: Patch, u: number, v: number): Jet;
  patchCurvature(jet: Jet, sign: number): { k_max_per_m: number };
};

/** Householder QR solves least squares without squaring the condition number. */
function leastSquares(matrix: number[][], rhs: number[][]): number[][] {
  const a = matrix.map(r => [...r]), b = rhs.map(r => [...r]);
  const rows = a.length, cols = a[0]!.length, channels = b[0]!.length;
  for (let k = 0; k < cols; k++) {
    const v = a.slice(k).map(row => row[k]!);
    const length = Math.hypot(...v), alpha = v[0]! >= 0 ? -length : length;
    v[0] -= alpha;
    const norm = Math.hypot(...v);
    if (!(norm > 1e-14)) fail('control', 'singular spline fit', 'use a coarser grid or a finer control net');
    for (let i = 0; i < v.length; i++) v[i] /= norm;
    for (const [target, count] of [[a, cols], [b, channels]] as const) {
      for (let j = target === a ? k : 0; j < count; j++) {
        let dot = 0;
        for (let i = k; i < rows; i++) dot += v[i - k]! * target[i]![j]!;
        for (let i = k; i < rows; i++) target[i]![j] -= 2 * v[i - k]! * dot;
      }
    }
  }
  const out = Array.from({ length: cols }, () => Array<number>(channels).fill(0));
  for (let i = cols - 1; i >= 0; i--) for (let c = 0; c < channels; c++) {
    let value = b[i]![c]!;
    for (let j = i + 1; j < cols; j++) value -= a[i]![j]! * out[j]![c]!;
    out[i]![c] = value / a[i]![i]!;
  }
  return out;
}

function fitDirection(rows: Point3[][], count: number, api: SplineApi): Point3[][] {
  // At the minimum two-cell grid, degree-elevate its quadratic interpolant to a cubic.
  const samples = rows.length === 3 ? Array.from({ length: 4 }, (_, k) => {
    const t = k / 3, weights = [2 * (t - 0.5) * (t - 1), 4 * t * (1 - t), 2 * t * (t - 0.5)];
    return rows[0]!.map((_, j) => [0, 1, 2].map(c => rows.reduce((n, row, i) => n + weights[i]! * row[j]![c]!, 0)) as Point3);
  }) : rows;
  const matrix = samples.map((_, i) => api.basis(count, i / (samples.length - 1)).value);
  return leastSquares(matrix, samples.map(row => row.flat())).map(row =>
    Array.from({ length: row.length / 3 }, (_, i) => row.slice(i * 3, i * 3 + 3) as Point3));
}
const transpose = (rows: Point3[][]) => rows[0]!.map((_, j) => rows.map(row => row[j]!));
export function fit(points: Point3[], grid: [number, number], count: [number, number], api: SplineApi): Patch {
  const rows = Array.from({ length: grid[0] + 1 }, (_, i) => points.slice(i * (grid[1] + 1), (i + 1) * (grid[1] + 1)));
  return { kind: 'patch', control: transpose(fitDirection(transpose(fitDirection(rows, count[0], api)), count[1], api)) };
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const distance = (a: Point3, b: Point3) => Math.hypot(...a.map((x, i) => x - b[i]!));
const dot = (a: Point3, b: Point3) => a.reduce((sum, x, i) => sum + x * b[i]!, 0);

/** Closest-point projection, with independent coarse starts and analytic patch tangents. */
export function deviation(patch: Patch, points: Point3[], grid: [number, number], api: SplineApi): number {
  const lattice = Array.from({ length: 25 }, (_, k): [number, number] => [Math.floor(k / 5) / 4, k % 5 / 4]);
  const positions = lattice.map(uv => api.patchJet(patch, ...uv).p);
  let maximum_m = 0;
  for (const [k, target] of points.entries()) {
    const hint: [number, number] = [Math.floor(k / (grid[1] + 1)) / grid[0], k % (grid[1] + 1) / grid[1]];
    const starts = [{ uv: hint, error: distance(api.patchJet(patch, ...hint).p, target) },
      ...lattice.map((uv, i) => ({ uv, error: distance(positions[i]!, target) }))].sort((a, b) => a.error - b.error).slice(0, 4);
    let best = Infinity;
    for (const start of starts) {
      let uv = start.uv, error = start.error;
      for (let step = 0; step < 50 && error > 1e-13; step++) {
        const { p, du, dv } = api.patchJet(patch, ...uv), r = p.map((x, c) => x - target[c]!) as Point3;
        const uu = dot(du, du), vv = dot(dv, dv), cross = dot(du, dv), det = uu * vv - cross * cross;
        if (!(det > Number.EPSILON * uu * vv)) break;
        const ru = dot(du, r), rv = dot(dv, r);
        const delta = [(vv * ru - cross * rv) / det, (uu * rv - cross * ru) / det];
        let moved = false;
        for (let fraction = 1; fraction >= 1 / 4096; fraction /= 2) {
          const next: [number, number] = [clamp(uv[0] - fraction * delta[0]!), clamp(uv[1] - fraction * delta[1]!)];
          const e = distance(api.patchJet(patch, ...next).p, target);
          if (e < error) { uv = next; error = e; moved = true; break; }
        }
        if (!moved) break;
      }
      best = Math.min(best, error);
    }
    maximum_m = Math.max(maximum_m, best);
  }
  return maximum_m;
}
