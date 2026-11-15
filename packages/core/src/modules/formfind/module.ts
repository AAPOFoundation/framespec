import { inputs, solve, solveGraph } from './solve.ts';
import { departure, deviation, fit } from './fit.ts';
import type { SplineApi } from './fit.ts';
import type { Inputs } from './types.ts';
import { fail } from './types.ts';
import { measure } from './measure.ts';

let surface: SplineApi;
function build(value: unknown, tolerance_m: number) {
  const s = inputs(value), net = solve(s);
  const maximum = s.grid.map(n => Math.max(4, n + 1)) as [number, number];
  // With one control per node in each direction the least-squares fit interpolates the net: the finest smooth surface the
  // nodes determine. Coarser patches must stay within tolerance of it between nodes as well as at them.
  const reference = fit(net.points, s.grid, maximum, surface);
  let fit_deviation_m = Infinity, departure_m = Infinity;
  // Above 8 a fine ladder keeps the patch as small as the fit allows: downstream sampling, panelling and scoring cost grows with its
  // control net. Nets that fitted at 4 or 8 before fs-fix15, at the nodes and between them, keep the same patch.
  for (const size of [4, 8, 10, 12, 16, 20, 24, 32, 40, 48, 62]) {
    const counts: [number, number] = [Math.min(size, maximum[0]), Math.min(size, maximum[1])];
    const final = counts.every((n, i) => n === maximum[i]), patch = final ? reference : fit(net.points, s.grid, counts, surface);
    // A coarser level stops scanning once it fails; the accepted and the final level are measured in full.
    fit_deviation_m = deviation(patch, net.points, s.grid, surface, final ? Infinity : tolerance_m);
    departure_m = fit_deviation_m <= tolerance_m && !final ? departure(patch, reference, surface, fit_deviation_m, tolerance_m) : fit_deviation_m;
    if (departure_m <= tolerance_m) {
      const measurements = measure(s, patch, fit_deviation_m, surface);
      return { surface: { ...s, control: patch.control, fit_deviation_m, q_scale: net.q_scale,
        max_equilibrium_residual_kn: net.max_equilibrium_residual_kn }, measurements };
    }
    if (final) break;
  }
  return fail('control', `fit deviation ${fit_deviation_m} m (between nodes ${departure_m} m) exceeds surface tolerance ${tolerance_m} m ` +
    `with one control point per net node`, 'use a coarser grid, or lower rise_m');
}
export const api = { build, solve, solveGraph, fit: (points: Parameters<typeof fit>[0], grid: Inputs['grid'], count: Inputs['grid']) => fit(points, grid, count, surface) };
export default { id: 'formfind', kind: 'surface-generator', version: 1, requires: ['surface'],
  init(get: (id: string) => { api: SplineApi }) { surface = get('surface').api; }, api, probes: {} };
