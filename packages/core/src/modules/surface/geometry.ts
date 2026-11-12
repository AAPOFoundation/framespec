import type { Curvature, CurveApi, Profile, Surface, Vec3 } from './types.ts';
import { classify, cross, fault, parameter, patchCurvature, singular, unit } from './math.ts';
import { patchArea, patchJet } from './patch.ts';
import { exteriorSign } from './orientation.ts';

/** Incoming segment at joints; never walk beyond the last segment on rounding. */
function segmentAt(profile: Profile, u: number, curve: CurveApi) {
  const segments = curve.segmentsOf(profile);
  let distance_m = u * segments.reduce((sum, seg) => sum + seg.length_m, 0);
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (i === segments.length - 1 || distance_m <= seg.length_m) return seg;
    distance_m -= seg.length_m;
  }
  throw new Error('surface.profile: no segments; supply at least one line or arc');
}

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
  const sign = exteriorSign(s, curve);
  const orient = (n: Vec3): Vec3 => unit(n).map(x => sign * x) as Vec3;
  if (s.kind === 'patch') {
    const j = patchJet(s, u, v);
    return orient(cross(j.du, j.dv));
  }
  const p = curve.pointAt(s.profile, u);
  if (s.kind === 'extrude') return orient([-p.tz, 0, p.tx]);
  if (p.x === 0 && Math.abs(p.tz) > 1e-12) {
    singular('non-smooth point on the rotation axis');
  }
  const angle_rad = v * s.sweep_deg * Math.PI / 180;
  return orient([-p.tz * Math.cos(angle_rad), -p.tz * Math.sin(angle_rad), p.tx]);
}

export function curvature(s: Surface, u: number, v: number, curve: CurveApi): Curvature {
  parameter(u, 'u');
  parameter(v, 'v');
  const sign = exteriorSign(s, curve);
  if (s.kind === 'patch') return patchCurvature(patchJet(s, u, v), sign);
  const p = curve.pointAt(s.profile, u), seg = segmentAt(s.profile, u, curve);
  const meridian_per_m = seg.type === 'line' ? 0 : sign * Math.sign(seg.sweep_rad) / seg.radius_m;
  if (s.kind === 'extrude') return classify(0, meridian_per_m);
  let parallel_per_m: number;
  if (p.x === 0) {
    if (Math.abs(p.tz) > 1e-12) {
      if (seg.type === 'line') return classify(0, sign * Math.sign(p.tz) * Infinity);
      fault('curvature', 'non-smooth curved axis point', 'use x > 0 or a smooth sphere pole');
    }
    // Removable singularity at a sphere pole or the centre of a planar disk.
    parallel_per_m = meridian_per_m;
  } else {
    parallel_per_m = sign * p.tz / p.x;
  }
  return classify(meridian_per_m, parallel_per_m);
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
