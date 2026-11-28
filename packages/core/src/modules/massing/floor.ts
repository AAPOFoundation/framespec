import type { Point3 } from '../../model.ts';
import type { Triangle } from './types.ts';
import { bounds } from './types.ts';
type Interval = [number, number];
export type Point2 = [number, number];
const union = (rows: Interval[]) => {
  const result: Interval[] = [];
  for (const [a, b] of rows.sort((p, q) => p[0] - q[0])) {
    const last = result.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else if (b > a) result.push([a, b]);
  }
  return result;
};
export function hull(points: Point2[]): Point2[] {
  const sorted = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const chain = (p: Point2[]) => {
    const out: Point2[] = [];
    for (const c of p) {
      while (out.length > 1) {
        const a = out.at(-2)!, b = out.at(-1)!;
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(c);
    }
    return out.slice(0, -1);
  };
  return [...chain(sorted), ...chain([...sorted].reverse())];
}
/** Maximum vertex separation and minimum width normal to a footprint hull edge. */
export function footprintWidths(triangles: Triangle[]) {
  const outline = hull(triangles.flatMap(t => t.map(p => [p[0], p[1]] as Point2)));
  let max_m = 0, min_m = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!, b = outline[(i + 1) % outline.length]!, dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
    if (length === 0) continue;
    let low = Infinity, high = -Infinity;
    for (const q of outline) {
      max_m = Math.max(max_m, Math.hypot(q[0] - a[0], q[1] - a[1]));
      const along = (-dy * (q[0] - a[0]) + dx * (q[1] - a[1])) / length;
      low = Math.min(low, along); high = Math.max(high, along);
    }
    min_m = Math.min(min_m, high - low);
  }
  return { max_m, min_m: Number.isFinite(min_m) ? min_m : 0 };
}
/** Integrate the union of projected skin strips, subtracting every part below clear height.
 * 10 mm strips and chordal swept meshes mirror the published measuring resolution.
 */
export function floor(triangles: Triangle[], headroom_m: number) {
  const [lo, hi] = bounds(triangles.flat()), n = Math.max(1, Math.ceil((hi[1] - lo[1]) / 0.01)), dy = (hi[1] - lo[1]) / n;
  const bins: Triangle[][] = Array.from({ length: n }, () => []);
  for (const t of triangles) {
    const first = Math.max(0, Math.ceil((Math.min(...t.map(p => p[1])) - lo[1]) / dy - 0.5));
    const last = Math.min(n - 1, Math.floor((Math.max(...t.map(p => p[1])) - lo[1]) / dy - 0.5));
    for (let i = first; i <= last; i++) bins[i]!.push(t);
  }
  let footprint = 0, usable = 0;
  const points: Point2[] = [];
  for (let i = 0; i < n; i++) {
    const y = lo[1] + (i + 0.5) * dy, cover: Interval[] = [], low: Interval[] = [];
    for (const t of bins[i]!) {
      const hits: Point3[] = [];
      for (let e = 0; e < 3; e++) {
        const a = t[e]!, b = t[(e + 1) % 3]!;
        if ((a[1] >= y) === (b[1] >= y)) continue;
        const k = (y - a[1]) / (b[1] - a[1]);
        hits.push([a[0] + k * (b[0] - a[0]), y, a[2] + k * (b[2] - a[2])]);
      }
      if (hits.length !== 2) continue;
      const [a, b] = hits.sort((p, q) => p[0] - q[0]) as [Point3, Point3];
      cover.push([a[0], b[0]]);
      if (a[2] < headroom_m && b[2] < headroom_m) low.push([a[0], b[0]]);
      else if ((a[2] < headroom_m) !== (b[2] < headroom_m)) {
        const x = a[0] + (headroom_m - a[2]) / (b[2] - a[2]) * (b[0] - a[0]);
        low.push(a[2] < headroom_m ? [a[0], x] : [x, b[0]]);
      }
    }
    const covered = union(cover), below = union(low);
    for (const [start, end] of covered) {
      footprint += (end - start) * dy;
      let a = start;
      const add = (b: number) => { if (b > a) { usable += (b - a) * dy; points.push([a, y - dy / 2], [b, y - dy / 2], [a, y + dy / 2], [b, y + dy / 2]); } };
      for (const [c, d] of below) { if (d <= a || c >= end) continue; add(c); a = Math.max(a, d); if (a >= end) break; }
      add(end);
    }
  }
  return { footprint, usable, hull: hull(points) };
}
