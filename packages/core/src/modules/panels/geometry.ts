import type { Corners, Pattern, Point3, Sector } from './types.ts';

export function positive(value: number, path: string): number {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`panels.${path}: use a positive finite number`);
  return value;
}
export function nonnegative(value: number, path: string): number {
  if (!Number.isFinite(value) || value < 0) throw new Error(`panels.${path}: use a non-negative finite number`);
  return value;
}
export const distance = (a: Point3, b: Point3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const along = (points: Point3[]): number => points.slice(1).reduce((sum_m, p, i) => sum_m + distance(points[i]!, p), 0);
function triangle(a: Point3, b: Point3, c: Point3): number {
  const u = b.map((v, i) => v - a[i]!), v = c.map((x, i) => x - a[i]!);
  return Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2;
}
export function flatPattern(c: Corners): Pattern {
  return { width_m: Math.max(distance(c[0], c[1]), distance(c[3], c[2])),
    length_m: Math.max(distance(c[0], c[3]), distance(c[1], c[2])),
    area_m2: triangle(c[0], c[1], c[2]) + triangle(c[0], c[2], c[3]) };
}
export function gridPattern(grid: Point3[][]): Pattern {
  const last = grid.length - 1, col = (j: number) => grid.map(row => row[j]!);
  let area_m2 = 0;
  for (let i = 0; i < last; i++) for (let j = 0; j < last; j++) {
    const a = grid[i]![j]!, b = grid[i + 1]![j]!, c = grid[i + 1]![j + 1]!, d = grid[i]![j + 1]!;
    area_m2 += triangle(a, b, c) + triangle(a, c, d);
  }
  return { width_m: Math.max(along(col(0)), along(col(last))),
    length_m: Math.max(along(grid[0]!), along(grid[last]!)), area_m2 };
}

/** Similar triangles preserve both ring lengths; equal rings have a rectangular development. */
export function conePattern(r1_m: number, r2_m: number, slant_m: number, turn_rad: number): Pattern {
  const big_m = Math.max(r1_m, r2_m), small_m = Math.min(r1_m, r2_m), difference_m = big_m - small_m;
  const area_m2 = turn_rad * (big_m + small_m) * slant_m / 2;
  if (difference_m < 1e-9) return { width_m: big_m * turn_rad, length_m: slant_m, area_m2 };
  const outer_radius_m = big_m * slant_m / difference_m, inner_radius_m = outer_radius_m - slant_m;
  const angle_rad = turn_rad * difference_m / slant_m;
  return { width_m: 2 * outer_radius_m * Math.sin(angle_rad / 2),
    length_m: slant_m + 2 * inner_radius_m * Math.sin(angle_rad / 4) ** 2, area_m2,
    sector: { outer_radius_m, inner_radius_m, angle_deg: angle_rad * 180 / Math.PI } };
}

export function cylinderGrid(args: {
  radius_m: number; angle_deg: number; length_m: number; max_width_m: number; max_length_m: number;
}) {
  const { radius_m, angle_deg, length_m, max_width_m, max_length_m } = args;
  for (const [key, value] of Object.entries(args)) positive(value, key);
  if (angle_deg > 360) throw new Error('panels.angle_deg: use at most 360 degrees');
  const arc_m = radius_m * angle_deg * Math.PI / 180;
  const across = Math.max(1, Math.ceil(arc_m / max_width_m - 1e-9)), along = Math.max(1, Math.ceil(length_m / max_length_m - 1e-9));
  return { count: across * along, across, along, width_m: arc_m / across, length_m: length_m / along };
}
export function coneDevelopment({ r1_m, r2_m, height_m }: { r1_m: number; r2_m: number; height_m: number }) {
  nonnegative(r1_m, 'r1_m'); nonnegative(r2_m, 'r2_m'); nonnegative(height_m, 'height_m');
  const big_m = Math.max(r1_m, r2_m), difference_m = Math.abs(r1_m - r2_m);
  positive(difference_m, 'radius_difference_m');
  const slant_m = Math.hypot(difference_m, height_m), outer_radius_m = big_m * slant_m / difference_m;
  return { outer_radius_m, inner_radius_m: outer_radius_m - slant_m,
    angle_deg: 360 * big_m / outer_radius_m, area_m2: Math.PI * (r1_m + r2_m) * slant_m };
}

/** At half-angle a, a radial edge has x*cos(a)-y*sin(a)=0.
 * Its inward parallel at distance d=j/2 has RHS -d. On radius r,
 * r*sin(theta-a)=-d, hence theta=a-asin(d/r), separately at each ring.
 * The offset lines meet at y=d/sin(a); a smaller inner ring is consumed.
 */
export function insetSector(sector: Sector, joint_m: number) {
  const d = joint_m / 2, half = sector.angle_deg * Math.PI / 360;
  const inner_radius_m = Math.max(sector.inner_radius_m + d, d / Math.sin(half));
  const outer_radius_m = sector.outer_radius_m - d;
  const outer_half_rad = half - Math.asin(d / outer_radius_m);
  const inner_half_rad = d === 0 ? half : half - Math.asin(Math.min(1, d / inner_radius_m));
  if (outer_radius_m <= inner_radius_m || !(outer_half_rad > 0)) {
    throw new Error('panels.joint_m: joint consumes a cone sector; reduce joint_m or use larger bays');
  }
  return { inner_radius_m, outer_radius_m, angle_deg: sector.angle_deg, inner_half_rad, outer_half_rad };
}
export function sectorBox(s: Sector & { inner_half_rad?: number; outer_half_rad?: number }) {
  const outer = s.outer_half_rad ?? s.angle_deg * Math.PI / 360, inner = s.inner_half_rad ?? outer;
  return { width_m: 2 * s.outer_radius_m * Math.sin(Math.min(Math.PI / 2, outer)),
    length_m: s.outer_radius_m - Math.min(s.inner_radius_m * Math.cos(inner), s.outer_radius_m * Math.cos(outer)) };
}
