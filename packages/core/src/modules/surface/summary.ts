import type { CurvatureClass, CurveApi, Surface, Summary, Vec3 } from './types.ts';
import { area, curvature, normal } from './geometry.ts';
import { extrema, SingularNormalError } from './math.ts';

/** Exact swept-profile bounds; a positive-weight patch stays inside its control hull. */
export function bounds(s: Surface, curve: CurveApi): [Vec3, Vec3] {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  const include = (p: Vec3) => {
    for (const k of [0, 1, 2] as const) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  };
  if (s.kind === 'patch') {
    for (const row of s.control) for (const c of row) include([c[0], c[1], c[2]]);
  } else {
    const angles_rad = s.kind === 'revolve'
      ? extrema(0, s.sweep_deg * Math.PI / 180).map(t => t * s.sweep_deg * Math.PI / 180) : [];
    for (const seg of curve.segmentsOf(s.profile)) {
      const points = [seg.a, seg.b];
      if (seg.type === 'arc') for (const t of extrema(seg.start_rad, seg.sweep_rad)) {
        if (t > 0 && t < 1) points.push([seg.centre[0] + seg.radius_m * Math.cos(seg.start_rad + t * seg.sweep_rad),
          seg.centre[1] + seg.radius_m * Math.sin(seg.start_rad + t * seg.sweep_rad)]);
      }
      for (const [x_m, z_m] of points) {
        if (s.kind === 'extrude') { include([x_m, 0, z_m]); include([x_m, s.length_m, z_m]); }
        else for (const angle_rad of angles_rad) include([x_m * Math.cos(angle_rad), x_m * Math.sin(angle_rad), z_m]);
      }
    }
  }
  return [lo, hi];
}

export function summary(s: Surface, curve: CurveApi): Summary {
  const rank: Record<CurvatureClass, number> = { flat: 0, single: 1, double: 2 };
  let highest: CurvatureClass = 'flat', k_max_per_m = 0, singular_samples = 0;
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
    try { normal(s, i / 8, j / 8, curve); } catch (error) {
      if (!(error instanceof SingularNormalError)) throw error;
      singular_samples++;
      continue;
    }
    const c = curvature(s, i / 8, j / 8, curve);
    if (rank[c.class] > rank[highest]) highest = c.class;
    k_max_per_m = Math.max(k_max_per_m, c.k_max_per_m);
  }
  return { kind: s.kind, curvature: highest, area_m2: area(s, curve), singular_samples,
    min_radius_m: k_max_per_m === 0 ? Infinity : 1 / k_max_per_m, bounds_m: bounds(s, curve) };
}
