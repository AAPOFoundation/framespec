import type { Dependencies, Layout, Surface } from './types.ts';

/** Trim axis endpoints at the first crossing of the crown radius; retain the original surface parameters. */
export function crown(surface: Surface, radius_m: number, deps: Dependencies): Layout {
  const layout: Layout = { u_start: 0, u_end: 1, crowns: [] };
  if (surface.kind !== 'revolve') return layout;
  const segments = deps.curve.segmentsOf(surface.profile), total_m = deps.curve.lengthOf(surface.profile);
  const roots: number[] = [];
  let offset_m = 0;
  for (const seg of segments) {
    const ts: number[] = [];
    if (seg.type === 'line') {
      if (seg.a[0] !== seg.b[0]) ts.push((radius_m - seg.a[0]) / (seg.b[0] - seg.a[0]));
    } else {
      const cosine = (radius_m - seg.centre[0]) / seg.radius_m;
      if (Math.abs(cosine) <= 1) for (const sign of [-1, 1]) for (let k = -2; k <= 2; k++) {
        ts.push((sign * Math.acos(cosine) + k * 2 * Math.PI - seg.start_rad) / seg.sweep_rad);
      }
    }
    for (const t of ts) if (t >= 0 && t <= 1) roots.push((offset_m + t * seg.length_m) / total_m);
    offset_m += seg.length_m;
  }
  roots.sort((a, b) => a - b);
  const endpoints = [segments[0]!.a[0], segments.at(-1)!.b[0]];
  for (const end of [0, 1] as const) if (Math.abs(endpoints[end]!) < 1e-9) {
    const u = end === 0 ? roots[0] : roots.at(-1);
    if (u === undefined) throw new Error(`framing.profile: crown radius ${radius_m} m exceeds this roof; enlarge the profile radii`);
    if (end === 0) layout.u_start = u; else layout.u_end = u;
    layout.crowns.push({ u, radius_m, z_m: deps.surface.point(surface, u, 0)[2], sweep_deg: surface.sweep_deg });
  }
  if (layout.u_start >= layout.u_end) throw new Error('framing.profile: crown openings consume the roof; enlarge the profile radii');
  return layout;
}
