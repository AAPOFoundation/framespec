import { add, arc3, cross, dist, dot, len, memberGeom, mul, panelGeom, pointLineDist, profileSegments, sub } from '../../../lib/geom.mjs';
import { segSeg } from '../../../lib/frame.mjs';
import { number } from './read.mjs';
export { add, cross, dist, dot, len, mul, pointLineDist, sub };
export const unit = v => { const length = len(v); if (!(length > 0)) throw Error('zero direction'); return mul(v, 1 / length); };
export function point(p) {
  if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) throw Error('invalid 3D point');
  return p;
}
export function world(part, p) {
  const f = part.placement; point(p); point(f.origin_m);
  return ['x_axis', 'y_axis', 'z_axis'].reduce((out, key, i) => add(out, mul(point(f[key]), p[i] / 1000)), f.origin_m);
}
export function memberLine(m) {
  if (m.shape !== 'arc') return memberGeom(m).line;
  const a = arc3(m.start, m.mid, m.end);
  // Judge samples independently with a 0.05 mm chord error, well below the 1 mm comparison.
  const count = Number.isFinite(a.radius) ? Math.ceil(a.angle / (2 * Math.acos(1 - Math.min(1, 0.00005 / a.radius)))) : 2;
  return memberGeom(m, Math.max(2, count)).line;
}
export function panelPoints(p) {
  return p.kind === 'double' ? p.grid.flat() : p.corners;
}
export function boundary(p, doc) {
  if (p.kind === 'double') {
    const g = p.grid;
    return [...g[0], ...g.slice(1).map(r => r.at(-1)), ...g.at(-1).slice(0, -1).reverse(), ...g.slice(1, -1).reverse().map(r => r[0])];
  }
  const c = p.corners;
  if (p.kind === 'cylinder') {
    let a;
    if (p.arc_mid) a = arc3(c[0], p.arc_mid, c[1]);
    else if (doc.surface.kind === 'extrude') {
      const s = profileSegments(doc.surface).filter(s => s.type === 'arc').sort((s, t) => {
        const error = g => Math.abs(Math.hypot(c[0][0] - g.c[0], c[0][2] - g.c[1]) - g.radius);
        return error(s) - error(t);
      })[0];
      if (s) {
        const start = Math.atan2(c[0][2] - s.c[1], c[0][0] - s.c[0]);
        let sweep = Math.atan2(c[1][2] - s.c[1], c[1][0] - s.c[0]) - start;
        sweep = Math.atan2(Math.sin(sweep), Math.cos(sweep));
        const middle = [s.c[0] + p.radius_m * Math.cos(start + sweep / 2), c[0][1], s.c[1] + p.radius_m * Math.sin(start + sweep / 2)];
        a = arc3(c[0], middle, c[1]);
      }
    }
    if (a?.centre) {
      const n = Math.max(2, Math.ceil(a.angle / (2 * Math.acos(1 - Math.min(1, 0.00005 / a.radius)))));
      const edge = Array.from({ length: n + 1 }, (_, i) => add(a.centre, add(mul(a.u, a.radius * Math.cos(a.angle * i / n)), mul(a.v, a.radius * Math.sin(a.angle * i / n)))));
      return [...edge, ...edge.map(q => add(q, sub(c[3], c[0]))).reverse()];
    }
  }
  if (doc.surface.kind === 'revolve' && (p.kind === 'cylinder' || p.kind === 'cone')) {
    const arc = (a, b) => {
      const radius = Math.hypot(a[0], a[1]), start = Math.atan2(a[1], a[0]);
      let turn = Math.atan2(b[1], b[0]) - start;
      if (turn < -1e-10) turn += 2 * Math.PI;
      const n = Math.max(2, Math.ceil(turn / (2 * Math.acos(1 - Math.min(1, 0.00005 / radius)))));
      return Array.from({ length: n + 1 }, (_, i) => [radius * Math.cos(start + turn * i / n), radius * Math.sin(start + turn * i / n), a[2]]);
    };
    return [...arc(c[0], c[1]), ...arc(c[3], c[2]).reverse()];
  }
  return c;
}
export const closedLine = points => [...points, points[0]];
export const lengthOf = points => points.slice(1).reduce((s, p, i) => s + dist(points[i], p), 0);
const box = path => [0, 1, 2].map(k => [Math.min(...path.map(p => p[k])), Math.max(...path.map(p => p[k]))]);
export function touches(a, b, tolerance = 0.001) {
  const A = box(a), B = box(b);
  if (A.some(([lo, hi], k) => lo > B[k][1] + tolerance || B[k][0] > hi + tolerance)) return false;
  for (let i = 1; i < a.length; i++) for (let j = 1; j < b.length; j++)
    if (segSeg(a[i - 1], a[i], b[j - 1], b[j]).d <= tolerance) return true;
  return false;
}
export function blankArea(p, joint) {
  if (p.disc) return Math.PI * p.disc.radius_m ** 2 * p.disc.sweep_deg / 360;
  const g = panelGeom(p);
  if (p.kind !== 'cone' || !g.sector) return (g.width - joint) * (g.length - joint);
  // Area between inset concentric arcs and the two offset radial cuts, integrated in polar coordinates.
  const half = g.sector.angle_deg * Math.PI / 360, inset = joint / 2;
  const inner = Math.max(g.sector.inner_radius_m + inset, inset / Math.sin(half)), outer = g.sector.outer_radius_m - inset;
  const integral = r => half * r * r - r * r * Math.asin(inset / r) - inset * Math.sqrt(r * r - inset * inset);
  return integral(outer) - integral(inner);
}
export function cutLength(p) {
  return number(p.operations.find(op => op.operation === 'cut').length_mm) / 1000;
}
