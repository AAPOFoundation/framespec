import type { Point3 } from '../../model.ts';
import type { Document, Get, Triangle } from './types.ts';
import { bounds, compass } from './types.ts';
export type Sample = { p: Point3; normal: Point3; area: number; projected: number; k1: number; k2: number };
export type Skin = { triangles: Triangle[]; samples: Sample[]; handles: number; boundary: Point3[][] };
const sub = (a: Point3, b: Point3): Point3 => a.map((x, i) => x - b[i]!) as Point3;
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const triangleArea = (t: Triangle) => Math.hypot(...cross(sub(t[1], t[0]), sub(t[2], t[0]))) / 2;
export function skin(doc: Document, get: Get, north: number): Skin {
  const raw = doc.surface, triangles: Triangle[] = [], samples: Sample[] = [], boundary: Point3[][] = [];
  if (raw.kind === 'triangles') {
    for (const t of raw.triangles) {
      const tri = t.map(p => compass(p, north)) as Triangle, n = cross(sub(tri[1], tri[0]), sub(tri[2], tri[0])), len = Math.hypot(...n);
      triangles.push(tri); samples.push({ p: tri[0].map((_, k) => (tri[0][k]! + tri[1][k]! + tri[2][k]!) / 3) as Point3,
        normal: n.map(x => x / len) as Point3, area: len / 2, projected: Math.abs(n[2]) / 2, k1: 0, k2: 0 });
    }
    return { triangles, samples, handles: raw.handles ?? 0, boundary };
  }
  const cage = raw.kind === 'cage', mod = get(cage ? 'cage' : 'surface'), surface = cage ? raw : mod.api.normalise(raw.kind === 'formfind' ? { kind: 'patch', control: raw.control } : raw);
  const faces: string[] = cage ? mod.api.cage(surface).faces.map((f: { id: string }) => f.id) : [''];
  // Cage currently exposes evaluation through its public probes; geometry still arrives solely through init(get).
  const point = (face: string, u: number, v: number): Point3 => compass(cage ? mod.probes!['cage.point']!({ surface, face, at: [u, v] }) : mod.api.point(surface, u, v), north);
  const n = cage ? 16 : raw.kind === 'patch' ? 128 : 96;
  const edgeMap = new Map<string, Point3[]>();
  for (const face of faces) {
    const grid = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => point(face, i / n, j / n)));
    for (const row of [grid[0]!, grid[n]!, grid.map(r => r[0]!), grid.map(r => r[n]!)]) {
      const ends = [row[0], row.at(-1)].map(p => p!.map(x => x.toFixed(6)).join(',')).sort().join('/');
      if (edgeMap.has(ends)) edgeMap.delete(ends); else edgeMap.set(ends, row);
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const a = grid[i]![j]!, b = grid[i + 1]![j]!, c = grid[i + 1]![j + 1]!, d = grid[i]![j + 1]!;
      const first: Triangle = [a, b, c], second: Triangle = [a, c, d]; triangles.push(first, second);
      const at = [(i + 0.5) / n, (j + 0.5) / n], q = { surface, face, at };
      const curvature = cage ? mod.probes!['cage.curvature']!(q) : mod.api.curvature(surface, ...at);
      const normal = compass(cage ? mod.probes!['cage.normal']!(q) : mod.api.normal(surface, ...at), north);
      const area = triangleArea(first) + triangleArea(second);
      samples.push({ p: point(face, ...at as [number, number]), normal, area, projected: area * Math.abs(normal[2]),
        k1: curvature.k1_per_m ?? 0, k2: curvature.k2_per_m ?? 0 });
    }
  }
  boundary.push(...edgeMap.values());
  return { triangles, samples, handles: cage ? mod.api.measure(surface).handles : 0, boundary };
}
export type Raster = {
  n: number; lo: Point3; hi: Point3; dx: number; dy: number; bottom: Float64Array; top: Float64Array;
  footprint: number; usable: number; courtyard: number; point: (i: number) => Point3;
};
/** Vertical ray raster: retain the lowest and highest triangle intersections, never count overlapping projections twice. */
export function raster(triangles: Triangle[], headroom: number, n = 384): Raster {
  const [lo, hi] = bounds(triangles.flat()), dx = (hi[0] - lo[0]) / n, dy = (hi[1] - lo[1]) / n;
  const bottom = new Float64Array(n * n).fill(Infinity), top = new Float64Array(n * n).fill(-Infinity);
  for (const [a, b, c] of triangles) {
    const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(den) < 1e-14) continue;
    const x0 = Math.max(0, Math.ceil((Math.min(a[0], b[0], c[0]) - lo[0]) / dx - 0.5));
    const x1 = Math.min(n - 1, Math.floor((Math.max(a[0], b[0], c[0]) - lo[0]) / dx - 0.5));
    const y0 = Math.max(0, Math.ceil((Math.min(a[1], b[1], c[1]) - lo[1]) / dy - 0.5));
    const y1 = Math.min(n - 1, Math.floor((Math.max(a[1], b[1], c[1]) - lo[1]) / dy - 0.5));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = lo[0] + (x + 0.5) * dx, py = lo[1] + (y + 0.5) * dy;
      const u = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / den;
      const v = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / den;
      if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
      const z = u * a[2] + v * b[2] + (1 - u - v) * c[2], k = y * n + x;
      bottom[k] = Math.min(bottom[k]!, z); top[k] = Math.max(top[k]!, z);
    }
  }
  let covered = 0, usable = 0;
  for (const z of bottom) if (Number.isFinite(z)) { covered++; if (z >= headroom - 1e-8) usable++; }
  const outside = new Uint8Array(n * n), queue: number[] = [];
  const add = (i: number) => { if (!outside[i] && !Number.isFinite(bottom[i])) { outside[i] = 1; queue.push(i); } };
  for (let i = 0; i < n; i++) { add(i); add((n - 1) * n + i); add(i * n); add(i * n + n - 1); }
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q]!, x = k % n, y = Math.floor(k / n);
    if (x) add(k - 1); if (x < n - 1) add(k + 1); if (y) add(k - n); if (y < n - 1) add(k + n);
  }
  const cell = dx * dy;
  return { n, lo, hi, dx, dy, bottom, top, footprint: covered * cell, usable: usable * cell,
    courtyard: (n * n - covered - queue.length) * cell,
    point: (k: number) => [lo[0] + (k % n + 0.5) * dx, lo[1] + (Math.floor(k / n) + 0.5) * dy, bottom[k]!] };
}
