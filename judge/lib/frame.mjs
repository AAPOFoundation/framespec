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
  return { kind: cut.kind, length: hi - lo, chord, rise, rise_ratio: chord > 0 ? rise / chord : 0, mid: mid.at, dir: mid.dir, id: pieces[L.seg[mid.k - 1]].m.id, members: [...through].map(i => pieces[i].m), from: lo, to: hi, free: cut.kind === 'cantilever' ? cut.to : null };
}
// fs-judge31 (review s19 finding 1): the near-straight parts of an arch stretch. A cage's opening loop runs up one jamb, round
// the knee, across the head and down the other jamb as one line, and that stretch rises above its chord by half of it, so the
// whole was read as an arch, held to span over depth, and the head was never read in bending: a 12 m pavilion whose 10.71 m
// CHS88.9 head deflects at least 73 mm against 43 mm with both ends fixed was accepted at 0.873. A part of an arch stretch whose
// own rise over its own chord (vertical rise, as for a stretch) is under `min` (frame.arch_min_rise_ratio) is what the judge
// calls a beam anywhere else, so it is read as one too, held at its ends: the longest such part, then the longest in what lies
// on either side of it, and so on, so a jamb longer than its head does not hide the head (a vertical jamb is then a part the
// beam rows leave unassessed, as any vertical stretch). The arch reading of the whole stretch is kept beside it.
// Where the parts are looked for: the line's own vertices inside the stretch and 96 equal steps of it, so a part's ends lie on
// those points (a part is under-read by at most one step at each end, which shortens it: for the 12 m pavilion's 18.59 m loop
// stretch a step is 0.19 m against the 10.71 m head). On a circular arc of radius R a sub-arc turning 2a about a point where
// the arc slopes at phi stands tan(a / 2) / 2 of its chord off it, and the vertical rise is that times cos(phi): at the crown a
// part turns at most 4 atan(2 min), 0.3973 R at min 0.05 (review s19's estimate), and on the flanks it is longer by the slope.
// Measured: the vault's 3.075 m ribs read parts of chord 2.12 m (0.69 R) at 56 degrees, 1.29 m at 21 to 24, 1.12 m at the crown
// (what the flanks leave) and 0.26 m; the shell's 2.47 m at 50 degrees is its longest; the beam rows load a sloping part by
// cos^2 of its slope, so none of these comes near a limit (sweep in fs-judge31's hand-off).
// A part on a cantilevered arch that reaches the free end is a cantilever from its other end; any other part is a span. A part's
// length, for the beam rows, is its chord, the distance between the ends it is held at: within the rise allowance a part may run
// down a jamb or a wall at either end of a head (0.05 of the chord each way at most), which adds length along the member and
// nothing to the span (on the 6 x 6 m trunk's plinth roof the part runs 6.77 m along its line over a 6.0 m chord; along the
// line its deflection would read 1.6 times the chord's). On a near-straight part of a smooth curve the two differ by under 1 %.
export function nearStraightParts(L, st, min, steps = 96) {
  const lo = st.from, hi = st.to, wrap = s => (L.closed ? ((s % L.total) + L.total) % L.total : s), ss = [];
  for (let k = 0; k <= steps; k++) ss.push(lo + (hi - lo) * k / steps);
  for (let k = 1; k < L.pts.length; k++) for (const turn of L.closed ? [0, L.total] : [0]) { const s = L.cum[k] + turn; if (s > lo && s < hi) ss.push(s); }
  ss.sort((a, b) => a - b); const S = ss.filter((s, k) => k === 0 || s - ss[k - 1] > 1e-9), P = S.map(s => pointAt(L, wrap(s)).at);
  const flat = (i, j) => { const a = P[i], b = P[j], ab = sub(b, a), l2 = dot(ab, ab), chord = Math.sqrt(l2); if (!(chord > 0)) return false;
    for (let k = i + 1; k < j; k++) { const t = clamp(dot(sub(P[k], a), ab) / l2); if (P[k][2] - (a[2] + ab[2] * t) >= min * chord) return false; } return true; };
  const out = [];
  const walkIdx = (i0, j0) => { if (j0 <= i0) return; let bi = -1, bj = -1;
    for (let i = i0; i < j0; i++) { if (bi >= 0 && S[j0] - S[i] <= S[bj] - S[bi]) break;
      for (let j = j0; j > i; j--) { if (bi >= 0 && S[j] - S[i] <= S[bj] - S[bi]) break; if (flat(i, j)) { bi = i; bj = j; break; } } }
    if (bi < 0) return; out.push([bi, bj]); walkIdx(i0, bi); walkIdx(bj, j0); };
  walkIdx(0, S.length - 1);
  return out.sort((x, y) => x[0] - y[0]).map(([i, j]) => ({ from: S[i], to: S[j], chord: dist(P[i], P[j]) }));
}
// Every near-straight part of every arch stretch, as a stretch of its own (kind, length along the line, chord, mid point and
// direction there, the member at the mid point as its id, the members it runs through, its tributary width measured as for any
// stretch, the line's level), with `of`, the id of the arch stretch it belongs to.
export function archParts(doc, opts, min) {
  const model = frameModel(doc, opts), key = `parts:${min}`; if (model[key]) return model[key]; const out = [];
  for (const L of model.lines) for (const st of L.stretches) { if (!(st.rise_ratio >= min)) continue;
    for (const p of nearStraightParts(L, st, min)) { if (!(p.to - p.from > model.tol)) continue;
      const wrap = s => (L.closed ? ((s % L.total) + L.total) % L.total : s), through = new Set(), n = 16;
      for (let k = 1; k <= n; k++) through.add(L.seg[pointAt(L, wrap(p.from + (p.to - p.from) * k / n)).k - 1]);
      for (let k = 1; k < L.pts.length; k++) for (const turn of L.closed ? [0, L.total] : [0]) { const s = L.cum[k] + turn; if (s > p.from && s < p.to) through.add(L.seg[k - 1]); }
      const mid = pointAt(L, wrap((p.from + p.to) / 2)), free = st.free !== null && Math.abs(p.from - st.free) <= model.tol || st.free !== null && Math.abs(p.to - st.free) <= model.tol;
      const part = { kind: free ? 'cantilever' : 'span', length: p.chord, along: p.to - p.from, chord: p.chord, mid: mid.at, dir: mid.dir, id: model.pieces[L.seg[mid.k - 1]].m.id, members: [...through].map(i => model.pieces[i].m), of: st.id, level: L.level, line: L };
      part.tributary = tributary(model.lines, L, part, model.tol); out.push(part); } }
  model[key] = out; return out;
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
// curve (end to end, end on a span, or a crossing at the end) or of a support. The skin is not a join: a member end resting on the
// surface with nothing under it leaves a fabricator nothing to detail and the load no path.
// fs-judge26 (review s16 finding 6): a connection record bridges one tolerance, not two. Until fs-judge26 an end also joined
// through a recorded connection naming it and a second member, each within `tol` of the record's point, so an end could stand
// 2 x `tol` from the member it was recorded on: s16 trimmed rib E12-13 of the guide box 19 mm short of vertex 12 and moved the
// record to the middle of the gap (9.5 mm from each), and the box was accepted at 0.976. One tolerance between the end and the
// other member through the record is |end - at| + d(at, other) <= tol, which by the triangle inequality already puts the end within
// tol of that member's curve, the direct join above; the record route would then join nothing the members do not join themselves,
// so it is gone, and a record now names a joint without making one. Every member a record names lying within tol of its point is
// connections-listed's soundness test (critical), unchanged. Over the sweep (base fixtures, suite cases, recipes, pilot exports,
// .agent-work/fs-judge26/) no honest end had joined only through a record: every joined end is within 1e-6 m of a member or support.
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
  const supports = (doc.frame?.supports ?? []).map(s => s?.at).filter(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite));
  const out = [];
  members.forEach((x, i) => {
    x.c.ends.forEach((p, e) => {
      let best = { d: Infinity, by: null };
      const take = (d, by) => { if (d < best.d) best = { d, by }; };
      for (const j of near(p)) if (j !== i) take(curveDist(members[j].c, p), members[j].m.id);
      for (const s of supports) take(dist(p, s), 'support');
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
// fs-judge27 (review s17 finding 1): where a pair meets. A connection's point may stand up to `tol` off each member, and read
// from such a point the leaving directions open: from a point s off the bisector of two straight members at theta, each
// direction at d0 turns away from its partner by asin(s sin(theta / 2) / d0) (the point's offset from the member over d0), up
// to 2 asin(tol / d0) for the pair, 12.9 degrees for two CHS 88.9 (d0 0.0889 m), which lifted review s17's 26 degree pair to
// 30.6. The meeting is the members' own: the closest pair of points of the two curves (pa on A, pb on B) in the stretch where
// they run within 2 tol of each other that holds the point (seeded from the segments within 2 tol of the point: a member named
// by the connection is within tol of it, so its two nearest segments stand within 2 tol of one another; a pair member-clearance
// joins through two records within tol of each other is within 2 tol of either point). Each member's directions are then read from its own point (pa for A,
// pb for B), so a member pulled back along its own axis (its end off the partner, still within tol) reads its own direction
// and not one tilted by the gap; the zone is centred at m, the middle of pa and pb. `at` only chooses which meeting, where two
// members meet more than once. Within that stretch the least distance wins, ties (collinear runs) going to the pair nearest
// `at`. A stretch within 2 tol joins two meetings only where the members run that close between them, which no pair of
// sections clears (two centrelines 20 mm apart overlap for any section in the catalogue), so it is a clash in any reading.
// Where `at` lies on both curves to 1e-9 m (roundoff of the point arithmetic, as the pruning's mu in member-clearance), the
// curves meet there and `at` itself is returned, so a record written at the joint reads exactly as before fs-judge27.
const segPt = (p, a, b) => segSeg(p, p, a, b).d;
export function meetingPoint(lineA, lineB, at, tol) {
  const near = line => { let d = Infinity; for (let k = 1; k < line.length; k++) d = Math.min(d, segPt(at, line[k - 1], line[k])); return d; };
  if (near(lineA) <= 1e-9 && near(lineB) <= 1e-9) return { pa: at, pb: at, m: at, d: 0 };
  const nA = lineA.length - 1, nB = lineB.length - 1, seen = new Set(), queue = [];
  const seed = (line, n) => { const out = []; for (let k = 0; k < n; k++) if (segPt(at, line[k], line[k + 1]) <= 2 * tol) out.push(k); return out; };
  for (const i of seed(lineA, nA)) for (const j of seed(lineB, nB)) { seen.add(i * nB + j); queue.push([i, j]); }
  let best = null;
  while (queue.length) { const [i, j] = queue.pop(), a0 = lineA[i], a1 = lineA[i + 1], b0 = lineB[j], b1 = lineB[j + 1], r = segSeg(a0, a1, b0, b1);
    const pa = add(a0, mul(sub(a1, a0), r.s)), pb = add(b0, mul(sub(b1, b0), r.t)), far = dist(pa, at) + dist(pb, at);
    if (!best || r.d < best.d - 1e-12 || (Math.abs(r.d - best.d) <= 1e-12 && far < best.far)) best = { pa, pb, d: r.d, far };
    if (!(r.d <= 2 * tol)) continue;
    for (const di of [-1, 0, 1]) for (const dj of [-1, 0, 1]) { const x = i + di, y = j + dj; if (x < 0 || y < 0 || x >= nA || y >= nB || seen.has(x * nB + y)) continue; seen.add(x * nB + y); queue.push([x, y]); } }
  if (!best) return { pa: at, pb: at, m: at, d: null };
  return { pa: best.pa, pb: best.pb, m: mul(add(best.pa, best.pb), 0.5), d: best.d };
}
// fs-judge27 (review s17 judge gap; wave2-plan.md seeded fault 10 kept inside the sphere): what the zone may hold. The pair zone
// R is sized for two members that leave the meeting at the pair angle and keep leaving; member-clearance skips every pair of
// parts lying both inside the sphere. A member that turns back inside it towards its partner is caught only where it comes
// within the oriented widths of the partner's part outside the sphere, which begins R from the meeting along the partner: so a
// hook kept off the ball of radius ra + rb round the partner's point at R (a crossing at most R - (ra + rb), 0.93 (ra + rb) +
// tol, along the partner) is hidden, where at a joint of 60 degrees or more its body outside ra + rb + tol would be read. The
// zone therefore holds only while each member, from d0 out to R, stays at least the least node angle (frame.node_min_angle_deg)
// from its partner as seen from the meeting: every point p of either member with d0 <= |p - m| <= R stands at least
// |p - m| sin(minDeg) from the partner's curve. For straight members leaving at theta this is r sin(theta) >= r sin(minDeg) (or
// r, past 90 degrees from a member that ends there), true exactly when theta >= minDeg, which the record's reading already
// asks at d0; it extends the floor through the zone, so a member that within the zone comes nearer its partner than a straight
// pair at the floor would is read as under the floor there. Points: every segment of either polyline divided at d0 / 16 and cut
// where it meets the spheres d0 and R; where a member crosses its partner inside the shell, the sample nearest the crossing
// on the shell's side lies within d0 / 16 of it, so its distance to the partner over its radius is at most 1/16, under
// sin(minDeg) for any floor above 3.6 degrees. 1e-9 m is the roundoff allowance.
// Returns null when the zone holds, otherwise { deg, at } for the least angle found.
export function zoneBreak(lineA, lineB, m, d0, R, minDeg) {
  const sinMin = Math.sin(minDeg * Math.PI / 180), step = d0 / 16; let worst = null;
  for (const [X, Y] of [[lineA, lineB], [lineB, lineA]]) for (let k = 1; k < X.length; k++) { const a = X[k - 1], b = X[k], ab = sub(b, a), L = len(ab); if (!(L > 0)) continue;
    const n = Math.max(1, Math.ceil(L / step)), ts = Array.from({ length: n + 1 }, (_, i) => i / n), w = sub(a, m), B2 = dot(w, ab), A2 = L * L;
    for (const rad of [d0, R]) { const det = B2 * B2 - A2 * (dot(w, w) - rad * rad); if (det >= 0) for (const t of [(-B2 - Math.sqrt(det)) / A2, (-B2 + Math.sqrt(det)) / A2]) if (t > 0 && t < 1) ts.push(t); }
    for (const t of ts) { const p = add(a, mul(ab, t)), r = dist(p, m); if (r < d0 - 1e-9 || r > R + 1e-9) continue;
      const dY = pointLineDist(p, Y); if (dY >= r * sinMin - 1e-9) continue;
      const deg = Math.asin(Math.min(1, dY / r)) * 180 / Math.PI; if (!worst || deg < worst.deg) worst = { deg, at: p }; } }
  return worst;
}
// The pair angle read at a meeting: A's leaving directions from pa, B's from pb, each at d0 (pairAngle's reading otherwise).
export function pairAngleAt(lineA, lineB, mp, d0) {
  const A = leavingDirections(lineA, mp.pa, d0), B = leavingDirections(lineB, mp.pb, d0); let best = null;
  for (const u of A) for (const v of B) { const c = cross3(u, v), deg = Math.atan2(len(c), dot(u, v)) * 180 / Math.PI; if (!best || deg < best.deg) best = { deg, u, v }; }
  return best;
}
// The pair zone (m): two straight centrelines leaving one point at theta are ra + rb apart at (ra + rb) / (2 sin(theta / 2))
// from it, which equals ra + rb at 60 degrees, so the formula joins today's exempt radius ra + rb + tol continuously there.
// Below minDeg (frame.node_min_angle_deg) and at 60 degrees or more the zone is today's radius. minDeg is met to 1e-9 degree, the
// roundoff of atan2 on unit directions (a pair laid at exactly 30 degrees reads 29.999999999999993).
export const pairZone = (ra, rb, deg, tol, minDeg) => (deg !== null && deg >= minDeg - 1e-9 && deg < 60 ? (ra + rb) / (2 * Math.sin(deg * Math.PI / 360)) + tol : ra + rb + tol);
// fs-judge26 (review s16 finding 6): panel sides on frame lines. A panel's sides are its grid's border rows (a double panel), the
// straight lines between its corners (a flat panel, and a cylinder's or cone's rulings), a cylinder's arc through `arc_mid` (and
// that arc carried along the ruling to the far side; without arc_mid its arcs are not read) and a cone's ring arc about the z axis
// (the axis panelGeom reads). A side is carried when every one of its points (its border nodes, or five points along a straight
// side, three along an arc) lies within `tol` of a member running along it there: a segment of the member's polyline within
// `alongDeg` of the side's own direction at that point. A crossing member therefore carries only the side's ends, never its run.
// A side lies on a frame line when the frame runs on along its line past one of its ends: the point `reach` beyond an end corner,
// along the side's end direction (reach = a quarter of the side's chord, at most 0.25 m), is carried in that direction. Such a side
// must be carried itself: the frame runs along that line up to the panel and stops, so the stretch behind the panel's edge has
// no member (s16: purlin top-1-0:s1 deleted from the guide box, its line carried in the neighbouring faces). A line no member runs
// along (a joint between sheets inside a bay) is not a frame line and is not read here. The reading is the panel's and the frame's
// alone, never another panel's, so a panel's verdict does not depend on which other panels are read (the preview's census
// bisects the panels and must find the same count). Returns every side on a frame line that is not carried, as { panel, side }.
const SIDE_ALONG = 30, COVER_GAP = 0.02;   // COVER_GAP: 2 x frame.node_tol_m (fs-judge30)
function sidesOf(p) {
  const lerp = (x, y, t) => x.map((v, j) => v + (y[j] - v) * t), straight = (x, y) => [0, 1, 2, 3, 4].map(k => lerp(x, y, k / 4));
  const pt = q => Array.isArray(q) && q.length === 3 && q.every(Number.isFinite);
  if (p.kind === 'double' && Array.isArray(p.grid) && p.grid.length >= 2 && p.grid.every(r => Array.isArray(r) && r.length === p.grid[0].length && r.length >= 2 && r.every(pt))) {
    const g = p.grid, n = g.length - 1, m = g[0].length - 1; return [g.map(r => r[0]), g[n], g.map(r => r[m]).reverse(), [...g[0]].reverse()]; }
  const c = p.corners; if (!Array.isArray(c) || c.length !== 4 || !c.every(pt)) return [];
  if (p.kind === 'cylinder') { const a = p.arc_mid, ok = pt(a), b = ok ? add(a, sub(c[3], c[0])) : null; return [ok ? [c[0], a, c[1]] : null, straight(c[1], c[2]), ok ? [c[2], b, c[3]] : null, straight(c[3], c[0])].filter(Boolean); }
  if (p.kind === 'cone') { const ring = (x, y) => { const r = Math.hypot(x[0], x[1]), a = Math.atan2(x[1], x[0]); let b = Math.atan2(y[1], y[0]); if (b - a > Math.PI) b -= 2 * Math.PI; if (a - b > Math.PI) b += 2 * Math.PI;
    const t = (a + b) / 2; return [x, [r * Math.cos(t), r * Math.sin(t), x[2]], y]; }; return [ring(c[0], c[1]), straight(c[1], c[2]), ring(c[2], c[3]), straight(c[3], c[0])]; }
  return c.map((x, i) => straight(x, c[(i + 1) % 4]));
}
export function uncarriedSides(doc, panels, tol, { alongDeg = SIDE_ALONG, reach = 0.25, gap = COVER_GAP, edges = [], folds = [] } = {}) {
  const lines = []; for (const m of doc.frame?.members ?? []) { try { lines.push(memberGeom(m, 48).line); } catch { /* doc-wellformed */ } }
  const recs = segmentRecords(lines, tol), query = boxIndex(recs), cosA = Math.cos(alongDeg * Math.PI / 180);
  const along = (q, dir) => query({ lo: q, hi: q }).some(k => { const { a, b } = recs[k], ab = sub(b, a), l2 = dot(ab, ab);
    if (!(l2 > 0) || Math.abs(dot(ab, dir)) < cosA * Math.sqrt(l2) * len(dir)) return false; const t = clamp(dot(sub(q, a), ab) / l2); return dist(q, add(a, mul(ab, t))) <= tol; });
  // fs-judge30 (review s18 finding 4): the frame runs along the whole side, not only at its samples. Review s18 replaced the
  // guide box's deleted purlin top-1-0:s1 by 13 straight stubs of 0.12, 0.06 or 0.03 m centred on its path points, and every
  // sample of the four sides found a stub. A side is covered when the stretches of member running along it (each segment within
  // tol of the side and within alongDeg of it, projected onto the side) leave no part of it longer than `gap` uncovered (2 x the
  // frame's node tolerance, 0.02 m; not the support tolerance, which places a panel corner and is 0.05 m): pieces that meet end
  // to end at a node cover it without a gap, as a purlin laid face by face does.
  const covered = pts => { const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i])); const total = cum.at(-1), spans = [];
    const lo = [0, 1, 2].map(k => Math.min(...pts.map(q => q[k])) - tol), hi = [0, 1, 2].map(k => Math.max(...pts.map(q => q[k])) + tol);
    for (const r of query({ lo, hi })) { const { a, b } = recs[r], ab = sub(b, a), l2 = dot(ab, ab); if (!(l2 > 0)) continue; let near = false;
      for (let i = 1; i < pts.length && !near; i++) { const sd = sub(pts[i], pts[i - 1]); if (!(dot(sd, sd) > 0) || Math.abs(dot(ab, sd)) < cosA * Math.sqrt(l2) * len(sd)) continue; if (segSeg(pts[i - 1], pts[i], a, b).d <= tol) near = true; }
      if (!near) continue; const sa = project(pts, cum, a).s, sb = project(pts, cum, b).s; spans.push([Math.min(sa, sb), Math.max(sa, sb)]); }
    spans.sort((x, y) => x[0] - y[0]); let reach = 0; for (const [x, y] of spans) { if (x - reach > gap) return false; reach = Math.max(reach, y); }
    return total - reach <= gap; };
  // fs-judge31 (review s19 finding 2): two more kinds of side are frame lines whatever the frame does past their ends: a side on
  // the skin's own edge (every point of it within `tol` of `edges`, lib/skin.mjs edgeLines) and a side on a fold the surface
  // itself defines (within `tol` of `folds`, lib/skin.mjs foldLines: a profile joint whose tangent turns past frame.kink_deg, a
  // cage's declared crease). With frame.counts absent, review s19 deleted the drum's wall-to-roof ring and its 16 seams folding
  // 63 degrees stood on no member and were accepted at 0.9989: the rafter lines are cut at the kink, so no member runs on past a
  // seam's end. A sheet edge on the skin's edge is read the same way where supports stand under that edge (the conservative
  // reading of the review's ambiguity): a support is a point the frame stands on, not a wall the sheet bears on, so a sheet edge
  // with no member along it is unsupported between them (the cone without its base ring, 16 sides; the four-edges net without its
  // supported edge rib, 6). Each side carries `on`: 'line' (the frame runs on past an end), 'edge' or 'fold'.
  const onAll = (pts, set) => set.length > 0 && pts.every(q => set.some(l => pointLineDist(q, l) <= tol));
  const out = [];
  for (const p of panels) sidesOf(p).forEach((pts, k) => { if (pts.length < 2 || pts.some((q, i) => i && !(dist(q, pts[i - 1]) > 0))) return;
    if (pts.every((q, i) => along(q, sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]))) && covered(pts)) return;
    const r = Math.min(reach, dist(pts[0], pts.at(-1)) / 4), past = (end, prev) => { const d = sub(end, prev); return along(add(end, mul(d, r / len(d))), d); };
    if (past(pts[0], pts[1]) || past(pts.at(-1), pts.at(-2))) out.push({ panel: p.id, side: k, on: 'line' });
    else if (onAll(pts, edges)) out.push({ panel: p.id, side: k, on: 'edge' });
    else if (onAll(pts, folds)) out.push({ panel: p.id, side: k, on: 'fold' }); });
  return out;
}
