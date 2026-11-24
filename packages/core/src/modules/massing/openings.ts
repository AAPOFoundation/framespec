import type { Point3 } from '../../model.ts';
import type { Opening, OpeningMeasure, Triangle } from './types.ts';
import { dimensions, round } from './types.ts';
import type { Raster } from './mesh.ts';
type Polygon = Point3[];
/** Clip the skin, not its boundary loops, against the swept rectangle. */
export function clip(poly: Polygon, axis: number, value: number, sign: number): Polygon {
  let inside = true, outside = true;
  for (const p of poly) {
    const d = sign * (p[axis]! - value);
    inside &&= d >= 0; outside &&= d < -1e-9;
  }
  // Uncut polygons are read-only here; crossing edges retain the original interpolation below.
  if (inside) return poly;
  if (outside) return [];
  const out: Polygon = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, da = sign * (a[axis]! - value), db = sign * (b[axis]! - value);
    if (da >= -1e-9) out.push(a);
    if ((da < 0) !== (db < 0)) { const t = da / (da - db); out.push(a.map((x, k) => x + t * (b[k]! - x)) as Point3); }
  }
  return out;
}
const band = (poly: Polygon, axis: number, lo: number, hi: number) => clip(clip(poly, axis, lo, 1), axis, hi, -1);
const nearest = (poly: Polygon, axis: number, c: number) => {
  let a = Infinity, b = -Infinity;
  for (const p of poly) { a = Math.min(a, p[axis]!); b = Math.max(b, p[axis]!); }
  return c < a ? a - c : c > b ? c - b : 0;
};
export function meshOpenings(triangles: Triangle[], r: Raster, openings: Opening[], headroom: number, requested: Opening[]): OpeningMeasure[] {
  const used = new Map<string, [number, number][]>(), out: OpeningMeasure[] = [];
  for (const o of openings) {
    const d = dimensions(o), top = o.side === 'top', lateral = o.side === 'e' || o.side === 'w' ? 1 : 0;
    const depth = top ? 2 : 1 - lateral, sign = o.side === 's' || o.side === 'w' ? -1 : 1;
    const candidates: { c: number; target: number; other?: number }[] = [];
    if (top) {
      // Convex hull of U, including the chord across a revolve gap; a row-wise hull alone misses that chord.
      const points: [number, number][] = [];
      for (let y = 0; y < r.n; y++) {
        const us: number[] = [];
        for (let x = 0; x < r.n; x++) if (Number.isFinite(r.bottom[y * r.n + x]) && r.bottom[y * r.n + x]! >= headroom) us.push(x);
        if (us.length) points.push([us[0]!, y], [us.at(-1)!, y]);
      }
      points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const cross = (a: number[], b: number[], c: number[]) => (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
      const chain = (list: [number, number][]) => {
        const out: [number, number][] = [];
        for (const p of list) { while (out.length > 1 && cross(out.at(-2)!, out.at(-1)!, p) <= 0) out.pop(); out.push(p); }
        return out.slice(0, -1);
      };
      const hull = [...chain(points), ...chain([...points].reverse())];
      for (let y = 0; y < r.n; y += 4) for (let x = 0; x < r.n; x += 4) {
        if (r.top[y * r.n + x]! >= headroom || !hull.length || hull.some((p, i) => cross(p, hull[(i + 1) % hull.length]!, [x, y]) < 0)) continue;
        const p = r.point(y * r.n + x); candidates.push({ c: p[0], target: headroom, other: p[1] });
      }
    } else {
      for (let j = 0; j < r.n; j += 2) {
        const c = r.lo[lateral]! + (j + 0.5) * (lateral ? r.dy : r.dx);
        for (let k = 0; k < r.n; k++) {
          const index = sign > 0 ? r.n - 1 - k : k, x = lateral === 0 ? j : index, y = lateral === 0 ? index : j;
          const z = r.bottom[y * r.n + x]!;
          if (Number.isFinite(z) && z >= headroom - 1e-8) {
            candidates.push({ c, target: r.lo[depth]! + (index + 0.5) * (depth ? r.dy : r.dx) }); break;
          }
        }
      }
    }
    if (!top && candidates.length) {
      const centre = (r.lo[lateral]! + r.hi[lateral]!) / 2;
      const near = [...candidates].sort((a, b) => Math.abs(a.c - centre) - Math.abs(b.c - centre))[0]!;
      candidates.push({ ...near, c: centre });
    }
    let bestWidth = 0, bestHeight = 0, bestSill = Infinity, chosen = 0, bestMargin = -Infinity;
    const occupied = used.get(o.side) ?? [];
    const reach = Math.min(...candidates.map(c => sign * c.target));
    const near = triangles.filter(t => t.some(p => sign * p[depth]! >= reach - 1e-8));
    for (const candidate of candidates) {
      const { c, target } = candidate;
      if (!top && occupied.some(([a, b]) => c + d.width_m / 2 > a && c - d.width_m / 2 < b)) continue;
      // Requested clearance follows the skin, capped at 100 m when unobstructed. Suggested entrances stay within the plan.
      let width = requested.some(a => a.id === o.id) ? 100 : 2 * Math.min(c - r.lo[lateral]!, r.hi[lateral]! - c), height = r.hi[2] - d.sill_m;
      if (top) { width = r.hi[0] - r.lo[0]; height = r.hi[1] - r.lo[1]; }
      let minimumSill = 0;
      for (const triangle of near) {
        if (triangle.every(p => sign * (p[depth]! - target) < -1e-8)) continue;
        const poly = clip(triangle, depth, target + (top ? 1e-8 : -sign * 1e-8), sign);
        if (!poly.length) continue;
        if (top) {
          const py = band(poly, 1, candidate.other! - d.height_m / 2, candidate.other! + d.height_m / 2);
          if (py.length) width = Math.min(width, 2 * nearest(py, 0, c));
          const px = band(poly, 0, c - d.width_m / 2, c + d.width_m / 2);
          if (px.length) height = Math.min(height, 2 * nearest(px, 1, candidate.other!));
        } else {
          const pz = band(poly, 2, d.sill_m + 1e-8, d.sill_m + d.height_m - 1e-8);
          if (pz.length) width = Math.min(width, 2 * nearest(pz, lateral, c));
          const px = band(poly, lateral, c - d.width_m / 2 + 1e-8, c + d.width_m / 2 - 1e-8);
          if (px.length) {
            const above = clip(px, 2, d.sill_m + 1e-8, 1);
            if (above.length) height = Math.min(height, Math.max(0, Math.min(...above.map(p => p[2])) - d.sill_m));
            const below = clip(px, 2, d.sill_m, -1);
            if (below.length) minimumSill = Math.max(minimumSill, ...below.map(p => p[2]));
          }
        }
        // Width and height only decrease: a failed candidate that cannot improve the chosen margin needs no more clipping.
        if ((width + 1e-7 < d.width_m || height + 1e-7 < d.height_m) && Math.min(width / d.width_m, height / d.height_m) <= bestMargin) break;
      }
      const margin = Math.min(width / d.width_m, height / d.height_m);
      if (margin > bestMargin) { bestMargin = margin; chosen = c; }
      if (width + 1e-7 >= d.width_m && height + 1e-7 >= d.height_m) {
        bestWidth = Math.max(bestWidth, width); bestHeight = Math.max(bestHeight, height); bestSill = Math.min(bestSill, minimumSill);
      }
    }
    const pass = bestWidth > 0 && bestHeight > 0;
    if (pass) { occupied.push([chosen - d.width_m / 2, chosen + d.width_m / 2]); used.set(o.side, occupied); }
    out.push({ id: o.id, side: o.side, pass, clear_width_m: round(bestWidth), clear_height_m: round(bestHeight), sill_m: pass ? round(bestSill) : 0 });
  }
  return out;
}
