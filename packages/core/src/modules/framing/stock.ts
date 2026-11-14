import type { Member, Point3 } from '../../model.ts';
import type { Frame } from './types.ts';
import { distance, member } from './geometry.ts';

export const count = (ratio: number): number => Math.max(1, Math.ceil(ratio - 1e-9));
export function guard(count: number): void {
  if (!Number.isSafeInteger(count) || count > 20_000) {
    throw new Error(`framing.rib_spacing_m: member count ${count} exceeds limit 20000; increase rib_spacing_m or purlin_spacing_m, or reduce the surface`);
  }
}
const sub = (a: Point3, b: Point3): Point3 => a.map((v, i) => v - b[i]!) as Point3;
const dot = (a: Point3, b: Point3): number => a.reduce((s, v, i) => s + v * b[i]!, 0);
const lerp = (a: Point3, b: Point3, t: number): Point3 => a.map((v, i) => v + (b[i]! - v) * t) as Point3;
function evaluator(m: Member): (t: number) => Point3 {
  if (m.shape === 'straight') return t => lerp(m.start, m.end, t);
  if (m.shape === 'spline') {
    const lengths = [0];
    m.path.slice(1).forEach((p, i) => lengths.push(lengths[i]! + distance(m.path[i]!, p)));
    return t => {
      const target = t * m.length_m;
      const j = Math.max(1, lengths.findIndex(n => n >= target));
      return lerp(m.path[j - 1]!, m.path[j]!, (target - lengths[j - 1]!) / (lengths[j]! - lengths[j - 1]!));
    };
  }
  const a = sub(m.mid, m.start), b = sub(m.end, m.start), aLen = Math.hypot(...a);
  const u = a.map(x => x / aLen) as Point3, bx = dot(b, u);
  const perp = b.map((x, i) => x - bx * u[i]!) as Point3, by = Math.hypot(...perp);
  const v = perp.map(x => x / by) as Point3, cy = (dot(b, b) - aLen * bx) / (2 * by);
  const centre = m.start.map((x, i) => x + aLen / 2 * u[i]! + cy * v[i]!) as Point3;
  const start = Math.atan2(-cy, -aLen / 2), sweep = m.length_m / m.radius_m;
  return t => centre.map((x, i) => x + m.radius_m * (u[i]! * Math.cos(start + t * sweep) +
    v[i]! * Math.sin(start + t * sweep))) as Point3;
}
function contains(m: Member, p: Point3): boolean {
  if (distance(m.start, p) < 1e-7 || distance(m.end, p) < 1e-7) return true;
  if (m.shape === 'arc') {
    const chord = (a: Point3, b: Point3) => 2 * m.radius_m * Math.asin(Math.min(1, distance(a, b) / (2 * m.radius_m)));
    return Math.abs(chord(m.start, p) + chord(p, m.end) - m.length_m) < 1e-7;
  }
  const path = m.shape === 'spline' ? m.path : [m.start, m.end];
  return path.slice(1).some((b, i) => Math.abs(distance(path[i]!, p) + distance(p, b) - distance(path[i]!, b)) < 1e-8);
}

/** Split every shape at equal centreline lengths, then list every pair at each generated connection node. */
export function finish(frame: Frame, stock_m: number): void {
  guard(frame.members.reduce((n, m) => n + count(m.length_m / stock_m), 0));
  const replacement = new Map<string, Member[]>();
  for (const m of frame.members) {
    const n = count(m.length_m / stock_m), at = evaluator(m);
    let accumulated = 0;
    const samples = m.shape === 'spline' ? m.path.map((p, i) => {
      if (i) accumulated += distance(m.path[i - 1]!, p);
      return { t: accumulated / m.length_m, p };
    }) : [];
    const parts = n === 1 ? [m] : Array.from({ length: n }, (_, i) => {
      const start = i === 0 ? m.start : at(i / n), end = i === n - 1 ? m.end : at((i + 1) / n);
      const geometry = m.shape === 'arc' ? { shape: 'arc' as const, start, mid: at((i + 0.5) / n), end } :
        m.shape === 'straight' ? { shape: 'straight' as const, start, end } :
          { shape: 'spline' as const, start, end,
            path: [start, ...samples.filter(s => s.t > i / n && s.t < (i + 1) / n).map(s => s.p), end] };
      return member(`${m.id}-s${i + 1}`, m.role, m.section, m.mass_kg / m.length_m, geometry);
    });
    replacement.set(m.id, parts);
  }
  const nodes = new Map<string, { at: Point3; ids: Set<string> }>();
  const node = (at: Point3) => {
    const key = at.map(x => Math.round(x * 1e7)).join(':');
    if (!nodes.has(key)) nodes.set(key, { at, ids: new Set() });
    return nodes.get(key)!;
  };
  for (const c of frame.connections) for (const id of c.members) {
    for (const m of replacement.get(id)!) if (contains(m, c.at)) node(c.at).ids.add(m.id);
  }
  frame.members = [...replacement.values()].flat();
  for (const m of frame.members) for (const p of [m.start, m.end]) node(p).ids.add(m.id);
  frame.connections = [];
  const connections = [...nodes.values()].reduce((n, node) => n + node.ids.size * (node.ids.size - 1) / 2, 0);
  if (connections > 100_000) throw new Error(`framing.rib_spacing_m: connection work estimate ${connections} exceeds budget 100000; increase spacings or simplify coincident paths`);
  for (const { at, ids } of nodes.values()) {
    const members = [...ids];
    for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) {
      frame.connections.push({ id: `connection-${frame.connections.length + 1}`, members: [members[i]!, members[j]!], at, type: 'unresolved' });
    }
  }
  if ([...replacement.values()].some(ms => ms.length > 1)) frame.notes.push(`Members split into equal pieces at stock length ${stock_m} m; splices unresolved.`);
}
