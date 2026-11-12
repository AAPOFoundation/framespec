import type { Point2, Profile, ProfilePoint, Seg } from './types.ts';

export function fault(path: string, what: string, fix: string): never {
  throw new Error(`curve.${path}: ${what}; ${fix}`);
}

export function positive(value: number, path: string): number {
  if (!Number.isFinite(value) || value <= 0) fault(path, 'not a positive finite number', 'use a value > 0');
  return value;
}

function point2(value: unknown, path: string): Point2 {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isFinite)) {
    fault(path, 'invalid point', 'use [x, z] with finite metre coordinates');
  }
  if (value.some(x => Math.abs(x) > 1e6)) fault(path, 'coordinate exceeds 1e6 m', 'use metre coordinates within [-1e6, 1e6]');
  return [value[0], value[1]];
}

export function segmentsOf(profile: Profile): Seg[] {
  if (!profile || typeof profile !== 'object') fault('profile', 'missing profile', 'use { start, segments }');
  let a = point2(profile.start, 'profile.start');
  if (!Array.isArray(profile.segments) || profile.segments.length === 0) {
    fault('profile.segments', 'no segments', 'use at least 1 line or minor arc');
  }
  return profile.segments.map((input, i) => {
    const path = `profile.segments[${i}]`;
    if (!input || typeof input !== 'object') fault(path, 'invalid segment', 'use { to: [x, z] }');
    const b = point2(input.to, `${path}.to`), dx_m = b[0] - a[0], dz_m = b[1] - a[1];
    const chord_m = positive(Math.hypot(dx_m, dz_m), `${path}.chord_m`);
    if (input.bulge !== undefined && input.bulge !== 'left' && input.bulge !== 'right') {
      fault(`${path}.bulge`, 'unknown direction', 'use left or right');
    }
    let seg: Seg = { type: 'line', a, b, length_m: chord_m };
    if (input.radius_m !== undefined) {
      const radius_m = positive(input.radius_m, `${path}.radius_m`), half_m = chord_m / 2;
      if (radius_m < half_m) fault(`${path}.radius_m`, 'smaller than half the chord', `use radius_m >= ${half_m}`);
      const ratio = half_m / radius_m, offset_m = radius_m * Math.sqrt((1 - ratio) * (1 + ratio));
      // The centre is opposite the bulge: a left bulge traverses clockwise in x-z.
      const sign = input.bulge === 'right' ? 1 : -1;
      const centre: Point2 = [a[0] + dx_m / 2 - sign * dz_m / chord_m * offset_m,
        a[1] + dz_m / 2 + sign * dx_m / chord_m * offset_m];
      const sweep_rad = sign * 2 * Math.asin(ratio);
      seg = { type: 'arc', a, b, centre, radius_m, start_rad: Math.atan2(a[1] - centre[1], a[0] - centre[0]),
        sweep_rad, length_m: radius_m * Math.abs(sweep_rad) };
      if (!centre.every(Number.isFinite) || !Number.isFinite(seg.length_m)) {
        fault(path, 'geometry exceeds numeric range', 'use smaller finite metre coordinates');
      }
    }
    a = b;
    return seg;
  });
}

export function lengthOf(profile: Profile): number {
  const length_m = segmentsOf(profile).reduce((sum_m, seg) => sum_m + seg.length_m, 0);
  return positive(length_m, 'profile.length_m');
}

/** At a joint, use the incoming segment's tangent and radius. */
export function pointAt(profile: Profile, s: number): ProfilePoint {
  if (!Number.isFinite(s) || s < 0 || s > 1) fault('s', 'outside the profile', 'use 0 <= s <= 1');
  const segments = segmentsOf(profile), length_m = segments.reduce((sum_m, seg) => sum_m + seg.length_m, 0);
  positive(length_m, 'profile.length_m');
  let distance_m = s * length_m;
  let seg = segments[segments.length - 1]!;
  for (let i = 0; i < segments.length; i++) {
    seg = segments[i]!;
    if (i === segments.length - 1 || distance_m <= seg.length_m) break;
    distance_m -= seg.length_m;
  }
  const t = s === 1 ? 1 : Math.max(0, Math.min(1, distance_m / seg.length_m));
  if (seg.type === 'line') {
    return { x: s === 1 ? seg.b[0] : seg.a[0] + t * (seg.b[0] - seg.a[0]),
      z: s === 1 ? seg.b[1] : seg.a[1] + t * (seg.b[1] - seg.a[1]),
      tx: (seg.b[0] - seg.a[0]) / seg.length_m, tz: (seg.b[1] - seg.a[1]) / seg.length_m, radius_m: null };
  }
  const delta_rad = t * seg.sweep_rad, angle_rad = seg.start_rad + delta_rad;
  const sign = Math.sign(seg.sweep_rad), chord_m = 2 * seg.radius_m * Math.sin(delta_rad / 2);
  const x = seg.a[0] - chord_m * Math.sin(seg.start_rad + delta_rad / 2);
  const z = seg.a[1] + chord_m * Math.cos(seg.start_rad + delta_rad / 2);
  return { x: s === 0 ? seg.a[0] : s === 1 ? seg.b[0] : x,
    z: s === 0 ? seg.a[1] : s === 1 ? seg.b[1] : z,
    tx: -sign * Math.sin(angle_rad), tz: sign * Math.cos(angle_rad), radius_m: seg.radius_m };
}
