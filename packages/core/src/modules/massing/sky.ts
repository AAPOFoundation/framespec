import type { Opening, OpeningMeasure, Triangle } from './types.ts';
import { dimensions, round } from './types.ts';
import type { Point2 } from './floor.ts';
import { clip } from './openings.ts';

/** Largest roof passage with its centre over the convex hull of usable floor.
 * Search width and height independently: each is a supremum at the other asked dimension.
 */
export function sky(triangles: Triangle[], hull: Point2[], o: Opening, headroom_m: number): OpeningMeasure {
  const d = dimensions(o), eps = 0.000001;
  const polygons = triangles.filter(t => Math.max(...t.map(p => p[2])) >= headroom_m + eps)
    .map(t => clip(t, 2, headroom_m + eps, 1)).filter(p => p.length);
  const indexed = [0, 1].map(axis => {
    const bins = new Map<number, number[]>();
    polygons.forEach((p, i) => {
      const a = Math.floor(Math.min(...p.map(v => v[axis]!)) / 0.25), b = Math.floor(Math.max(...p.map(v => v[axis]!)) / 0.25);
      for (let k = a; k <= b; k++) { const list = bins.get(k) ?? []; list.push(i); bins.set(k, list); }
    });
    return bins;
  });
  const inside = (p: Point2) => hull.length >= 3 && hull.every((a, i) => {
    const b = hull[(i + 1) % hull.length]!;
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= -1e-9;
  });
  // Candidates along one search stripe see the same clipped skin. Keep its projected intervals, not another polygon clip per candidate.
  const stripes = [new Map<string, [number, number][]>(), new Map<string, [number, number][]>()];
  const extent = (p: Point2, axis: number, otherSize_m: number) => {
    if (!inside(p)) return -1;
    const other = 1 - axis, low = p[other]! - otherSize_m / 2 + eps, high = p[other]! + otherSize_m / 2 - eps;
    const key = `${p[other]}:${otherSize_m}`;
    let spans = stripes[axis]!.get(key);
    if (!spans) {
      const ids = new Set<number>(), pieces: [number, number][] = [];
      for (let k = Math.floor(low / 0.25); k <= Math.floor(high / 0.25); k++) for (const id of indexed[other]!.get(k) ?? []) ids.add(id);
      for (const id of ids) {
        const poly = clip(clip(polygons[id]!, other, low, 1), other, high, -1);
        if (poly.length) pieces.push([Math.min(...poly.map(q => q[axis]!)), Math.max(...poly.map(q => q[axis]!))]);
      }
      spans = [];
      for (const [a, b] of pieces.sort((x, y) => x[0] - y[0])) {
        const last = spans.at(-1);
        if (last && a <= last[1]) last[1] = Math.max(last[1], b); else spans.push([a, b]);
      }
      stripes[axis]!.set(key, spans);
    }
    let half = 100;
    for (const [a, b] of spans) {
      const c = p[axis]!;
      if (a <= c && b >= c) return 0;
      half = Math.min(half, c < a ? a - c : c - b);
      if (c < a) break;
    }
    return 2 * (half + eps);
  };
  const candidates: Point2[] = [];
  if (hull.length) {
    candidates.push(hull.reduce((p, q) => [p[0] + q[0] / hull.length, p[1] + q[1] / hull.length], [0, 0] as Point2));
    const xs = hull.map(p => p[0]), ys = hull.map(p => p[1]);
    for (let x = Math.min(...xs) + 0.05; x < Math.max(...xs); x += 0.1)
      for (let y = Math.min(...ys) + 0.05; y < Math.max(...ys); y += 0.1) candidates.push([x, y]);
  }
  const best = (axis: number, otherSize_m: number) => {
    const seeds = candidates.map(p => ({ p, v: extent(p, axis, otherSize_m) })).sort((a, b) => b.v - a.v).slice(0, 5);
    for (const seed of seeds) for (let step = 0.05; step > 0.0001; step /= 2) {
      let moved = true;
      while (moved) {
        moved = false;
        for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
          const p: Point2 = [seed.p[0] + dx!, seed.p[1] + dy!], v = extent(p, axis, otherSize_m);
          if (v > seed.v) { seed.p = p; seed.v = v; moved = true; }
        }
      }
    }
    return Math.max(0, ...seeds.map(s => s.v));
  };
  const width = best(0, d.height_m), height = best(1, d.width_m);
  return { id: o.id, side: 'top', pass: width >= d.width_m && height >= d.height_m,
    clear_width_m: round(Math.min(width, 100)), clear_height_m: round(Math.min(height, 100)), sill_m: null };
}
