import type { Dependencies, Frame, Segment, Surface } from './types.ts';
import type { CrownSummary, Point2 } from '../../model.ts';

// Mirrors judge/thresholds.json crown_flat_slope_max_deg (an owner-unset placeholder).
const CROWN_FLAT_SLOPE_MAX_DEG = 15;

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

function inside(segments: Segment[], radius_m: number) {
  let low = Infinity, high = -Infinity;
  for (const s of segments) {
    const cuts = [0, 1];
    if (s.type === 'line' && s.a[0] !== s.b[0]) cuts.push((radius_m - s.a[0]) / (s.b[0] - s.a[0]));
    if (s.type === 'arc') {
      const q = (radius_m - s.centre[0]) / s.radius_m;
      if (Math.abs(q) <= 1) for (const sign of [-1, 1]) for (let k = -2; k <= 2; k++) {
        cuts.push((sign * Math.acos(q) + 2 * k * Math.PI - s.start_rad) / s.sweep_rad);
      }
    }
    const ordered = cuts.filter(t => t >= 0 && t <= 1).sort((a, b) => a - b);
    for (let i = 1; i < ordered.length; i++) {
      const a = ordered[i - 1]!, b = ordered[i]!, t = (a + b) / 2;
      const r = s.type === 'line' ? s.a[0] + t * (s.b[0] - s.a[0]) : s.centre[0] + s.radius_m * Math.cos(s.start_rad + t * s.sweep_rad);
      if (r <= radius_m + 1e-9) { const part = measure([s], a, b); low = Math.min(low, part.low); high = Math.max(high, part.high); }
    }
  }
  return { low, high };
}

export function reportCrown(surface: Surface, frame: Frame, deps: Dependencies, tolerance_m?: number): CrownSummary | undefined {
  if (surface.kind !== 'revolve') return;
  const segments = deps.curve.segmentsOf(surface.profile), layout = frame.layout;
  const asked = measure(segments, 0, 1), built = measure(segments, layout.u_start, layout.u_end);
  const omitted_m2 = (asked.area - built.area) * surface.sweep_deg / 360;
  const summary = `Asked-for height ${(asked.high - asked.low).toFixed(6)} m; built height ${(built.high - built.low).toFixed(6)} m; ` +
    `highest point after crown cut ${built.high.toFixed(6)} m; skin left out ${omitted_m2.toFixed(6)} m2.`;
  frame.notes.push(summary);
  segments.forEach((s, i) => {
    if (s.type === 'arc') {
      const midRadius = s.centre[0] + s.radius_m * Math.cos(s.start_rad + s.sweep_rad / 2);
      frame.notes.push(`Profile arc ${i + 1}: ${midRadius >= (s.a[0] + s.b[0]) / 2 ? 'convex' : 'concave'} towards the radial exterior.`);
    }
  });
  for (const c of layout.crowns) {
    const removed = inside(segments, c.radius_m);
    const departure = Math.max(Math.abs(removed.high - c.z_m), Math.abs(removed.low - c.z_m));
    const at_m = c.u * segments.reduce((n, s) => n + s.length_m, 0);
    let offset_m = 0, radius_m = Infinity;
    for (const s of segments) {
      if (at_m >= offset_m - 1e-9 && at_m <= offset_m + s.length_m + 1e-9) {
        radius_m = s.type === 'arc' ? s.radius_m : Infinity;
      }
      offset_m += s.length_m;
    }
    const slope_deg = Math.asin(Math.min(1, c.radius_m / radius_m)) * 180 / Math.PI;
    const sagitta_m = Number.isFinite(radius_m) && slope_deg <= CROWN_FLAT_SLOPE_MAX_DEG
      ? radius_m - Math.sqrt(radius_m ** 2 - c.radius_m ** 2) : 0;
    const allowance_m = sagitta_m + (tolerance_m ?? 0);
    if (tolerance_m !== undefined && departure > allowance_m + 1e-9) throw new Error(`framing.profile: crown skin departs ${departure.toFixed(6)} m; allowance ${allowance_m.toFixed(6)} m; deviation tolerance ${tolerance_m} m; ` +
      'End the profile at the ring, lower the crown, or use a pointed cap section. ' +
      `${summary} ${frame.notes.filter(n => n.startsWith('Profile arc')).join(' ')}`);
  }
  return { asked_height_m: asked.high - asked.low, built_height_m: built.high - built.low,
    highest_after_cut_m: built.high, highest_after_cut_point_m: built.highest_point_m, omitted_area_m2: omitted_m2,
    arcs: segments.flatMap((s, i) => s.type !== 'arc' ? [] : [{ segment: i + 1,
      curvature: s.centre[0] + s.radius_m * Math.cos(s.start_rad + s.sweep_rad / 2) >= (s.a[0] + s.b[0]) / 2 ? 'convex' as const : 'concave' as const }]) };
}
