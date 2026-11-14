import type { Point3 } from '../../model.ts';
import type { Inputs } from './types.ts';
import type { Patch, SplineApi } from './fit.ts';

export function measure(s: Inputs, patch: Patch, fit_deviation_m: number, api: SplineApi) {
  const nu = Math.max(24, 8 * (patch.control.length - 3)), nv = Math.max(24, 8 * (patch.control[0]!.length - 3));
  const candidates: { uv: [number, number]; p: Point3 }[] = [];
  const lo: Point3 = [Infinity, Infinity, Infinity], hi: Point3 = [-Infinity, -Infinity, -Infinity];
  let maximum_per_m = 0, singular_samples = 0;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const uv: [number, number] = [i / nu, j / nv], jet = api.patchJet(patch, ...uv);
    candidates.push({ uv, p: jet.p });
    for (const c of [0, 1, 2] as const) { lo[c] = Math.min(lo[c], jet.p[c]); hi[c] = Math.max(hi[c], jet.p[c]); }
    try { maximum_per_m = Math.max(maximum_per_m, api.patchCurvature(jet, 1).k_max_per_m); } catch { singular_samples++; }
  }
  const extrema = (sign: number) => {
    candidates.sort((a, b) => sign * (b.p[2] - a.p[2]));
    let best = candidates[0]!.p;
    for (const candidate of candidates.slice(0, 8)) {
      let uv = candidate.uv, p = candidate.p;
      for (let h = 1 / Math.min(nu, nv); h > 1e-9; h /= 2) for (let repeat = 0; repeat < 8; repeat++) {
        let next = uv, point = p;
        for (const a of [-h, 0, h]) for (const b of [-h, 0, h]) {
          const at: [number, number] = [Math.max(0, Math.min(1, uv[0] + a)), Math.max(0, Math.min(1, uv[1] + b))];
          const sample = api.patchJet(patch, ...at).p;
          if (sign * sample[2] > sign * point[2]) { next = at; point = sample; }
        }
        if (point === p) break;
        uv = next; p = point;
      }
      if (sign * p[2] > sign * best[2]) best = p;
    }
    return best;
  };
  const lowest_point_m = extrema(-1), highest_point_m = extrema(1);
  lo[2] = lowest_point_m[2]; hi[2] = highest_point_m[2];
  const free_edge_sag_m: Record<string, number> = {};
  for (const edge of ['u0', 'u1', 'v0', 'v1'] as const) if (!s.supports.edges.includes(edge)) {
    const at = (t: number): Point3 => api.patchJet(patch, ...(edge[0] === 'u' ? [Number(edge[1]), t] : [t, Number(edge[1])]) as [number, number]).p;
    const a = at(0), b = at(1), samples = edge[0] === 'u' ? nv : nu;
    let sag_m = 0;
    for (let k = 0; k <= samples; k++) {
      const t = k / samples;
      sag_m = Math.max(sag_m, Math.abs(at(t)[2] - ((1 - t) * a[2] + t * b[2])));
    }
    free_edge_sag_m[edge] = sag_m;
  }
  return { plan_size_m: s.plan.size_m, bounds_m: [lo, hi], lowest_point_m, highest_point_m,
    rise_m: hi[2] - lo[2], min_radius_m: maximum_per_m > 0 ? 1 / maximum_per_m : null,
    free_edge_sag_m, fit_deviation_m, singular_samples,
    sampling: '8 samples per knot span (minimum 24); height extrema refined; edge sag is vertical distance to endpoint chord' };
}
