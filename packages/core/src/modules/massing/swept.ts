import type { CurveProfile, Point3, Surface } from '../../model.ts';
import type { Brief, Dependency, Opening, OpeningMeasure } from './types.ts';
import { bearing, compass, dimensions, radians, round } from './types.ts';
type Interval = [number, number];
type Segment = { type: 'line' | 'arc'; a: [number, number]; b: [number, number]; centre: [number, number]; radius_m: number; start_rad: number; sweep_rad: number };
const merge = (input: Interval[]): Interval[] => {
  const out: Interval[] = [];
  for (const x of input.filter(x => x[1] - x[0] > 1e-10).sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1); if (last && x[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], x[1]); else out.push([...x]);
  }
  return out;
};
const subtract = (all: Interval[], cut: Interval[]) => cut.reduce((rows, [a, b]) => rows.flatMap(([c, d]): Interval[] =>
  b <= c || a >= d ? [[c, d]] : [...(c < a ? [[c, a] as Interval] : []), ...(b < d ? [[b, d] as Interval] : [])]), all);
const at = (s: Segment, t: number): [number, number] => s.type === 'line' ?
  [s.a[0] + t * (s.b[0] - s.a[0]), s.a[1] + t * (s.b[1] - s.a[1])] :
  [s.centre[0] + s.radius_m * Math.cos(s.start_rad + t * s.sweep_rad), s.centre[1] + s.radius_m * Math.sin(s.start_rad + t * s.sweep_rad)];
function cuts(s: Segment, h?: number): number[] {
  const list = [0, 1];
  if (s.type === 'line') { if (h !== undefined && s.a[1] !== s.b[1]) list.push((h - s.a[1]) / (s.b[1] - s.a[1])); }
  else {
    const angles = [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2];
    if (h !== undefined && Math.abs((h - s.centre[1]) / s.radius_m) <= 1) {
      const a = Math.asin((h - s.centre[1]) / s.radius_m); angles.push(a, Math.PI - a);
    }
    for (const a of angles) for (let k = -2; k <= 2; k++) list.push((a + 2 * k * Math.PI - s.start_rad) / s.sweep_rad);
  }
  return [...new Set(list.filter(t => t >= 0 && t <= 1))].sort((a, b) => a - b);
}
export function section(profile: CurveProfile, curve: Dependency['api']) {
  const segments: Segment[] = curve.segmentsOf(profile), points = segments.flatMap(s => cuts(s).map(t => at(s, t)));
  const intervals = (h?: number) => merge(segments.flatMap(s => {
    const ts = cuts(s, h), out: Interval[] = [];
    for (let i = 1; i < ts.length; i++) if (h === undefined || at(s, (ts[i - 1]! + ts[i]!) / 2)[1] < h - 1e-10) {
      const x = at(s, ts[i - 1]!)[0], y = at(s, ts[i]!)[0]; out.push([Math.min(x, y), Math.max(x, y)]);
    }
    return out;
  }));
  const cover = intervals(), usable = (h: number) => subtract(cover, intervals(h));
  const width = (h: number) => usable(h).reduce((n, [a, b]) => n + b - a, 0);
  const widest = (h: number) => Math.max(0, ...usable(h).map(([a, b]) => b - a));
  const high = Math.max(...points.map(p => p[1])), low = Math.min(...points.map(p => p[1]));
  const maxHeight = (w: number, radial = false) => {
    let a = 0, b = high;
    for (let i = 0; i < 40; i++) { const m = (a + b) / 2, clear = radial ? Math.max(0, ...usable(m).map(x => x[1])) : widest(m); if (clear >= w) a = m; else b = m; }
    return a;
  };
  // Integrate the silhouette by exact-segment sections; midpoint integration is bounded and deterministic.
  const silhouette = Array.from({ length: 2048 }, (_, i) => width(low + (i + 0.5) * (high - low) / 2048)).reduce((a, b) => a + b, 0) * (high - low) / 2048;
  return { cover, usable, width, widest, high, low, points, maxHeight, silhouette };
}
export function swept(surface: Extract<Surface, { kind: 'extrude' | 'revolve' }>, curve: Dependency['api'], north: number, h: number) {
  const s = section(surface.profile, curve), revolving = surface.kind === 'revolve';
  const area = (rows: Interval[]) => rows.reduce((v, [a, b]) => v + (revolving ? (b * b - a * a) * radians(surface.sweep_deg) / 2 : (b - a) * surface.length_m), 0);
  const points: Point3[] = [];
  for (const [x, z] of s.points) {
    if (!revolving) for (const y of [0, surface.length_m]) points.push(compass([x, y, z], north));
    else {
      const angles = [0, surface.sweep_deg];
      for (let k = -4; k <= 8; k++) { const a = north + k * 90; if (a > 0 && a < surface.sweep_deg) angles.push(a); }
      for (const a of angles) points.push(compass([x * Math.cos(radians(a)), x * Math.sin(radians(a)), z], north));
    }
  }
  const opening = (o: Opening): OpeningMeasure => {
    const d = dimensions(o), top = d.sill_m + d.height_m, delta = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
    let w = 0, height = 0;
    if (!revolving && o.side !== 'top' && Math.min(delta(bearing[o.side], north), delta(bearing[o.side], north + 180)) < 1e-7) {
      w = s.widest(top); height = Math.max(0, s.maxHeight(d.width_m) - d.sill_m);
    } else if (revolving && o.side === 'top') {
      const r = Math.min(...s.cover.map(x => x[0]));
      w = 2 * Math.sqrt(Math.max(0, r * r - (d.height_m / 2) ** 2));
      height = 2 * Math.sqrt(Math.max(0, r * r - (d.width_m / 2) ** 2));
    } else if (revolving && surface.sweep_deg < 360 && delta(bearing[o.side], north - 90 - surface.sweep_deg / 2) < 1e-7) {
      const factor = 2 * Math.sin(radians(360 - surface.sweep_deg) / 2);
      w = factor * Math.max(0, ...s.usable(top).map(x => x[1]));
      height = Math.max(0, s.maxHeight(d.width_m / factor, true) - d.sill_m);
    }
    // M5: a passage must land on usable floor at the brief's headroom, even when the opening itself is lower.
    const lands = s.usable(h).some(([a, b]) => b > a);
    const pass = lands && w + 1e-8 >= d.width_m && height + 1e-8 >= d.height_m;
    return { id: o.id, side: o.side, pass, clear_width_m: pass ? round(w) : 0, clear_height_m: pass ? round(height) : 0, sill_m: 0 };
  };
  return { ...s, footprint: area(s.cover), usableArea: area(s.usable(h)), points, opening };
}
