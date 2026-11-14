import { inputs, solve, solveGraph } from './solve.ts';
import { deviation, fit } from './fit.ts';
import type { SplineApi } from './fit.ts';
import type { Inputs } from './types.ts';
import { fail } from './types.ts';
import { measure } from './measure.ts';

let surface: SplineApi;
function build(value: unknown, tolerance_m: number) {
  const s = inputs(value), net = solve(s);
  const maximum = s.grid.map(n => Math.max(4, n + 1));
  let fit_deviation_m = Infinity;
  for (const size of [4, 8, 16, 32, 62]) {
    const counts: [number, number] = [Math.min(size, maximum[0]!), Math.min(size, maximum[1]!)];
    const patch = fit(net.points, s.grid, counts, surface);
    fit_deviation_m = deviation(patch, net.points, s.grid, surface);
    if (fit_deviation_m <= tolerance_m) {
      const measurements = measure(s, patch, fit_deviation_m, surface);
      return { surface: { ...s, control: patch.control, fit_deviation_m, q_scale: net.q_scale,
        max_equilibrium_residual_kn: net.max_equilibrium_residual_kn }, measurements };
    }
    if (counts.every((n, i) => n === maximum[i])) break;
  }
  return fail('control', `fit deviation ${fit_deviation_m} m exceeds surface tolerance ${tolerance_m} m`,
    'use a finer control net (automatic refinement exhausted), a coarser grid, or lower rise_m');
}
export const api = { build, solve, solveGraph, fit: (points: Parameters<typeof fit>[0], grid: Inputs['grid'], count: Inputs['grid']) => fit(points, grid, count, surface) };
export default { id: 'formfind', kind: 'surface-generator', version: 1, requires: ['surface'],
  init(get: (id: string) => { api: SplineApi }) { surface = get('surface').api; }, api, probes: {} };
