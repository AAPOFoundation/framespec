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

/** One node's closest point by Gauss-Newton with a bound-constrained active set: a parameter at 0 or 1 whose
 * gradient points out of the domain is held, so a node whose nearest surface point lies on the patch boundary
 * (a free edge that moves inward in plan) converges along that boundary instead of stalling. */
function project(patch: Patch, target: Point3, start: [number, number], api: SplineApi): number {
  let uv = start, error = distance(api.patchJet(patch, ...uv).p, target);
  for (let step = 0; step < 60 && error > 1e-13; step++) {
    const { p, du, dv } = api.patchJet(patch, ...uv), r = p.map((x, c) => x - target[c]!) as Point3;
    const uu = dot(du, du), vv = dot(dv, dv), cross = dot(du, dv), det = uu * vv - cross * cross;
    const ru = dot(du, r), rv = dot(dv, r);
    const heldU = (uv[0] <= 0 && ru > 0) || (uv[0] >= 1 && ru < 0), heldV = (uv[1] <= 0 && rv > 0) || (uv[1] >= 1 && rv < 0);
    const directions: [number, number][] = [];
    if (!heldU && !heldV && det > Number.EPSILON * uu * vv) directions.push([(vv * ru - cross * rv) / det, (uu * rv - cross * ru) / det]);
    if (!heldU && uu > 0) directions.push([ru / uu, 0]);
    if (!heldV && vv > 0) directions.push([0, rv / vv]);
    let moved = false;
    for (const delta of directions) {
      for (let fraction = 1; fraction >= 1 / 4096 && !moved; fraction /= 2) {
        const next: [number, number] = [clamp(uv[0] - fraction * delta[0]), clamp(uv[1] - fraction * delta[1])];
        const e = distance(api.patchJet(patch, ...next).p, target);
        if (e < error) { uv = next; error = e; moved = true; }
      }
      if (moved) break;
    }
    if (!moved) break;
  }
  return error;
}

type Seeds = { uv: [number, number]; p: Point3 }[];
const seeds = (patch: Patch, api: SplineApi): Seeds => {
  const nu = Math.max(4, 2 * (patch.control.length - 3)), nv = Math.max(4, 2 * (patch.control[0]!.length - 3)), out: Seeds = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const uv: [number, number] = [i / nu, j / nv];
    out.push({ uv, p: api.patchJet(patch, ...uv).p });
  }
  return out;
};
/** Distance from one point to the patch, as part of a running maximum: the projection from the parameter hint bounds it
 * from above, so the four nearest lattice seeds are projected only when that bound could raise the maximum. */
function nearest(patch: Patch, target: Point3, hint: [number, number], lattice: Seeds, api: SplineApi, maximum_m: number): number {
  let best = project(patch, target, hint, api);
  if (best <= maximum_m) return best;
  const near: { uv: [number, number]; error: number }[] = [];
  for (const { uv, p } of lattice) {
    const error = distance(p, target);
    if (near.length < 4 || error < near[3]!.error) { near.push({ uv, error }); near.sort((a, b) => a.error - b.error); near.length = Math.min(4, near.length); }
  }
  for (const start of near) best = Math.min(best, project(patch, target, start.uv, api));
  return best;
}

/** Largest distance from a net node to the patch (the recorded fit_deviation_m). With a finite `stop_m` the scan ends as soon as
 * the maximum passes it, returning a lower bound that only says the patch fails. */
export function deviation(patch: Patch, points: Point3[], grid: [number, number], api: SplineApi, stop_m = Infinity): number {
  const lattice = seeds(patch, api);
  let maximum_m = 0;
  for (const [k, target] of points.entries()) {
    const hint: [number, number] = [Math.floor(k / (grid[1] + 1)) / grid[0], k % (grid[1] + 1) / grid[1]];
    maximum_m = Math.max(maximum_m, nearest(patch, target, hint, lattice, api, maximum_m));
    if (maximum_m > stop_m) break;
  }
  return maximum_m;
}

/** Largest distance from the patch to the net's interpolating bicubic surface, sampled at least 32 times and eight times
 * per knot span of either surface in each direction. A coarse patch can pass through every node within tolerance yet
 * leave the net between nodes; this is the between-node half of the fit. */
export function departure(patch: Patch, reference: Patch, api: SplineApi, floor_m = 0, stop_m = Infinity): number {
  const spans = (s: Patch, axis: 0 | 1) => (axis === 0 ? s.control.length : s.control[0]!.length) - 3;
  const su = Math.max(32, 8 * spans(patch, 0), 8 * spans(reference, 0)), sv = Math.max(32, 8 * spans(patch, 1), 8 * spans(reference, 1));
  const lattice = seeds(reference, api);
  let maximum_m = floor_m;
  for (let i = 0; i <= su; i++) for (let j = 0; j <= sv; j++) {
    const uv: [number, number] = [i / su, j / sv], q = api.patchJet(patch, ...uv).p;
    // The reference point at the same parameters bounds the distance from above: skip when it cannot raise the maximum.
    if (distance(q, api.patchJet(reference, ...uv).p) <= maximum_m) continue;
    maximum_m = Math.max(maximum_m, nearest(reference, q, uv, lattice, api, maximum_m));
    if (maximum_m > stop_m) return maximum_m;
  }
  return maximum_m;
}
