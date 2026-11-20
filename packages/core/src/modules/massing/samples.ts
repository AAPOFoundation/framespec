import type { Point3, Surface } from '../../model.ts';
import type { Get } from './types.ts';
export type Sample = { p: Point3; normal: Point3; area: number; k1: number; k2: number };
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Point3, b: Point3) => a.reduce((sum, x, i) => sum + x * b[i]!, 0);

/** Midpoint quadrature of skin area and principal curvatures, inside each smooth face. */
export function sampleSurface(point: (u: number, v: number) => Point3, n: number): Sample[] {
  const out: Sample[] = [], h = 1e-4;
  const d1 = (a: Point3, b: Point3) => a.map((x, k) => (x - b[k]!) / (2 * h)) as Point3;
  const d2 = (a: Point3, p: Point3, b: Point3) => a.map((x, k) => (x - 2 * p[k]! + b[k]!) / (h * h)) as Point3;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const u = (i + 0.5) / n, v = (j + 0.5) / n, p = point(u, v);
    const up = point(u + h, v), um = point(u - h, v), vp = point(u, v + h), vm = point(u, v - h);
    const su = d1(up, um), sv = d1(vp, vm), N = cross(su, sv), jac = Math.hypot(...N);
    if (!(jac > 1e-12)) continue;
    const normal = N.map(x => x / jac) as Point3, suu = d2(up, p, um), svv = d2(vp, p, vm);
    const pp = point(u + h, v + h), pm = point(u + h, v - h), mp = point(u - h, v + h), mm = point(u - h, v - h);
    const suv = pp.map((x, k) => (x - pm[k]! - mp[k]! + mm[k]!) / (4 * h * h)) as Point3;
    const E = dot(su, su), F = dot(su, sv), G = dot(sv, sv), L = dot(suu, normal), M = dot(suv, normal), Q = dot(svv, normal), den = E * G - F * F;
    const H = (E * Q - 2 * F * M + G * L) / (2 * den), K = (L * Q - M * M) / den, root = Math.sqrt(Math.max(0, H * H - K));
    out.push({ p, normal, k1: H + root, k2: H - root, area: jac / (n * n) });
  }
  return out;
}

/** Sweeps use equal-angle arc samples and equal-length line samples, weighted by swept skin area. */
export function sampleSweep(surface: Extract<Surface, { kind: 'extrude' | 'revolve' }>, get: Get): Sample[] {
  const out: Sample[] = [], revolving = surface.kind === 'revolve', sweep = (revolving ? surface.sweep_deg : 360) * Math.PI / 180;
  for (const s of get('curve').api.segmentsOf(surface.profile)) {
    const arc = s.type === 'arc', n = arc ? Math.ceil(Math.abs(s.sweep_rad) / (0.5 * Math.PI / 180)) : 64, m = revolving ? 128 : 64;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, a = arc ? s.start_rad + t * s.sweep_rad : 0, sign = arc ? Math.sign(s.sweep_rad) : 0;
      const length = arc ? s.radius_m * Math.abs(s.sweep_rad) : Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
      const x = arc ? s.centre[0] + s.radius_m * Math.cos(a) : s.a[0] + t * (s.b[0] - s.a[0]);
      const z = arc ? s.centre[1] + s.radius_m * Math.sin(a) : s.a[1] + t * (s.b[1] - s.a[1]);
      const dx = arc ? -sign * Math.sin(a) : (s.b[0] - s.a[0]) / length, dz = arc ? sign * Math.cos(a) : (s.b[1] - s.a[1]) / length;
      for (let j = 0; j < m; j++) {
        const angle = sweep * (j + 0.5) / m, c = Math.cos(angle), sn = Math.sin(angle);
        out.push({ p: revolving ? [x * c, x * sn, z] : [x, surface.length_m * (j + 0.5) / m, z],
          normal: revolving ? [-dz * c, -dz * sn, dx] : [-dz, 0, dx], k1: arc ? sign / s.radius_m : 0,
          k2: revolving && x > 1e-12 ? dz / x : 0, area: length / n * (revolving ? x * Math.abs(sweep) : surface.length_m) / m });
      }
    }
  }
  return out;
}
