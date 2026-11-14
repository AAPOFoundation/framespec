import type { Bays, Corners, Dependencies, Fit, Pattern, Piece, Segment, Surface } from './types.ts';
import { checkCount, divisions, fitCell, intervals } from './divide.ts';
import { conePattern, distance, flatPattern, positive, insetSector, sectorBox } from './geometry.ts';

type Ruled = Exclude<Surface, { kind: 'patch' }>;
export const developed = (p: Pattern, joint_m: number) => ({ width_m: p.width_m - joint_m, length_m: p.length_m - joint_m });

function stripCount(seg: Segment, tolerance_m: number, deps: Dependencies): number {
  if (seg.type === 'line') return 1;
  const angle_deg = Math.abs(seg.sweep_rad) * 180 / Math.PI;
  const sag = (strips: number) => deps.sag({ radius_m: seg.radius_m, angle_deg, strips });
  // Stable inverse of R(1-cos(theta/2)); verify the integer boundary with the curve probe.
  const maxAngle_rad = 4 * Math.asin(Math.sqrt(Math.min(1, tolerance_m / (2 * seg.radius_m))));
  let strips = checkCount(Math.max(1, Math.ceil(Math.abs(seg.sweep_rad) / maxAngle_rad - 1e-9)));
  while (sag(strips) > tolerance_m) strips = checkCount(strips + 1);
  while (strips > 1 && sag(strips - 1) <= tolerance_m) strips--;
  return strips;
}
function maxRadius(seg: Segment): number {
  let radius_m = Math.max(seg.a[0], seg.b[0]);
  if (seg.type === 'arc') {
    const end_rad = seg.start_rad + seg.sweep_rad;
    const lo_rad = Math.min(seg.start_rad, end_rad), hi_rad = Math.max(seg.start_rad, end_rad);
    if (Math.ceil(lo_rad / (2 * Math.PI)) * 2 * Math.PI <= hi_rad) radius_m = Math.max(radius_m, seg.centre[0] + seg.radius_m);
  }
  return radius_m;
}

export function ruledPanels(s: Ruled, bays: Bays, fit: Fit, tolerance_m: number, deps: Dependencies): Piece[] {
  const segments = deps.curve.segmentsOf(s.profile), total_m = deps.curve.lengthOf(s.profile);
  const turn_rad = s.kind === 'revolve' ? s.sweep_deg * Math.PI / 180 : 0;
  const circumference_m = turn_rad * Math.max(...segments.map(maxRadius));
  const vCount = bays?.v_bays ?? (s.kind === 'extrude' ? (bays ? Math.max(1, Math.ceil(s.length_m / bays.rib_spacing_m - 1e-9)) : 1)
    : Math.max(2, Math.ceil(turn_rad / Math.PI - 1e-9), bays ? Math.ceil(circumference_m / bays.rib_spacing_m - 1e-9) : 1));
  if (s.kind === 'extrude') {
    const ceil = (x: number) => Math.max(1, Math.ceil(x - 1e-9));
    const along = ceil((s.length_m / vCount - fit.joint_m) / fit.length_m);
    const estimated = segments.reduce((sum, seg, i) => {
      const n = bays?.segment_bays?.[i] ?? (bays ? ceil(seg.length_m / bays.purlin_spacing_m) : 1);
      return sum + n * ceil((seg.length_m / n - fit.joint_m) / fit.width_m) * vCount * along;
    }, 0);
    checkCount(estimated);
  }
  const vCuts = divisions(vCount), pieces: Piece[] = [];
  let offset_m = 0;
  for (const [index, seg] of segments.entries()) {
    const start = Math.max(bays?.u_start ?? 0, offset_m / total_m);
    offset_m += seg.length_m;
    const end = Math.min(bays?.u_end ?? 1, index === segments.length - 1 ? 1 : offset_m / total_m);
    if (end <= start) continue;
    const strips = s.kind === 'revolve' ? stripCount(seg, tolerance_m, deps) : 1;
    const frameCount = bays?.segment_bays?.[index] ?? (bays ? Math.max(1, Math.ceil((end - start) * total_m / bays.purlin_spacing_m - 1e-9)) : 1);
    const frameU = bays?.u_stations ?? divisions(frameCount).map(t => start + (end - start) * t);
    // Refine each carried bay equally. Unioning two unrelated grids leaves sliver strips.
    const carried = [start, ...frameU.filter(t => t > start + 1e-12 && t < end - 1e-12), end];
    const uCuts = [start];
    for (const [a, b] of intervals(carried)) {
      const count = Math.max(1, Math.ceil(strips * (b - a) / (end - start) - 1e-9));
      uCuts.push(...divisions(count).slice(1).map(t => t === 1 ? b : a + (b - a) * t));
    }
    checkCount(pieces.length + (uCuts.length - 1) * vCount);
    for (const [u0, u1] of intervals(uCuts)) {
      let courseCuts = vCuts;
      if (s.kind === 'revolve' && bays?.v_bays) {
        // Merge whole carried bays as the circumference shrinks. Every seam stays
        // on a rafter; balanced integer groups avoid a one-bay sliver at the seam.
        const radius_m = Math.max(...[u0, (u0 + u1) / 2, u1].map(u => Math.hypot(...deps.surface.point(s, u, 0).slice(0, 2))));
        const group = Math.max(1, Math.min(Math.floor((fit.width_m + fit.joint_m) / (radius_m * turn_rad / vCount)),
          Math.floor((2 * Math.PI / 3) / (turn_rad / vCount))));
        const groups = Math.ceil(vCount / group);
        courseCuts = Array.from({ length: groups + 1 }, (_, i) => Math.round(i * vCount / groups) / vCount);
      }
      for (const [v0, v1] of intervals(courseCuts)) {
      const cell = fitCell([u0, v0, u1, v1], fit, ([a, b, c, d]) => {
        const at = (u: number, v: number) => deps.surface.point(s, u, v);
        let corners: Corners;
        let pattern: Pattern;
        if (s.kind === 'extrude') {
          corners = [at(a, b), at(c, b), at(c, d), at(a, d)];
          if (seg.type === 'line') {
            pattern = flatPattern(corners);
            return { kind: 'flat', corners, developed: developed(pattern, fit.joint_m), area_m2: pattern.area_m2 };
          }
          const width_m = (c - a) * total_m, length_m = distance(corners[0], corners[3]);
          pattern = { width_m, length_m, area_m2: width_m * length_m };
          return { kind: 'cylinder', radius_m: seg.radius_m, corners,
            developed: developed(pattern, fit.joint_m), area_m2: pattern.area_m2 };
        }
        corners = [at(a, b), at(a, d), at(c, d), at(c, b)];
        const radius = (i: number) => Math.hypot(corners[i]![0], corners[i]![1]);
        // Start on the larger ring: its azimuth remains defined even when the other edge is the apex.
        if (radius(0) < radius(3)) corners = [corners[3], corners[2], corners[1], corners[0]];
        pattern = conePattern(radius(0), radius(3), distance(corners[0], corners[3]), (d - b) * turn_rad);
        if (!pattern.sector) return { kind: 'cylinder', corners, radius_m: radius(0),
          developed: developed(pattern, fit.joint_m), area_m2: pattern.area_m2 };
        return { kind: 'cone', corners, sector: pattern.sector,
          developed: sectorBox(insetSector(pattern.sector, fit.joint_m)), area_m2: pattern.area_m2 };
      }, s.kind === 'extrude');
      checkCount(pieces.length + cell.length);
      if (s.kind === 'revolve' && bays?.v_bays) for (const p of cell) if ('corners' in p) for (const c of p.corners) {
        let angle = Math.atan2(c[1], c[0]); if (angle < -1e-9) angle += 2 * Math.PI;
        const bay = angle / turn_rad * vCount;
        if (Math.abs(bay - Math.round(bay)) > 1e-7) throw new Error('panels.max_width_m: sheet subdivision leaves a seam along the ribs unsupported; reduce frame_set rib_spacing_m to the usable panel width');
      }
      pieces.push(...cell);
      }
    }
  }
  positive(pieces.length, 'items');
  return pieces;
}
