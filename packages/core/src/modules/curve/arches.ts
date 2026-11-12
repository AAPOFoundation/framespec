import type { Profile } from './types.ts';
import { fault, positive } from './profile.ts';

export function arcRadius(chord_m: number, rise_m: number): number {
  positive(chord_m, 'chord_m');
  positive(rise_m, 'rise_m');
  if (rise_m > chord_m / 2) fault('rise_m', 'above half the chord', `use rise_m <= ${chord_m / 2}`);
  return positive((chord_m / 2) * (chord_m / (4 * rise_m)) + rise_m / 2, 'radius_m');
}

export function segmental(span_m: number, rise_m: number): Profile {
  positive(span_m, 'arch.span_m');
  positive(rise_m, 'arch.rise_m');
  if (rise_m > span_m / 2) fault('arch.rise_m', 'above half the span', `use rise_m <= ${span_m / 2}`);
  return { start: [-span_m / 2, 0], segments: [{ to: [span_m / 2, 0], radius_m: arcRadius(span_m, rise_m), bulge: 'left' }] };
}

export function threeCentred(span_m: number, rise_m: number, haunch_radius_m: number): Profile {
  positive(span_m, 'arch.span_m');
  positive(rise_m, 'arch.rise_m');
  positive(haunch_radius_m, 'arch.haunch_radius_m');
  if (rise_m >= span_m / 2) fault('arch.rise_m', 'not below half the span', `use rise_m < ${span_m / 2}`);
  if (haunch_radius_m >= rise_m) {
    fault('arch.haunch_radius_m', 'not below the rise', `use 0 < haunch_radius_m < ${rise_m}`);
  }
  const a_m = span_m / 2, b_m = rise_m, r_m = haunch_radius_m;
  // Internal tangency: (a-r)^2 + (R-b)^2 = (R-r)^2.
  const crown_radius_m = positive((a_m * a_m + b_m * b_m - 2 * a_m * r_m) / (2 * (b_m - r_m)), 'arch.crown_radius_m');
  const beta_rad = Math.atan2(a_m - r_m, crown_radius_m - b_m);
  const joint_x_m = crown_radius_m * Math.sin(beta_rad);
  const joint_z_m = r_m * Math.cos(beta_rad);
  return { start: [-a_m, 0], segments: [
    { to: [-joint_x_m, joint_z_m], radius_m: r_m, bulge: 'left' },
    { to: [joint_x_m, joint_z_m], radius_m: crown_radius_m, bulge: 'left' },
    { to: [a_m, 0], radius_m: r_m, bulge: 'left' },
  ] };
}
