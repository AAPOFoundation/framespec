// frame.mjs: the frame as the judge reads it from member points alone. Role labels, declared spacings and the connection list
// are not used here, so renaming a member or emptying a list changes nothing.
//   line      members that meet end to end within `kink_deg` of straight are one continuous line (a rib rolled in three arcs,
//             a purlin laid bay by bay, a ring of arcs); whatever their sections, the weakest piece governs a stretch
//   contact   two lines touch where their curves come within the node tolerance of each other
//   level     0 for a line with a support on it; otherwise one more than the lowest line it touches (who carries whom)
//   held      a line is held at supports on it, where it touches a line of a lower level, and at an end that meets any line
//   stretch   the part of a line between two neighbouring held points (a span), or from a held point to a free end
//             (a cantilever); a line with no held point is one span over its whole length, its ends taken as carried, and
//             a closed loop held nowhere or at one point is one span all the way round
// A stretch that rises above its chord by `arch_min_rise_ratio` of the chord or more is an arch; the beam formulas do not
// describe it and it is held to span over depth instead (prelim-span-depth). Every other stretch is a beam over its length
// along the member (prelim-purlin-bending, prelim-purlin-deflection). Rise is vertical: a ring curved in plan is a beam.
// The tributary width of a stretch is measured at its middle: the mean of the distances to the nearest line running
// alongside (within 45 degrees of parallel there) on either side, or half the distance when there is one on one side only.
import { add, arc3, dist, dot, len, memberGeom, mul, pointLineDist, sub } from './geom.mjs';
import { boxIndex, segmentRecords } from './spatial.mjs';
const clamp = x => Math.max(0, Math.min(1, x));
// Closest approach of segments p1-q1 and p2-q2: distance, and the fraction along each at which it occurs.
export function segSeg(p1, q1, p2, q2) {   // the sub/dot/mul/add/dist arithmetic of geom.mjs, written out on scalars in the same order
  const d10 = q1[0] - p1[0], d11 = q1[1] - p1[1], d12 = q1[2] - p1[2], d20 = q2[0] - p2[0], d21 = q2[1] - p2[1], d22 = q2[2] - p2[2];
  const r0 = p1[0] - p2[0], r1 = p1[1] - p2[1], r2 = p1[2] - p2[2];
  const a = d10 * d10 + d11 * d11 + d12 * d12, e = d20 * d20 + d21 * d21 + d22 * d22, f = d20 * r0 + d21 * r1 + d22 * r2; let s = 0, t = 0;
  if (a > 1e-18 && e > 1e-18) { const b = d10 * d20 + d11 * d21 + d12 * d22, c = d10 * r0 + d11 * r1 + d12 * r2, den = a * e - b * b;
    s = den > 1e-18 * a * e ? clamp((b * f - c * e) / den) : 0; t = (b * s + f) / e;
    if (t < 0) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); } }
  else if (a > 1e-18) s = clamp(-(d10 * r0 + d11 * r1 + d12 * r2) / a);
  else if (e > 1e-18) t = clamp(f / e);
  return { d: Math.hypot((p1[0] + d10 * s) - (p2[0] + d20 * t), (p1[1] + d11 * s) - (p2[1] + d21 * t), (p1[2] + d12 * s) - (p2[2] + d22 * t)), s, t };
}
const unit = v => { const n = len(v); return n ? mul(v, 1 / n) : [0, 0, 0]; };
const boxOf = (pts, pad) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const p of pts) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k] - pad); hi[k] = Math.max(hi[k], p[k] + pad); } return { lo, hi }; };
const apart = (a, b) => a.lo[0] > b.hi[0] || b.lo[0] > a.hi[0] || a.lo[1] > b.hi[1] || b.lo[1] > a.hi[1] || a.lo[2] > b.hi[2] || b.lo[2] > a.hi[2];
// Nearest point of a polyline to p: distance, length along the polyline, the point and the segment index.
export function project(pts, cum, p) {
  let best = { d: Infinity, s: 0, at: pts[0], k: 1 };
  for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], b = pts[k], ab = sub(b, a), l2 = dot(ab, ab), t = l2 ? clamp(dot(sub(p, a), ab) / l2) : 0, at = add(a, mul(ab, t)), d = dist(p, at);
    if (d < best.d) best = { d, s: cum[k - 1] + (cum[k] - cum[k - 1]) * t, at, k }; }
  return best;
}
const pointAt = (line, s) => { let k = 1; while (k < line.pts.length - 1 && line.cum[k] < s) k++; const l = line.cum[k] - line.cum[k - 1], t = l ? clamp((s - line.cum[k - 1]) / l) : 0;
  return { at: add(line.pts[k - 1], mul(sub(line.pts[k], line.pts[k - 1]), t)), k, dir: unit(sub(line.pts[k], line.pts[k - 1])) }; };

const cache = new WeakMap();
export function frameModel(doc, { tol = 0.01, kink_deg = 30 } = {}) {
  const key = `${tol}:${kink_deg}`; let per = cache.get(doc); if (!per) cache.set(doc, per = new Map()); if (per.has(key)) return per.get(key);
  const pieces = [];
  for (const m of doc.frame?.members ?? []) { let g; try { g = memberGeom(m, 24); } catch { continue; } if (!(g.length > 0) || g.line.length < 2) continue;
    pieces.push({ m, line: g.line, length: g.length, radius: g.radius, out: [unit(sub(g.line[0], g.line[1])), unit(sub(g.line.at(-1), g.line.at(-2)))] }); }
  // ends that continue one another: the direction leaving one piece is within kink_deg of the direction entering the other
  const cosKink = Math.cos(kink_deg * Math.PI / 180), ends = pieces.flatMap((p, i) => [{ i, e: 0, at: p.line[0] }, { i, e: 1, at: p.line.at(-1) }]), pairs = [];
  for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) { const A = ends[a], B = ends[b]; if (A.i === B.i || Math.abs(A.at[0] - B.at[0]) > tol || dist(A.at, B.at) > tol) continue;
    const straight = -dot(pieces[A.i].out[A.e], pieces[B.i].out[B.e]); if (straight >= cosKink) pairs.push({ a, b, straight }); }
  const link = new Array(ends.length).fill(-1);
  for (const p of pairs.sort((x, y) => y.straight - x.straight || x.a - y.a || x.b - y.b)) if (link[p.a] < 0 && link[p.b] < 0) { link[p.a] = p.b; link[p.b] = p.a; }
  const used = new Array(pieces.length).fill(false), lines = [];
  const walk = (i, from) => {   // from: the end index (0 or 1) at which the walk enters piece i
    const pts = [], seg = [], ids = []; let closed = false, cur = i, entry = from;
    for (;;) { used[cur] = true; ids.push(pieces[cur].m.id); const l = entry === 0 ? pieces[cur].line : [...pieces[cur].line].reverse();
      for (let k = pts.length ? 1 : 0; k < l.length; k++) { pts.push(l[k]); if (pts.length > 1) seg.push(cur); }
      const next = link[2 * cur + (1 - entry)]; if (next < 0) break; const ni = ends[next].i; if (ni === i) { closed = true; break; } if (used[ni]) break; cur = ni; entry = ends[next].e; }
    const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + dist(pts[k - 1], pts[k]));
    lines.push({ ids, pts, cum, seg, total: cum.at(-1), closed, box: boxOf(pts, tol), supports: [], contacts: [], level: Infinity });
  };
  for (let i = 0; i < pieces.length; i++) if (!used[i] && (link[2 * i] < 0 || link[2 * i + 1] < 0)) walk(i, link[2 * i] < 0 ? 0 : 1);
  for (let i = 0; i < pieces.length; i++) if (!used[i]) walk(i, 0);   // closed loops
  // contacts
  for (let a = 0; a < lines.length; a++) for (let b = a + 1; b < lines.length; b++) { const A = lines[a], B = lines[b]; if (apart(A.box, B.box)) continue; const hits = [];
    for (let i = 1; i < A.pts.length; i++) { const sb = boxOf([A.pts[i - 1], A.pts[i]], tol); if (apart(sb, B.box)) continue;
      for (let j = 1; j < B.pts.length; j++) { const r = segSeg(A.pts[i - 1], A.pts[i], B.pts[j - 1], B.pts[j]); if (r.d <= tol) hits.push({ sa: A.cum[i - 1] + (A.cum[i] - A.cum[i - 1]) * r.s, sb: B.cum[j - 1] + (B.cum[j] - B.cum[j - 1]) * r.t }); } }
    hits.sort((x, y) => x.sa - y.sa); let last = null;
    for (const h of hits) { if (last && h.sa - last.sa <= 4 * tol && Math.abs(h.sb - last.sb) <= 4 * tol) continue; last = h; A.contacts.push({ other: b, s: h.sa, so: h.sb }); B.contacts.push({ other: a, s: h.sb, so: h.sa }); } }
  for (const s of doc.frame?.supports ?? []) { if (!Array.isArray(s?.at) || s.at.length !== 3) continue; for (const L of lines) { if (s.at.some((x, k) => x < L.box.lo[k] || x > L.box.hi[k])) continue; const h = project(L.pts, L.cum, s.at); if (h.d <= tol) L.supports.push(h.s); } }
  // levels: breadth-first from the supported lines
  let queue = lines.flatMap((L, i) => (L.supports.length ? [i] : [])); for (const i of queue) lines[i].level = 0;
  while (queue.length) { const next = []; for (const i of queue) for (const c of lines[i].contacts) if (lines[c.other].level === Infinity) { lines[c.other].level = lines[i].level + 1; next.push(c.other); } queue = next; }
  // held points and stretches
  const atEnd = (L, s) => !L.closed && (s <= tol || L.total - s <= tol);
  for (const L of lines) {
    const held = [...L.supports, ...L.contacts.filter(c => lines[c.other].level < L.level || atEnd(L, c.s)).map(c => c.s)].sort((x, y) => x - y).filter((s, k, all) => k === 0 || s - all[k - 1] > tol);
    const cuts = [];
    if (L.closed) { if (held.length > 1 && L.total - held.at(-1) + held[0] <= tol) held.pop(); for (let k = 0; k < held.length && held.length > 1; k++) cuts.push({ kind: 'span', from: held[k], to: k + 1 < held.length ? held[k + 1] : held[0] + L.total });
      if (held.length < 2) cuts.push({ kind: 'span', from: held[0] ?? 0, to: (held[0] ?? 0) + L.total }); }   // a loop held nowhere, or at one point: one span all the way round
    else if (!held.length) cuts.push({ kind: 'span', from: 0, to: L.total });
    else { if (held[0] > tol) cuts.push({ kind: 'cantilever', from: held[0], to: 0 });
      for (let k = 1; k < held.length; k++) cuts.push({ kind: 'span', from: held[k - 1], to: held[k] });
      if (L.total - held.at(-1) > tol) cuts.push({ kind: 'cantilever', from: held.at(-1), to: L.total }); }
    L.held = held; L.stretches = cuts.map(c => stretchOf(L, c, pieces));
  }
  for (const L of lines) for (const st of L.stretches) st.tributary = tributary(lines, L, st, tol);
  const model = { pieces, lines, tol }; per.set(key, model); return model;
}
// Geometry of one stretch: length along the line, chord, vertical rise above the chord, the pieces it runs through.
function stretchOf(L, cut, pieces) {
  const lo = Math.min(cut.from, cut.to), hi = Math.max(cut.from, cut.to), wrap = s => (L.closed ? ((s % L.total) + L.total) % L.total : s);
  const a = pointAt(L, wrap(lo)).at, b = pointAt(L, wrap(hi)).at, chord = dist(a, b), pts = [a], through = new Set();
  const n = 16; for (let k = 1; k <= n; k++) { const q = pointAt(L, wrap(lo + (hi - lo) * k / n)); pts.push(q.at); through.add(L.seg[q.k - 1]); }
  for (let k = 1; k < L.pts.length; k++) { const s = L.cum[k]; for (const turn of L.closed ? [0, L.total] : [0]) if (s + turn > lo && s + turn < hi) { pts.push(L.pts[k]); through.add(L.seg[k - 1]); } }
  let rise = 0; const ab = sub(b, a), l2 = dot(ab, ab);
  for (const p of pts) { const t = l2 ? clamp(dot(sub(p, a), ab) / l2) : 0; rise = Math.max(rise, p[2] - (a[2] + ab[2] * t)); }
  const midS = wrap((lo + hi) / 2), mid = pointAt(L, midS);
  return { kind: cut.kind, length: hi - lo, chord, rise, rise_ratio: chord > 0 ? rise / chord : 0, mid: mid.at, dir: mid.dir, id: pieces[L.seg[mid.k - 1]].m.id, members: [...through].map(i => pieces[i].m) };
}
function tributary(lines, L, st, tol) {
  const sides = [];
  for (const C of lines) { if (C === L) continue; const h = project(C.pts, C.cum, st.mid); if (h.d <= tol) continue;
    const along = unit(sub(C.pts[h.k], C.pts[h.k - 1])); if (Math.abs(dot(along, st.dir)) < Math.SQRT1_2) continue;   // a line that crosses is not alongside
    const off = sub(h.at, st.mid), across = sub(off, mul(st.dir, dot(off, st.dir))), d = len(across); if (d > tol) sides.push({ d, across }); }
  if (!sides.length) return 0; sides.sort((x, y) => x.d - y.d);
  const other = sides.find(s => dot(s.across, sides[0].across) < 0);
  return other ? (sides[0].d + other.d) / 2 : sides[0].d / 2;
}
// Every stretch of every line, flat: what the preliminary structural rows iterate over.
export const stretches = (doc, opts) => frameModel(doc, opts).lines.flatMap(L => L.stretches.map(st => ({ ...st, level: L.level, line: L })));
// Contacts between members (not lines): pairs of pieces whose curves come within the tolerance, with the point. Used by the
// connection row; end-to-end joints inside a line are included.
export function memberContacts(doc, tol = 0.01) {
  // This row needs 24-chord member contacts only; constructing the full
  // load-bearing line/tributary model did unrelated quadratic work.
  const pieces=[];
  for(const m of doc.frame?.members??[]) {try{const g=memberGeom(m,24);if(g.length>0&&g.line.length>=2)pieces.push({id:m.id,line:g.line});}catch{}}
  const segments=segmentRecords(pieces.map(p=>p.line),tol),query=boxIndex(segments),pairs=new Map();
  for(let x=0;x<segments.length;x++)for(const y of query(segments[x])) {
    const A=segments[x],B=segments[y];if(A.member>=B.member)continue;
    const key=A.member+':'+B.member,group=pairs.get(key)??{a:A.member,b:B.member,hits:[]};
    const r=segSeg(A.a,A.b,B.a,B.b);
    if(r.d<=tol)group.hits.push({i:A.k,j:B.k,at:add(A.a,mul(sub(A.b,A.a),r.s))});
    pairs.set(key,group);
  }
  const out=[];
  for(const g of [...pairs.values()].sort((a,b)=>a.a-b.a||a.b-b.b)) {
    const found=[];
    for(const h of g.hits.sort((a,b)=>a.i-b.i||a.j-b.j))if(!found.some(q=>dist(q,h.at)<=4*tol))found.push(h.at);
    for(const at of found)out.push({a:pieces[g.a].id,b:pieces[g.b].id,at});
  }
  return out;
}
// fs-judge23: the ends of every member, and what each meets. An end is joined when it lies within `tol` of another member's
// curve (end to end, end on a span, or a crossing at the end), of a support, or of a recorded connection that names this member
// and at least one other member whose curve passes within `tol` of the connection's point (a connection as connections-listed
// reads it sound), so a record can bridge up to twice `tol` between the end and the other member. The skin is not a join: a member end resting on the surface with nothing under it leaves a fabricator nothing
// to detail and the load no path.
// Distances are exact on the member's own curve: a straight member is its segment, an arc its circle arc (arc3), a spline its
// path, so no chord sagitta of a sampled arc enters (a 20 m radius arc sampled at 48 chords over a half turn sags 10.7 mm).
// Each end carries `d`, the distance to its nearest join, and `by`, what that join is.
const curveOf = m => {
  const g = memberGeom(m, 48);
  if (m.shape === 'spline') return { kind: 'path', pts: m.path, line: g.line, ends: [m.path[0], m.path.at(-1)] };
  if (m.shape === 'arc') { const a = arc3(m.start, m.mid, m.end); if (a.centre) return { kind: 'arc', arc: a, line: g.line, ends: [m.start, m.end], bulge: a.radius * (1 - Math.cos(a.angle / 96)) }; }
  return { kind: 'path', pts: [m.start, m.end], line: [m.start, m.end], ends: [m.start, m.end] };
};
// Exact distance from p to a circle arc: the distance to a point of the circle at angle t grows with |t - phi| (phi, the angle of p
// in the arc's plane), so the nearest point of the arc is at phi when phi lies in the swept range and otherwise at an end.
export function arcDist(arc, p) {
  const q = sub(p, arc.centre), x = dot(q, arc.u), y = dot(q, arc.v); let t = Math.atan2(y, x); if (t < 0) t += 2 * Math.PI;
  const on = t2 => dist(p, add(arc.centre, add(mul(arc.u, arc.radius * Math.cos(t2)), mul(arc.v, arc.radius * Math.sin(t2)))));
  return t <= arc.angle ? on(t) : Math.min(on(0), on(arc.angle));
}
export const curveDist = (c, p) => (c.kind === 'arc' ? arcDist(c.arc, p) : pointLineDist(p, c.pts));
// `reach` (at least tol) is how far the nearest join is searched for; a free end's `d` is exact up to it and Infinity past it.
export function memberEnds(doc, tol = 0.01, reach = tol) {
  const members = [];
  for (const m of doc.frame?.members ?? []) { let c; try { c = curveOf(m); } catch { continue; } if (!c.ends.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) continue;
    members.push({ m, c, box: boxOf(c.line, reach + (c.bulge ?? 0)) }); }   // an arc's box from its chords, widened by their sagitta
  const index = boxIndex(members.map(x => x.box)), near = p => index({ lo: p, hi: p });
  const byId = new Map(members.map((x, i) => [x.m.id, i]));
  const supports = (doc.frame?.supports ?? []).map(s => s?.at).filter(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite));
  const connections = (Array.isArray(doc.connections) ? doc.connections : []).filter(c => Array.isArray(c?.at) && c.at.length === 3 && c.at.every(Number.isFinite) && Array.isArray(c.members))
    .map(c => ({ at: c.at, on: c.members.filter(id => byId.has(id) && curveDist(members[byId.get(id)].c, c.at) <= tol) }));
  const out = [];
  members.forEach((x, i) => {
    x.c.ends.forEach((p, e) => {
      let best = { d: Infinity, by: null };
      const take = (d, by) => { if (d < best.d) best = { d, by }; };
      for (const j of near(p)) if (j !== i) take(curveDist(members[j].c, p), members[j].m.id);
      for (const s of supports) take(dist(p, s), 'support');
      for (const c of connections) if (c.on.includes(x.m.id) && c.on.some(id => id !== x.m.id)) take(dist(p, c.at), 'connection');   // a second, distinct member
      if (!(best.d <= reach)) best = { d: Infinity, by: null };
      out.push({ id: x.m.id, end: e === 0 ? 'start' : 'end', at: p, d: best.d, by: best.by, free: !(best.d <= tol) });
    });
  });
  return out;
}
// fs-judge25: acute joints (wave2-plan.md section 2). A member's curve is its polyline (memberGeom: a spline's path points, a
// straight member's two ends, an arc's 96 chords as member-clearance samples it). The leaving directions of a polyline at a
// point `at` for a pair distance d0: from the point of the polyline nearest `at`, along each side, the unit vector from `at` to
// the first point of the polyline at straight-line distance d0 from `at`. A side that never reaches d0 gives no direction, so a
// member that ends at the point has one and a member that runs through it has two.
export function leavingDirections(line, at, d0) {
  let best = { d: Infinity, k: 1, t: 0 };
  for (let k = 1; k < line.length; k++) { const a = line[k - 1], ab = sub(line[k], a), l2 = dot(ab, ab), t = l2 ? clamp(dot(sub(at, a), ab) / l2) : 0, d = dist(at, add(a, mul(ab, t)));
    if (d < best.d) best = { d, k, t }; }
  const start = add(line[best.k - 1], mul(sub(line[best.k], line[best.k - 1]), best.t)), out = [];
  // walk from `start` through the vertices in `order`; the first point at distance d0 on the segment from p to v is the larger
  // root of |p + s (v - p) - at|^2 = d0^2 (p lies inside the sphere, so the smaller root is at or before p)
  const side = order => { let p = start; if (dist(p, at) >= d0) return unit(sub(p, at));
    for (const v of order) { const dv = sub(v, p), w = sub(p, at), A = dot(dv, dv), B = dot(w, dv), C = dot(w, w) - d0 * d0;
      if (A > 0 && dist(v, at) >= d0) { const s = (-B + Math.sqrt(Math.max(0, B * B - A * C))) / A; return unit(sub(add(p, mul(dv, clamp(s))), at)); }
      p = v; }
    return null; };
  for (const order of [line.slice(best.k), line.slice(0, best.k).reverse()]) { const u = side(order); if (u && len(u) > 0) out.push(u); }
  return out;
}
// The pair angle at `at` (degrees): the smallest angle, by atan2, between a leaving direction of a and one of b, both read at
// d0 = ra + rb. Null when either member has no leaving direction. `dirs` returns the two directions that give it.
export function pairAngle(lineA, lineB, at, d0) {
  const A = leavingDirections(lineA, at, d0), B = leavingDirections(lineB, at, d0); let best = null;
  for (const u of A) for (const v of B) { const c = cross3(u, v), deg = Math.atan2(len(c), dot(u, v)) * 180 / Math.PI; if (!best || deg < best.deg) best = { deg, u, v }; }
  return best;
}
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// The pair zone (m): two straight centrelines leaving one point at theta are ra + rb apart at (ra + rb) / (2 sin(theta / 2))
// from it, which equals ra + rb at 60 degrees, so the formula joins today's exempt radius ra + rb + tol continuously there.
// Below minDeg (frame.node_min_angle_deg) and at 60 degrees or more the zone is today's radius. minDeg is met to 1e-9 degree, the
// roundoff of atan2 on unit directions (a pair laid at exactly 30 degrees reads 29.999999999999993).
export const pairZone = (ra, rb, deg, tol, minDeg) => (deg !== null && deg >= minDeg - 1e-9 && deg < 60 ? (ra + rb) / (2 * Math.sin(deg * Math.PI / 360)) + tol : ra + rb + tol);
