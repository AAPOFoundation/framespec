import type { Point3 } from '../../model.ts';
import type { Triangle } from './types.ts';
import { bounds } from './types.ts';
import type { Sample } from './samples.ts';

/** Highest skin point per vertical section; flat tops use the midpoint of their highest segment. */
export function sectionPeaks(triangles: Triangle[], along: number, count: number) {
  const c = Math.cos(along), s = Math.sin(along);
  const rotated = triangles.map(t => t.map(p => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c, p[2]]) as Triangle);
  const [lo, hi] = bounds(rotated.flat()), step = (hi[0] - lo[0]) / count;
  const peaks = Array.from({ length: count }, (_, i) => ({ x: lo[0] + (i + 0.5) * step, y: 0, z: -Infinity, a: Infinity, b: -Infinity }));
  for (const t of rotated) {
    const first = Math.max(0, Math.ceil((Math.min(...t.map(p => p[0])) - lo[0]) / step - 0.5));
    const last = Math.min(count - 1, Math.floor((Math.max(...t.map(p => p[0])) - lo[0]) / step - 0.5));
    for (let i = first; i <= last; i++) {
      const peak = peaks[i]!;
      for (let e = 0; e < 3; e++) {
        const a = t[e]!, b = t[(e + 1) % 3]!;
        if ((a[0] >= peak.x) === (b[0] >= peak.x)) continue;
        const f = (peak.x - a[0]) / (b[0] - a[0]), y = a[1] + f * (b[1] - a[1]), z = a[2] + f * (b[2] - a[2]);
        if (z > peak.z + 1e-8) { peak.z = z; peak.a = y; peak.b = y; }
        else if (z >= peak.z - 1e-8) { peak.a = Math.min(peak.a, y); peak.b = Math.max(peak.b, y); }
      }
    }
  }
  for (const p of peaks) p.y = (p.a + p.b) / 2;
  return { peaks, step };
}

export function straightRidge(triangles: Triangle[], lo: Point3, hi: Point3): boolean {
  const along = hi[0] - lo[0] > hi[1] - lo[1] ? 0 : Math.PI / 2;
  const { peaks } = sectionPeaks(triangles, along, 200), count = Math.ceil(0.6 * peaks.length);
  for (let i = 0; i + count <= peaks.length; i++) {
    const group = peaks.slice(i, i + count);
    if (group.some(p => !Number.isFinite(p.z))) continue;
    const zs = group.map(p => p.z);
    if (Math.max(...zs) - Math.min(...zs) > 0.1) continue;
    const mx = group.reduce((s, p) => s + p.x, 0) / count, my = group.reduce((s, p) => s + p.y, 0) / count;
    const slope = group.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / group.reduce((s, p) => s + (p.x - mx) ** 2, 0);
    if (group.every(p => Math.abs(p.y - my - slope * (p.x - mx)) / Math.hypot(1, slope) <= 0.05)) return true;
  }
  return false;
}

/** Largest skin-area height cluster at each radius, with a bounded fit of the axis location. */
export function rotationFit(samples: Sample[], lo: Point3, hi: Point3): number {
  const total = samples.reduce((s, p) => s + p.area, 0);
  const fit = (cx: number, cy: number) => {
    const bins = new Map<number, Sample[]>();
    for (const p of samples) {
      const k = Math.floor(Math.hypot(p.p[0] - cx, p.p[1] - cy) / 0.02), list = bins.get(k) ?? [];
      list.push(p); bins.set(k, list);
    }
    let matched = 0;
    for (const list of bins.values()) {
      list.sort((a, b) => a.p[2] - b.p[2]);
      let sum = 0, best = 0, j = 0;
      for (let i = 0; i < list.length; i++) {
        sum += list[i]!.area;
        while (list[i]!.p[2] - list[j]!.p[2] > 0.04) sum -= list[j++]!.area;
        best = Math.max(best, sum);
      }
      matched += best;
    }
    return Math.min(1, matched / total);
  };
  let x = (lo[0] + hi[0]) / 2, y = (lo[1] + hi[1]) / 2, best = fit(x, y);
  for (let step = Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 8, i = 0; i < 4; i++, step /= 2) {
    let next = [x, y];
    for (const [dx, dy] of [[-step, 0], [step, 0], [0, -step], [0, step]]) {
      const f = fit(x + dx!, y + dy!);
      if (f > best) { best = f; next = [x + dx!, y + dy!]; }
    }
    [x, y] = next as [number, number];
  }
  return best;
}
