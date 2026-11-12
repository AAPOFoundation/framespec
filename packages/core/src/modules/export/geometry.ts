import type { CurveProfile, Member, Panel, Point3 } from '../../model.ts';

export type CurveApi = { pointAt(profile: CurveProfile, s: number): { x: number; z: number } };
const sub = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Point3, b: Point3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point3, b: Point3): Point3 =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Point3): Point3 => { const length_m = Math.hypot(...a); return a.map(v => v / length_m) as Point3; };

/** Reconstruct the member's own plane; neither projection may flatten the arc before sampling it. */
export function memberPoints(member: Member, curve: CurveApi): Point3[] {
  if (member.shape === 'straight') return [member.start, member.end];
  if (member.shape === 'spline') return member.path.length ? member.path : [member.start, member.end];
  const a = sub(member.mid, member.start), b = sub(member.end, member.start), normal = cross(a, b);
  const a_m = Math.hypot(...a), b_m = Math.hypot(...b), normal_m2 = Math.hypot(...normal);
  if (!a_m || !b_m || normal_m2 <= a_m * b_m * 1e-12) return [member.start, member.mid, member.end];
  const u = unit(a), v = cross(unit(normal), u), x_m = dot(b, u), y_m = dot(b, v);
  const centre_y_m = (x_m * x_m + y_m * y_m - a_m * x_m) / (2 * y_m);
  const radius_m = Math.hypot(a_m / 2, centre_y_m);
  // Mid is a halfway point on these arcs. Each half is a minor arc, including a major overall sweep.
  const profile: CurveProfile = { start: [0, 0], segments: [
    { to: [a_m, 0], radius_m, bulge: 'right' }, { to: [x_m, y_m], radius_m, bulge: 'right' },
  ] };
  return Array.from({ length: 33 }, (_, i) => {
    if (i === 0) return member.start;
    if (i === 16) return member.mid;
    if (i === 32) return member.end;
    const p = curve.pointAt(profile, i / 32);
    return member.start.map((value_m, axis) => value_m + u[axis]! * p.x + v[axis]! * p.z) as Point3;
  });
}

export function panelOutline(panel: Panel): Point3[] {
  const disc = (panel as Panel & { disc?: { radius_m: number; centre: Point3; sweep_deg: number } }).disc;
  if (disc) {
    const points: Point3[] = Array.from({ length: 65 }, (_, i) => {
      const a = disc.sweep_deg * Math.PI / 180 * i / 64;
      return [disc.centre[0] + disc.radius_m * Math.cos(a), disc.centre[1] + disc.radius_m * Math.sin(a), disc.centre[2]];
    });
    return disc.sweep_deg === 360 ? points : [disc.centre, ...points];
  }
  if (panel.kind !== 'double') return panel.corners;
  const grid = panel.grid;
  if (!grid.length || !grid[0]!.length) return [];
  return [...grid[0]!, ...grid.slice(1).map(row => row[row.length - 1]!),
    ...grid[grid.length - 1]!.slice(0, -1).reverse(), ...grid.slice(1, -1).reverse().map(row => row[0]!)];
}

/** A sampled forming estimate: minimum circumradius over rows, columns and both grid diagonals. */
export function gridRadius(panel: Extract<Panel, { kind: 'double' }>): number | null {
  let minimum_m: number | null = null;
  const grid = panel.grid;
  for (let i = 0; i < grid.length; i++) for (let j = 0; j < grid[i]!.length; j++) {
    for (const [di, dj] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const a = grid[i]![j]!, b = grid[i + di!]?.[j + dj!], c = grid[i + 2 * di!]?.[j + 2 * dj!];
      if (!b || !c) continue;
      const ab = sub(b, a), ac = sub(c, a), twiceArea_m2 = Math.hypot(...cross(ab, ac));
      if (twiceArea_m2 === 0) continue;
      const radius_m = Math.hypot(...ab) * Math.hypot(...ac) * Math.hypot(...sub(c, b)) / (2 * twiceArea_m2);
      if (Number.isFinite(radius_m) && (minimum_m === null || radius_m < minimum_m)) minimum_m = radius_m;
    }
  }
  return minimum_m;
}
