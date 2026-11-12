// spans.mjs: the stretches of a secondary member between the points where it is carried.
// A purlin is carried where a connection joins it to a member of another role (a rib, a rafter), and where a frame support
// lies on it. The preliminary checks treat each stretch on its own:
//   between two carried points      a simply supported span (continuity over a support is ignored, which is on the safe side)
//   from a carried point to an end  a cantilever, when the end itself is not carried
//   no carried point on the member  one span over the whole length: its ends are taken as carried
// A straight purlin that runs from rib to rib is one span, as before. A purlin that runs over several ribs is as many spans
// as it has bays, not one span of its whole length.
import { dist, memberGeom } from './geom.mjs';
export function carriedSpans(member, doc, tol) {
  const line = memberGeom(member).line, cum = [0]; for (let k = 1; k < line.length; k++) cum.push(cum[k - 1] + dist(line[k - 1], line[k]));
  const total = cum.at(-1), where = p => { let best = { d: Infinity, s: 0 };   // distance to the member and the length along it at the nearest point
    for (let k = 1; k < line.length; k++) { const a = line[k - 1], b = line[k], l = cum[k] - cum[k - 1], t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]) + (p[2] - a[2]) * (b[2] - a[2])) / (l * l))) : 0;
      const d = dist(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); if (d < best.d) best = { d, s: cum[k - 1] + l * t }; }
    return best; };
  const role = new Map((doc.frame?.members ?? []).map(m => [m.id, m.role])), points = [];
  for (const c of doc.connections ?? []) if (Array.isArray(c.members) && c.members.includes(member.id) && c.members.some(id => id !== member.id && role.get(id) !== member.role)) points.push(c.at);
  for (const s of doc.frame?.supports ?? []) points.push(s.at);
  const at = points.filter(p => Array.isArray(p) && p.length === 3).map(where).filter(h => h.d <= tol).map(h => h.s).sort((a, b) => a - b).filter((s, k, all) => k === 0 || s - all[k - 1] > tol);
  if (!at.length) return [{ kind: 'span', length: total }];
  const out = [];
  if (at[0] > tol) out.push({ kind: 'cantilever', length: at[0] });
  for (let k = 1; k < at.length; k++) out.push({ kind: 'span', length: at[k] - at[k - 1] });
  if (total - at.at(-1) > tol) out.push({ kind: 'cantilever', length: total - at.at(-1) });
  return out;
}
