import type { Member, Point3 } from '../../model.ts';
import type { Frame, Piece, Segment } from './types.ts';

export const distance = (a: Point3, b: Point3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const pathLength = (path: Point3[]): number => path.slice(1).reduce((sum_m, p, i) => sum_m + distance(path[i]!, p), 0);
const difference = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

type Geometry = { shape: 'straight'; start: Point3; end: Point3 }
  | { shape: 'arc'; start: Point3; mid: Point3; end: Point3 }
  | { shape: 'spline'; start: Point3; end: Point3; path: Point3[] };

/** All generated arcs are minor arcs, no more than 120 degrees. Measure the actual three points. */
export function member(id: string, role: string, section: string, mass_kg_m: number, geometry: Geometry): Member {
  let length_m: number, radius_m = 0;
  if (geometry.shape === 'arc') {
    const a = difference(geometry.mid, geometry.start), b = difference(geometry.end, geometry.start);
    const cross_m2 = Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
    const chord_m = Math.hypot(...b);
    radius_m = Math.hypot(...a) * distance(geometry.mid, geometry.end) * chord_m / (2 * cross_m2);
    if (!(cross_m2 > 0) || !Number.isFinite(radius_m)) throw new Error(`framing.${id}: degenerate arc points`);
    length_m = 2 * radius_m * Math.asin(Math.min(1, chord_m / (2 * radius_m)));
  } else length_m = geometry.shape === 'spline' ? pathLength(geometry.path) : distance(geometry.start, geometry.end);
  const mass_kg = length_m * mass_kg_m;
  if (!(length_m > 0) || !Number.isFinite(length_m) || !Number.isFinite(mass_kg)) {
    throw new Error(`framing.${id}: member must have positive finite length and finite mass`);
  }
  const base = { id, role, section, length_m, mass_kg };
  if (geometry.shape === 'arc') return { ...base, ...geometry, radius_m };
  if (geometry.shape === 'spline') return { ...base, ...geometry, approval: 'engineer' };
  return { ...base, ...geometry };
}

export function piecesOf(segments: Segment[], length_m: number, breaks: number[] = []): Piece[] {
  let offset_m = 0;
  return segments.flatMap((seg, index) => {
    const lo = offset_m / length_m;
    offset_m += seg.length_m;
    const hi = index === segments.length - 1 ? 1 : offset_m / length_m;
    const parts = seg.type === 'arc' ? Math.ceil(Math.abs(seg.sweep_rad) / (2 * Math.PI / 3) - 1e-9) : 1;
    const cuts = Array.from({ length: parts + 1 }, (_, i) => lo + (hi - lo) * i / parts);
    cuts[parts] = hi;
    for (const t of breaks) if (t > lo && t < hi && !cuts.some(cut => Math.abs(cut - t) < 1e-12)) cuts.push(t);
    cuts.sort((a, b) => a - b);
    return cuts.slice(1).map((end, i) => ({ lo: cuts[i]!, hi: end, shape: seg.type === 'arc' ? 'arc' as const : 'straight' as const }));
  });
}

export function largestRadius(segments: Segment[]): number {
  let radius_m = 0;
  for (const seg of segments) {
    radius_m = Math.max(radius_m, seg.a[0], seg.b[0]);
    if (seg.type === 'arc') {
      // A radial maximum is at angle 0 modulo 2 pi, including an interior bulge.
      for (let turn = -1; turn <= 1; turn++) {
        const t = (turn * 2 * Math.PI - seg.start_rad) / seg.sweep_rad;
        if (t > 0 && t < 1) radius_m = Math.max(radius_m, seg.centre[0] + seg.radius_m);
      }
    }
  }
  return radius_m;
}

export function connect(frame: Frame, a: Member, b: Member, at: Point3): void {
  frame.connections.push({ id: `connection-${frame.connections.length + 1}`, members: [a.id, b.id], at, type: 'unresolved' });
}

export function attach(frame: Frame, member: Member, at: Point3, u: number, rib: Member[], pieces: Piece[]): void {
  pieces.forEach((piece, i) => {
    if (u >= piece.lo - 1e-12 && u <= piece.hi + 1e-12) connect(frame, member, rib[i]!, at);
  });
}
