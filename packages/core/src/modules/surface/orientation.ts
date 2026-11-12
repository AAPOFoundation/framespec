import type { CurveApi, Surface } from './types.ts';
import { cross, extrema } from './math.ts';
import { patchJet } from './patch.ts';

/** One sign for the whole surface, independent of the evaluation parameters. */
export function exteriorSign(s: Surface, curve: CurveApi): number {
  if (s.kind === 'patch') {
    const j = patchJet(s, 0.5, 0.5);
    return cross(j.du, j.dv)[2] < 0 ? -1 : 1;
  }
  let top: { x: number; z: number; nx: number; nz: number } | undefined;
  for (const seg of curve.segmentsOf(s.profile)) {
    const ts = seg.type === 'arc' ? extrema(seg.start_rad, seg.sweep_rad) : [0, 1];
    for (const t of ts) {
      let x: number, z: number, nx: number, nz: number;
      if (seg.type === 'arc') {
        const angle = seg.start_rad + t * seg.sweep_rad, sign = Math.sign(seg.sweep_rad);
        x = seg.centre[0] + seg.radius_m * Math.cos(angle);
        z = seg.centre[1] + seg.radius_m * Math.sin(angle);
        nx = -sign * Math.cos(angle); nz = -sign * Math.sin(angle);
      } else {
        x = seg.a[0] + t * (seg.b[0] - seg.a[0]); z = seg.a[1] + t * (seg.b[1] - seg.a[1]);
        nx = -(seg.b[1] - seg.a[1]) / seg.length_m; nz = (seg.b[0] - seg.a[0]) / seg.length_m;
      }
      if (t === 0) [x, z] = seg.a;
      if (t === 1) [x, z] = seg.b;
      // Equal-height maxima are resolved by x, not by the drawing order.
      if (!top || z > top.z + 1e-12 || (Math.abs(z - top.z) <= 1e-12 && x < top.x)) top = { x, z, nx, nz };
    }
  }
  const p = top!;
  if (Math.abs(p.nz) > 1e-12) return Math.sign(p.nz);
  if (s.kind === 'revolve') return p.nx < 0 ? -1 : 1;
  const a = s.profile.start, b = s.profile.segments.at(-1)!.to;
  const away = p.nx * (p.x - (a[0] + b[0]) / 2) + p.nz * (p.z - (a[1] + b[1]) / 2);
  if (Math.abs(away) > 1e-12) return Math.sign(away);
  // A vertical straight extrusion has no geometrically distinguished side.
  return p.nx < 0 ? -1 : 1;
}
