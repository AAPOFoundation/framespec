import type { DesignDoc, Member, Panel, Point3 } from '../../model.ts';
import { panelMesh } from './preview-geometry.ts';
import type { PreviewCurve } from './preview-geometry.ts';

export const sub = (a: Point3, b: Point3): Point3 => a.map((v, i) => v - b[i]!) as Point3;
export const dot = (a: Point3, b: Point3): number => a.reduce((n, v, i) => n + v * b[i]!, 0);
export const cross = (a: Point3, b: Point3): Point3 =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Point3): Point3 => a.map(v => v / Math.hypot(...a)) as Point3;
export type Placement = { origin_m: Point3; x_axis: Point3; y_axis: Point3; z_axis: Point3 };

/** Right-handed local frame: x follows the first edge, z the first non-collinear edge pair. */
export function placement(points: Point3[]): Placement {
  const origin_m = points[0]!, offsets = points.slice(1).map(p => sub(p, origin_m));
  const x_axis = unit(offsets.find(v => Math.hypot(...v) > 1e-10) ?? [1, 0, 0]);
  const normal = offsets.map(v => cross(x_axis, v)).find(v => Math.hypot(...v) > 1e-8);
  const z_axis = unit(normal ?? cross(x_axis, Math.abs(x_axis[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]));
  return { origin_m, x_axis, y_axis: cross(z_axis, x_axis), z_axis };
}
export const localVector = (v: Point3, frame: Placement): Point3 =>
  [dot(v, frame.x_axis), dot(v, frame.y_axis), dot(v, frame.z_axis)];
export const localPoint = (p: Point3, frame: Placement): Point3 =>
  localVector(sub(p, frame.origin_m), frame).map(v => v * 1000) as Point3;

/** Circumcircle in 3D; normal follows the traversal a, b, c. */
function circle(a: Point3, b: Point3, c: Point3) {
  const ab = sub(b, a), ac = sub(c, a), n = cross(ab, ac), n2 = dot(n, n);
  if (n2 < dot(ab, ab) * dot(ac, ac) * 1e-20) return null;
  const u = cross(ac, n), v = cross(n, ab);
  const centre_m = a.map((x, i) => x + (dot(ab, ab) * u[i]! + dot(ac, ac) * v[i]!) / (2 * n2)) as Point3;
  return { centre_m, normal: unit(n), radius_m: Math.hypot(...sub(a, centre_m)) };
}
export function centreline(member: Member): Point3[] {
  if (member.shape === 'straight') return [member.start, member.end];
  if (member.shape === 'spline') return member.path;
  const arc = circle(member.start, member.mid, member.end);
  if (!arc) return [member.start, member.mid, member.end];
  const x = unit(sub(member.start, arc.centre_m)), y = cross(arc.normal, x);
  const angle = (p: Point3) => {
    const v = sub(p, arc.centre_m), a = Math.atan2(dot(v, y), dot(v, x));
    return a < 0 ? a + 2 * Math.PI : a;
  };
  const mid = angle(member.mid), end = angle(member.end);
  // At most 0.25 mm chord sagitta, retaining the document's exact start/mid/end.
  const step = 2 * Math.acos(Math.max(-1, 1 - 0.00025 / arc.radius_m));
  const points: Point3[] = [member.start];
  for (const [from, to, endpoint] of [[0, mid, member.mid], [mid, end, member.end]] as [number, number, Point3][]) {
    const count = Math.max(1, Math.ceil((to - from) / step));
    for (let i = 1; i <= count; i++) {
      const a = from + (to - from) * i / count;
      points.push(i === count ? endpoint : arc.centre_m.map((v, k) => v + arc.radius_m * (x[k]! * Math.cos(a) + y[k]! * Math.sin(a))) as Point3);
    }
  }
  return points;
}

export function outline(panel: Panel, doc: DesignDoc, curve: PreviewCurve): Point3[] {
  const { points, columns } = panelMesh(panel, doc, curve);
  if (!columns) return points;
  const rows = points.length / columns;
  return [...points.slice(0, columns), ...Array.from({ length: rows - 1 }, (_, i) => points[(i + 2) * columns - 1]!),
    ...points.slice((rows - 1) * columns, -1).reverse(), ...Array.from({ length: rows - 2 }, (_, i) => points[(rows - 2 - i) * columns]!)];
}

export function memberOperations(member: Member, frame: Placement): object[] {
  const operations: object[] = [{ operation: 'cut', length_mm: member.length_m * 1000, end_angles_deg: [90, 90],
    basis: 'Square to each end tangent; connection cuts unresolved.' }];
  if (member.shape === 'arc') {
    const arc = circle(member.start, member.mid, member.end);
    if (arc) operations.push({ operation: 'roll', radius_mm: member.radius_m * 1000, angle_deg: member.length_m / member.radius_m * 180 / Math.PI,
      plane: { origin_mm: localPoint(arc.centre_m, frame), normal: localVector(arc.normal, frame) } });
  }
  if (member.shape === 'spline') for (let i = 1; i < member.path.length - 1; i++) {
    const a = member.path[i - 1]!, b = member.path[i]!, c = member.path[i + 1]!, arc = circle(a, b, c);
    if (!arc) continue;
    const incoming = unit(sub(b, a)), outgoing = unit(sub(c, b));
    const angle_deg = Math.atan2(Math.hypot(...cross(incoming, outgoing)), dot(incoming, outgoing)) * 180 / Math.PI;
    operations.push({ operation: 'bend', at_index: i, at_mm: localPoint(b, frame), radius_mm: arc.radius_m * 1000, angle_deg,
      plane: { origin_mm: localPoint(arc.centre_m, frame), normal: localVector(arc.normal, frame) }, basis: 'Sampled circumcircle; not a machine toolpath.' });
  }
  return operations;
}

export function distanceToPath(point: Point3, path: Point3[], closed = false): number {
  let distance_m = Infinity;
  for (let i = 0; i < path.length - (closed ? 0 : 1); i++) {
    const a = path[i]!, b = path[(i + 1) % path.length]!, ab = sub(b, a), length2 = dot(ab, ab);
    const t = length2 ? Math.max(0, Math.min(1, dot(sub(point, a), ab) / length2)) : 0;
    distance_m = Math.min(distance_m, Math.hypot(...point.map((v, k) => v - a[k]! - t * ab[k]!)));
  }
  return distance_m;
}
