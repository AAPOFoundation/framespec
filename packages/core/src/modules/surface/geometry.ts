import type { Curvature, CurveApi, Surface, Vec3 } from './types.ts';
import { classify, cross, fault, parameter, patchCurvature, unit } from './math.ts';
import { patchArea, patchJet } from './patch.ts';

export function point(s: Surface, u: number, v: number, curve: CurveApi): Vec3 {
  parameter(u, 'u');
  parameter(v, 'v');
  if (s.kind === 'patch') return patchJet(s, u, v).p;
  const p = curve.pointAt(s.profile, u);
  if (s.kind === 'extrude') return [p.x, v * s.length_m, p.z];
  const angle_rad = v * s.sweep_deg * Math.PI / 180;
  return [p.x * Math.cos(angle_rad), p.x * Math.sin(angle_rad), p.z];
}

export function normal(s: Surface, u: number, v: number, curve: CurveApi): Vec3 {
  parameter(u, 'u');
  parameter(v, 'v');
  if (s.kind === 'patch') {
    const j = patchJet(s, u, v);
    return unit(cross(j.du, j.dv));
  }
  const p = curve.pointAt(s.profile, u);
  if (s.kind === 'extrude') return unit([-p.tz, 0, p.tx]);
  if (p.x === 0 && Math.abs(p.tz) > 1e-12) {
    fault('normal', 'non-smooth point on the rotation axis', 'use x > 0 or a profile perpendicular to the axis');
  }
  const angle_rad = v * s.sweep_deg * Math.PI / 180;
  return unit([-p.tz * Math.cos(angle_rad), -p.tz * Math.sin(angle_rad), p.tx]);
}

export function curvature(s: Surface, u: number, v: number, curve: CurveApi): Curvature {
  parameter(u, 'u');
  parameter(v, 'v');
  if (s.kind === 'patch') return patchCurvature(patchJet(s, u, v));
  const p = curve.pointAt(s.profile, u), meridian_per_m = p.radius_m === null ? 0 : 1 / p.radius_m;
  if (s.kind === 'extrude') return classify(0, meridian_per_m);
  // For an arc, the radial normal pointing away from its centre is sign(sweep)*tz.
  // The sign is essential: an inner torus has negative Gaussian curvature.
  const segments = curve.segmentsOf(s.profile);
  let distance_m = u * curve.lengthOf(s.profile), seg = segments[segments.length - 1]!;
  for (const candidate of segments) {
    seg = candidate;
    if (distance_m <= seg.length_m) break;
    distance_m -= seg.length_m;
  }
  let parallel_per_m: number;
  if (p.x === 0) {
    if (Math.abs(p.tz) > 1e-12) fault('curvature', 'non-smooth axis point', 'use x > 0 or a smooth sphere pole');
    // Removable singularity at a sphere pole or the centre of a planar disk.
    parallel_per_m = meridian_per_m;
  } else {
    parallel_per_m = seg.type === 'arc' ? Math.sign(seg.sweep_rad) * p.tz / p.x : p.tz / p.x;
  }
  return classify(meridian_per_m * parallel_per_m, Math.max(meridian_per_m, Math.abs(parallel_per_m)));
}

export function area(s: Surface, curve: CurveApi): number {
  if (s.kind === 'patch') return patchArea(s);
  if (s.kind === 'extrude') return curve.lengthOf(s.profile) * s.length_m;
  let integral_m2 = 0;
  for (const seg of curve.segmentsOf(s.profile)) {
    let meanRadius_m: number;
    if (seg.type === 'line') meanRadius_m = (seg.a[0] + seg.b[0]) / 2;
    else {
      // Integral of x ds = length * (cx + r*cos(mid)*sinc(half sweep)).
      const half_rad = seg.sweep_rad / 2;
      const sinc = Math.sin(half_rad) / half_rad;
      // Rewrite around the endpoint mean to avoid cx + r cancellation on shallow arcs.
      const correction = Math.abs(half_rad) < 1e-3 ? half_rad ** 2 / 3 - half_rad ** 4 / 30 : sinc - Math.cos(half_rad);
      meanRadius_m = (seg.a[0] + seg.b[0]) / 2 + seg.radius_m * Math.cos(seg.start_rad + half_rad) * correction;
    }
    integral_m2 += seg.length_m * meanRadius_m;
  }
  return s.sweep_deg * Math.PI / 180 * integral_m2;
}

export function isoLine(s: Surface, dir: 'u' | 'v', t: number, samples: number, curve: CurveApi): Vec3[] {
  if (dir !== 'u' && dir !== 'v') fault('dir', 'unknown direction', 'use u or v');
  parameter(t, 't');
  if (!Number.isSafeInteger(samples) || samples < 2) fault('samples', 'not a sample count', 'use an integer >= 2');
  return Array.from({ length: samples }, (_, i) => dir === 'u' ? point(s, i / (samples - 1), t, curve) : point(s, t, i / (samples - 1), curve));
}
