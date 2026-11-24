import type { Point3 } from '../../model.ts';
import type { Document, Get, Triangle } from './types.ts';
import { bounds, compass } from './types.ts';
import { sampleSurface, sampleSweep } from './samples.ts';
import type { Sample } from './samples.ts';
export type Skin = { triangles: Triangle[]; samples: Sample[] };
const sub = (a: Point3, b: Point3): Point3 => a.map((x, i) => x - b[i]!) as Point3;
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const triangleArea = (t: Triangle) => Math.hypot(...cross(sub(t[1], t[0]), sub(t[2], t[0]))) / 2;
export function skin(doc: Document, get: Get, north: number): Skin {
  const raw = doc.surface, triangles: Triangle[] = [], samples: Sample[] = [];
  const gridMesh = (grid: Point3[][]) => {
    for (let i = 1; i < grid.length; i++) for (let j = 1; j < grid[i]!.length; j++) {
      const a = grid[i - 1]![j - 1]!, b = grid[i]![j - 1]!, c = grid[i]![j]!, d = grid[i - 1]![j]!;
      triangles.push([a, b, c], [a, c, d]);
    }
  };
  if (raw.kind === 'triangles') {
    for (const t of raw.triangles) {
      const tri = t.map(p => compass(p, north)) as Triangle, n = cross(sub(tri[1], tri[0]), sub(tri[2], tri[0])), len = Math.hypot(...n);
      triangles.push(tri);
      if (len > 0) samples.push({ p: tri[0].map((_, k) => (tri[0][k]! + tri[1][k]! + tri[2][k]!) / 3) as Point3,
        normal: n.map(x => x / len) as Point3, area: len / 2, k1: 0, k2: 0 });
    }
  } else if (raw.kind === 'extrude' || raw.kind === 'revolve') {
    const profile: number[][] = [], revolving = raw.kind === 'revolve', step = revolving ? 1 : 0.5;
    for (const s of get('curve').api.segmentsOf(raw.profile)) {
      if (!profile.length) profile.push(s.a);
      const count = s.type === 'line' ? 1 : Math.max(1, Math.ceil(Math.abs(s.sweep_rad) * 180 / Math.PI / step));
      for (let i = 1; i <= count; i++) {
        const angle = s.start_rad + s.sweep_rad * i / count;
        profile.push(i === count ? s.b : [s.centre[0] + s.radius_m * Math.cos(angle), s.centre[1] + s.radius_m * Math.sin(angle)]);
      }
    }
    const count = revolving ? Math.ceil(raw.sweep_deg) : 1;
    gridMesh(profile.map(([x, z]) => Array.from({ length: count + 1 }, (_, i) => {
      const angle = revolving && !(i === count && raw.sweep_deg === 360) ? raw.sweep_deg * Math.PI / 180 * i / count : 0;
      return compass(revolving ? [x! * Math.cos(angle), x! * Math.sin(angle), z!] : [x!, raw.length_m * i, z!], north);
    })));
    samples.push(...sampleSweep(raw, get).map(s => ({ ...s, p: compass(s.p, north), normal: compass(s.normal, north) })));
  } else {
    const cage = raw.kind === 'cage', mod = get(cage ? 'cage' : 'surface');
    const surface = cage ? raw : mod.api.normalise(raw.kind === 'formfind' ? { kind: 'patch', control: raw.control } : raw);
    const faces: string[] = cage ? mod.api.cage(surface).faces.map((f: { id: string }) => f.id) : [''];
    for (const face of faces) {
      const onFace = cage ? mod.api.facePoint(surface, face) : undefined;
      const point = (u: number, v: number): Point3 => compass(cage ?
        onFace(u, v) : mod.api.point(surface, u, v), north);
      const n = cage ? 48 : 256;
      gridMesh(Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => point(i / n, j / n))));
      samples.push(...sampleSurface(point, cage ? 24 : 128));
    }
  }
  return { triangles, samples };
}
export type Raster = {
  n: number; lo: Point3; hi: Point3; dx: number; dy: number; bottom: Float64Array; top: Float64Array;
  footprint: number; usable: number; courtyard: number; handles: number; flat: Uint8Array; point: (i: number) => Point3;
};
/** Vertical ray raster: retain the lowest and highest triangle intersections, never count overlapping projections twice. */
export function raster(triangles: Triangle[], headroom: number, n = 384): Raster {
  const [lo, hi] = bounds(triangles.flat()), dx = (hi[0] - lo[0]) / n, dy = (hi[1] - lo[1]) / n;
  const bottom = new Float64Array(n * n).fill(Infinity), top = new Float64Array(n * n).fill(-Infinity);
  const flat = new Uint8Array(n * n);
  for (const [a, b, c] of triangles) {
    const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(den) < 1e-14) continue;
    const normal = cross(sub(b, a), sub(c, a)), isFlat = Math.abs(normal[2]) / Math.hypot(...normal) >= Math.cos(10 * Math.PI / 180);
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
      if (isFlat) flat[k] = 1;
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
  const cell = dx * dy, courtyard = (n * n - covered - queue.length) * cell;
  let handles = 0;
  for (let i = 0; i < n * n; i++) if (!outside[i] && !Number.isFinite(bottom[i])) {
    handles++; const start = queue.length; add(i);
    for (let q = start; q < queue.length; q++) {
      const k = queue[q]!, x = k % n, y = Math.floor(k / n);
      if (x) add(k - 1); if (x < n - 1) add(k + 1); if (y) add(k - n); if (y < n - 1) add(k + n);
    }
  }
  return { n, lo, hi, dx, dy, bottom, top, footprint: covered * cell, usable: usable * cell,
    courtyard, handles, flat,
    point: (k: number) => [lo[0] + (k % n + 0.5) * dx, lo[1] + (Math.floor(k / n) + 0.5) * dy, bottom[k]!] };
}
