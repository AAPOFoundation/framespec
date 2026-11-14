import type { Dependencies, Frame, Segment, Surface } from './types.ts';
import type { CrownSummary, Point2 } from '../../model.ts';

// Mirrors judge/thresholds.json crown_flat_slope_max_deg (an owner-unset placeholder).
const CROWN_FLAT_SLOPE_MAX_DEG = 15;
/** A crown arc counts as axis-centred when its centre lies within this multiple of the profile surface
 * tolerance (cladding.surface_tolerance_m) of the revolve axis. Exact centres are unreachable from typed
 * numbers: a dome radius rounded to 1 mm moves the centre about 0.1 mm off the axis, far below any cut the
 * cladding can show. The judge's crown-cap check must use this same rule and this same constant; its
 * present 1e-9 m test is the known disagreement, to be fixed in a judge package. Arcs of "one radius" and
 * "one centre height" are compared with the same tolerance. */
export const CROWN_AXIS_CENTRE_TOLERANCE_FACTOR = 1;
export const axisCentred = (centre_x_m: number, surface_tolerance_m: number) =>
  Math.abs(centre_x_m) <= CROWN_AXIS_CENTRE_TOLERANCE_FACTOR * surface_tolerance_m;

// Extrema and surface-of-revolution area are analytic, including interior arc extrema.
function measure(segments: Segment[], lo: number, hi: number) {
  const length = segments.reduce((n, s) => n + s.length_m, 0);
  let offset = 0, low = Infinity, high = -Infinity, area = 0;
  let highest_point_m: Point2 = [0, 0];
  for (const s of segments) {
    const a = Math.max(0, (lo * length - offset) / s.length_m);
    const b = Math.min(1, (hi * length - offset) / s.length_m);
    offset += s.length_m;
    if (b < a) continue;
    const z = (t: number) => s.type === 'line' ? s.a[1] + t * (s.b[1] - s.a[1]) :
      s.centre[1] + s.radius_m * Math.sin(s.start_rad + t * s.sweep_rad);
    const candidates = [a, b];
    if (s.type === 'arc') for (let k = -4; k <= 4; k++) {
      const t = (Math.PI / 2 + k * Math.PI - s.start_rad) / s.sweep_rad;
      if (t > a && t < b) candidates.push(t);
    }
    low = Math.min(low, ...candidates.map(z));
    for (const t of candidates) if (z(t) > high) {
      high = z(t);
      highest_point_m = [s.type === 'line' ? s.a[0] + t * (s.b[0] - s.a[0]) :
        s.centre[0] + s.radius_m * Math.cos(s.start_rad + t * s.sweep_rad), high];
    }
    const integral = s.type === 'line' ? (b - a) * (s.a[0] + (a + b) * (s.b[0] - s.a[0]) / 2) :
      (b - a) * s.centre[0] + s.radius_m / s.sweep_rad *
        (Math.sin(s.start_rad + b * s.sweep_rad) - Math.sin(s.start_rad + a * s.sweep_rad));
    area += 2 * Math.PI * s.length_m * integral;
  }
  return { low, high, area, highest_point_m };
}

export function reportCrown(surface: Surface, frame: Frame, deps: Dependencies, tolerance_m?: number): CrownSummary | undefined {
  if (surface.kind !== 'revolve') return;
  const segments = deps.curve.segmentsOf(surface.profile), layout = frame.layout;
  const asked = measure(segments, 0, 1), built = measure(segments, layout.u_start, layout.u_end);
  const omitted_m2 = (asked.area - built.area) * surface.sweep_deg / 360;
  const summary = `Asked-for height ${(asked.high - asked.low).toFixed(6)} m; built height ${(built.high - built.low).toFixed(6)} m; ` +
    `highest point after crown cut ${built.high.toFixed(6)} m; skin left out ${omitted_m2.toFixed(6)} m2.`;
  frame.notes.push(summary);
  const concave: number[] = [];
  segments.forEach((s, i) => {
    if (s.type === 'arc') {
      const midRadius = s.centre[0] + s.radius_m * Math.cos(s.start_rad + s.sweep_rad / 2), convex = midRadius >= (s.a[0] + s.b[0]) / 2;
      if (!convex) concave.push(i + 1);
      frame.notes.push(`Profile arc ${i + 1}: ${convex ? 'convex' : 'concave'} towards the radial exterior.`);
    }
  });
  for (const c of layout.crowns) {
    // Only the skin between the ring and the axis end it closes is omitted; the rest of the profile is built.
    const fromStart = c.u === layout.u_start, total_m = segments.reduce((n, s) => n + s.length_m, 0);
    const lo = fromStart ? 0 : c.u, hi = fromStart ? c.u : 1;
    const removed = measure(segments, lo, hi);
    const departure = Math.max(Math.abs(removed.high - c.z_m), Math.abs(removed.low - c.z_m));
    const omitted: Segment[] = [];
    let offset_m = 0;
    for (const s of segments) {
      if (Math.min(offset_m + s.length_m, hi * total_m) - Math.max(offset_m, lo * total_m) > 1e-9) omitted.push(s);
      offset_m += s.length_m;
    }
    const first = omitted[0], radius_m = first?.type === 'arc' ? first.radius_m : Infinity;
    const centre_tolerance_m = tolerance_m ?? 0;
    const circular = omitted.length > 0 && omitted.every(s => s.type === 'arc' && axisCentred(s.centre[0], centre_tolerance_m) &&
      axisCentred(s.radius_m - radius_m, centre_tolerance_m) && axisCentred(s.centre[1] - (first as Extract<Segment, { type: 'arc' }>).centre[1], centre_tolerance_m));
    const slope_deg = Number.isFinite(radius_m) && c.radius_m <= radius_m ? Math.asin(c.radius_m / radius_m) * 180 / Math.PI : 90;
    const sagitta_m = circular && slope_deg <= CROWN_FLAT_SLOPE_MAX_DEG ? radius_m - Math.sqrt(radius_m ** 2 - c.radius_m ** 2) : 0;
    const allowance_m = sagitta_m + (tolerance_m ?? 0);
    if (tolerance_m !== undefined && departure > allowance_m + 1e-9) {
      const reason = !circular ? 'crown not one arc centred on the axis: no sagitta' :
        slope_deg > CROWN_FLAT_SLOPE_MAX_DEG ? `ring slope ${slope_deg.toFixed(1)} deg exceeds the ${CROWN_FLAT_SLOPE_MAX_DEG} deg sagitta limit` :
          'cap sagitta plus tolerance';
      // Kept inside the 300-byte refusal: every figure is whole, and the remedy is last.
      throw new Error(`framing.profile: crown skin departs ${departure.toFixed(6)} m; allowance ${allowance_m.toFixed(6)} m (${reason}${concave.length ? `; arc ${concave.join(',')} concave` : ''}); ` +
        `asked ${(asked.high - asked.low).toFixed(3)} m, built ${(built.high - built.low).toFixed(3)} m, skin left out ${omitted_m2.toFixed(2)} m2; ` +
        'lower the crown, use a smaller purlin_section (smaller ring) or end the profile at the ring');
    }
  }
  return { asked_height_m: asked.high - asked.low, built_height_m: built.high - built.low,
    highest_after_cut_m: built.high, highest_after_cut_point_m: built.highest_point_m, omitted_area_m2: omitted_m2,
    arcs: segments.flatMap((s, i) => s.type !== 'arc' ? [] : [{ segment: i + 1,
      curvature: s.centre[0] + s.radius_m * Math.cos(s.start_rad + s.sweep_rad / 2) >= (s.a[0] + s.b[0]) / 2 ? 'convex' as const : 'concave' as const }]) };
}
