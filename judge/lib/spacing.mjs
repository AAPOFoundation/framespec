// spacing.mjs (fs-judge30, review s18 finding 1): the frame's rib and purlin spacing and counts as the judge measures them from
// the members, for comparing with what the document records (frame.rules, spec.frame, frame.counts) and for the preliminary
// structural rows, which read the measured spacing and never the recorded one.
//
// Families. A member labelled rib or rafter is of the rib family, purlin or ring of the purlin family; other roles (none in
// generated documents) are read as crossings only. The labels decide which family a crossing counts for; the positions are the
// members' own points.
//
// Where the gaps are read, by surface kind (each is where the product lays and records its spacing, frame/patch.ts, swept.ts,
// cage.ts, so an honest document reads its record to within the measuring error):
//   patch, formfind  along the surface's centre isolines: rib gaps along v = 0.5 (u varies), purlin gaps along u = 0.5, 1024
//                    chords each, between the points where the family's members cross it (closest approach within `reach`, at
//                    more than 30 degrees). The product cuts each centre isoline into equal lengths and records that length; off
//                    the centre the gaps follow the surface's own stretching (a form-found pavilion's edge bays read up to twice
//                    its centre bay), which is not a record of anything.
//   extrude, revolve along every member line (lib/frame.mjs frameModel lines of one family): rib gaps between consecutive rib
//   cage             crossings along any line, purlin gaps between consecutive crossings of any member along rib-family lines.
//                    The product records the largest bay (the widest profile segment's purlin bay, the sweep at the largest
//                    radius, the widest cage edge or face mid-line bay). A member of the same family meeting the line end to end
//                    at the line's end is a continuation through a kink, not a crossing (an hourglass rafter's neck). On a cage a
//                    gap counts only between two crossing members within 45 degrees of parallel: a line that follows an
//                    opening's rounded corner meets a rib on one side and a rib at right angles on the other, and that is no bay.
// Counts: ribs (or rafters) are the most rib crossings on any purlin-family line (a closed ring meets every rafter once), purlin
// lines the purlin-family lines (frameModel); on a cage, where the product counts members, the members of each label.
// Measuring error (the tolerance's absolute part): each crossing is located within the node tolerance, so a gap within 2 x tol;
// lengths along an arc member are its arc length (its chords scaled), a spline's are its polyline (what the scorer measures),
// and 1024 chords of a centre isoline under-read it by under 1e-6; the product records spacings unrounded.
import { dist, dot, len, memberGeom, sub } from './geom.mjs';
import { frameModel, segSeg } from './frame.mjs';
import { patchPoint } from './patch.mjs';
import { boundsOf, boxIndex, segmentRecords } from './spatial.mjs';
import { cageSkin } from './cage.mjs';
const familyOf = role => (role === 'rib' || role === 'rafter' ? 'rib' : role === 'purlin' || role === 'ring' ? 'purlin' : null);
const COS30 = Math.cos(Math.PI / 6);
const cache = new WeakMap();
function pieces(doc) {
  const out = []; for (const m of doc.frame?.members ?? []) { try { const g = memberGeom(m, 24); if (g.line.length >= 2 && g.length > 0) out.push({ m, f: familyOf(m.role), line: g.line }); } catch { /* doc-wellformed */ } }
  return out;
}
// Along the member lines of each family.
function alongLines(doc, P, tol, parallelOnly) {
  const recs = segmentRecords(P.map(p => p.line), tol), query = boxIndex(recs), rib = [], purlin = [], ribCrossings = [], linesOf = {};
  for (const F of ['rib', 'purlin']) {
    const model = frameModel({ frame: { members: P.filter(p => p.f === F).map(p => p.m), supports: [] } }, { tol, kink_deg: 30 });
    linesOf[F] = model.lines.length;
    // lengths along the line are the members' own: an arc's 24 chords are scaled to its arc length (frameModel keeps both), so a
    // bay on a rolled rib reads its arc, not its chords (0.05 % short at 24 chords on the vault's 3.075 m ribs)
    // and a crossing found on a chord is carried back to the arc: a point that projects to fraction t of a chord turning delta
    // lies at delta / 2 + asin((2 t - 1) sin(delta / 2)) along it (exact for the perpendicular foot a crossing straight member gives)
    const scale = model.pieces.map(q => { let l = 0; for (let i = 1; i < q.line.length; i++) l += dist(q.line[i - 1], q.line[i]); return l > 0 && q.length > 0 ? q.length / l : 1; });
    const turn = model.pieces.map(q => (Number.isFinite(q.radius) && q.radius > 0 && q.line.length > 1 ? q.length / q.radius / (q.line.length - 1) : 0));
    const along = (k, t, lt, piece) => { const dl = turn[piece]; if (!(dl > 1e-9) || dl >= Math.PI) return lt * t; return lt * (dl / 2 + Math.asin((2 * t - 1) * Math.sin(dl / 2))) / dl; };
    for (const L of model.lines) { const own = new Set(L.ids), hits = [], cum = [0]; for (let k = 1; k < L.pts.length; k++) cum.push(cum[k - 1] + (L.cum[k] - L.cum[k - 1]) * scale[L.seg[k - 1]]);
      const total = cum.at(-1);
      for (let k = 1; k < L.pts.length; k++) { const a = L.pts[k - 1], b = L.pts[k], ab = sub(b, a), la = len(ab), lt = cum[k] - cum[k - 1]; if (!(la > 0)) continue;
        for (const r of query(boundsOf([a, b], tol))) { const rec = recs[r], p = P[rec.member]; if (own.has(p.m.id)) continue;
          const cd = sub(rec.b, rec.a), lc = len(cd); if (!(lc > 0) || Math.abs(dot(ab, cd)) / (la * lc) > COS30) continue;   // alongside, not across
          const x = segSeg(a, b, rec.a, rec.b); if (!(x.d <= tol)) continue; const s = cum[k - 1] + along(k, x.s, lt, L.seg[k - 1]);
          if (p.f === F && !L.closed && (s <= tol || total - s <= tol)) { const at = a.map((v, i) => v + (b[i] - v) * x.s); if (dist(p.line[0], at) <= tol || dist(p.line.at(-1), at) <= tol) continue; }
          hits.push({ s, d: x.d, f: p.f, dir: cd.map(v => v / lc), id: p.m.id }); } }
      hits.sort((x, y) => x.s - y.s || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
      // one crossing found on two chords (a clamped foot at the shared vertex) is one cluster, read at its nearest approach
      const cluster = keep => { const s = []; let start = -Infinity; for (const h of hits) { if (!keep(h)) continue; if (s.length && h.s - start <= 4 * tol) { if (h.d < s.at(-1).d) s[s.length - 1] = h; continue; } s.push(h); start = h.s; }
        return L.closed && s.length > 1 && total - s.at(-1).s + s[0].s <= 4 * tol ? s.slice(0, -1) : s; };
      const bay = (x, y) => !parallelOnly || Math.abs(dot(x.dir, y.dir)) >= Math.SQRT1_2;
      const gaps = (s, into) => { for (let i = 1; i < s.length; i++) if (bay(s[i - 1], s[i])) into.push({ gap: s[i].s - s[i - 1].s, line: L.ids[0], from: s[i - 1].id, to: s[i].id });
        if (L.closed && s.length > 1 && bay(s.at(-1), s[0])) into.push({ gap: total - s.at(-1).s + s[0].s, line: L.ids[0], from: s.at(-1).id, to: s[0].id }); };
      const ribs = cluster(h => h.f === 'rib'); gaps(ribs, rib); if (F === 'purlin') ribCrossings.push(ribs.length);
      if (F === 'rib') gaps(cluster(() => true), purlin); } }
  return { rib, purlin, ribLines: Math.max(0, ...ribCrossings), purlinLines: linesOf.purlin };
}
// Along the patch's centre isolines.
function alongCentre(doc, P, tol) {
  const S = { kind: 'patch', control: doc.surface.control }, N = 1024, reach = 5 * tol, out = {};
  for (const [F, at] of [['rib', t => patchPoint(S, t, 0.5)], ['purlin', t => patchPoint(S, 0.5, t)]]) {
    const C = Array.from({ length: N + 1 }, (_, i) => at(i / N)), cum = [0]; for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + dist(C[i - 1], C[i]));
    const recs = segmentRecords([C], reach), query = boxIndex(recs), hits = [];
    for (const p of P) { if (p.f !== F) continue; let best = null;
      for (let k = 1; k < p.line.length; k++) for (const r of query(boundsOf([p.line[k - 1], p.line[k]], reach))) { const { a, b, k: i } = recs[r], x = segSeg(a, b, p.line[k - 1], p.line[k]);
        if (!best || x.d < best.d) best = { d: x.d, s: cum[i - 1] + (cum[i] - cum[i - 1]) * x.s, ab: sub(b, a), cd: sub(p.line[k], p.line[k - 1]) }; }
      if (best && best.d <= reach && Math.abs(dot(best.ab, best.cd)) / (len(best.ab) * len(best.cd)) <= COS30) hits.push({ s: best.s, id: p.m.id }); }
    hits.sort((x, y) => x.s - y.s || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)); const s = []; for (const h of hits) if (!(s.length && h.s - s.at(-1).s <= 4 * tol)) s.push(h);
    out[F] = s.slice(1).map((x, i) => ({ gap: x.s - s[i].s, line: F === 'rib' ? 'centre v=0.5' : 'centre u=0.5', from: s[i].id, to: x.id }));
  }
  return out;
}
// fs-judge31 (review s19 finding 3): on a cage, the widest cell across a face mid-line, measured from the members. The product
// records as its purlin spacing the widest cell of any cage edge or face mid-line (frame/cage.ts cell_m), which the parallel-bay
// reading above under-reads (entrance 0.667 m against a record of 0.931 m), so until fs-judge31 the record was the only figure
// for that bay and a document could lower it to hide the width. Here each live face's two mid-lines (s = 0.5 and t = 0.5 on the
// limit surface, 240 chords each) are read for the members crossing them (closest approach within `reach`, at more than 30
// degrees, as along the centre isolines of a patch), whatever their label: the cell lines and the face's edge members; the gap
// between consecutive crossings is a cell. The largest over every face is returned (null on any other kind, or with no gap).
export function cageCellBay(doc, { tol = 0.01 } = {}) {
  if (doc.surface?.kind !== 'cage') return null; let K; try { K = cageSkin(doc.surface); } catch { return null; }
  let per = cellCache.get(doc); if (!per) cellCache.set(doc, per = new Map()); if (per.has(tol)) return per.get(tol);
  const P = pieces(doc), N = 240, reach = 5 * tol, recs = segmentRecords(P.map(p => p.line), reach), query = boxIndex(recs), curves = [], CORNER = [[0, 0], [1, 0], [1, 1], [0, 1]];
  K.mesh.F.forEach((_, f) => { const id = K.cage.faces[f]?.id ?? String(f); curves.push([x => K.point(f, x, 0.5), `${id} mid-line t`], [x => K.point(f, 0.5, x), `${id} mid-line s`]); });
  for (const [, on] of K.adj.edges) { const { f, k } = on[0], A = CORNER[k], B = CORNER[(k + 1) % 4]; curves.push([x => K.point(f, A[0] + (B[0] - A[0]) * x, A[1] + (B[1] - A[1]) * x), `${K.cage.faces[f]?.id ?? f} edge ${k}`]); }
  let best = null;
  for (const [at, where] of curves) {
    const C = Array.from({ length: N + 1 }, (_, i) => at(i / N)), cum = [0]; for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + dist(C[i - 1], C[i]));
    const near = new Map();
    for (let i = 1; i <= N; i++) for (const r of query(boundsOf([C[i - 1], C[i]], reach))) { const rec = recs[r], x = segSeg(C[i - 1], C[i], rec.a, rec.b); if (!(x.d <= reach)) continue;
      const ab = sub(C[i], C[i - 1]), cd = sub(rec.b, rec.a); if (!(len(ab) > 0 && len(cd) > 0) || Math.abs(dot(ab, cd)) / (len(ab) * len(cd)) > COS30) continue;   // across, not alongside
      const s = cum[i - 1] + (cum[i] - cum[i - 1]) * x.s, h = near.get(rec.member); if (!h || x.d < h.d) near.set(rec.member, { d: x.d, s, id: P[rec.member].m.id }); }
    const hits = [...near.values()].sort((x, y) => x.s - y.s || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)), s = []; for (const h of hits) if (!(s.length && h.s - s.at(-1).s <= 4 * tol)) s.push(h);
    for (let i = 1; i < s.length; i++) { const gap = s[i].s - s[i - 1].s; if (!best || gap > best.gap) best = { gap, on: where, from: s[i - 1].id, to: s[i].id }; } }
  per.set(tol, best); return best;
}
const cellCache = new WeakMap();
const largest = list => list.reduce((a, g) => (!a || g.gap > a.gap ? g : a), null);
export function frameSpacing(doc, { tol = 0.01 } = {}) {
  let per = cache.get(doc); if (!per) cache.set(doc, per = new Map()); if (per.has(tol)) return per.get(tol);
  const P = pieces(doc), kind = doc.surface?.kind, centre = (kind === 'patch' || kind === 'formfind') && Array.isArray(doc.surface?.control);
  const lines = alongLines(doc, P, tol, kind === 'cage'), at = centre ? alongCentre(doc, P, tol) : lines;
  const count = role => (doc.frame?.members ?? []).filter(m => m.role === role).length;
  const out = { method: centre ? 'centre isolines' : kind === 'cage' ? 'member lines, parallel bays' : 'member lines', rib: largest(at.rib), purlin: largest(at.purlin),
    counts: kind === 'cage' ? { ribs: count('rib'), rafters: count('rafter'), purlin_lines: count('purlin') } : { rib_lines: lines.ribLines, purlin_lines: lines.purlinLines } };
  per.set(tol, out); return out;
}
// What the document records against what the frame measures. Each recorded figure is checked where present:
//   frame.rules.rib_spacing_m, purlin_spacing_m   the spacing used: the measured largest gap may not exceed it by more than
//                                                 the tolerance (a line deleted end to end doubles a gap)
//   spec.frame.rib_spacing_m, purlin_spacing_m     the asked upper bound: the same comparison (rewriting the rules alone hides nothing)
//   frame.counts                                   ribs + rafters and purlin_lines, exactly (on a cage, members of each label)
//   frame.rules.rib_section, purlin_section        every member of the family carries it (spec.frame's sections are the
//                                                 request, not a record: the absurd set's sound m12 lightens its purlins)
// The tolerance is relative (`frame.spacing_record_ratio`, derivation in thresholds.json) plus 2 x tol for where crossings lie.
export function frameRecord(doc, { tol = 0.01, ratio = 0.25 } = {}) {
  const m = frameSpacing(doc, { tol }), out = [], num = x => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null);
  const spacing = (where, rec, measured, fam) => { const r = num(rec); if (r === null || !measured) return; const allowed = r * (1 + ratio) + 2 * tol;
    if (measured.gap > allowed) out.push({ what: `${where}.${fam}_spacing_m`, recorded: +r.toFixed(4), measured: +measured.gap.toFixed(4), between: [measured.from, measured.to] }); };
  for (const [where, src] of [['frame.rules', doc.frame?.rules], ['spec.frame', doc.spec?.frame]]) { spacing(where, src?.rib_spacing_m, m.rib, 'rib'); spacing(where, src?.purlin_spacing_m, m.purlin, 'purlin'); }
  const c = doc.frame?.counts;
  if (c && typeof c === 'object') {
    const ribs = (Number.isInteger(c.ribs) ? c.ribs : 0) + (Number.isInteger(c.rafters) ? c.rafters : 0);
    if (doc.surface?.kind === 'cage') { if ((Number.isInteger(c.ribs) || Number.isInteger(c.rafters)) && ribs !== m.counts.ribs + m.counts.rafters) out.push({ what: 'frame.counts.ribs', recorded: ribs, measured: m.counts.ribs + m.counts.rafters });
      if (Number.isInteger(c.purlin_lines) && c.purlin_lines !== m.counts.purlin_lines) out.push({ what: 'frame.counts.purlin_lines', recorded: c.purlin_lines, measured: m.counts.purlin_lines }); }
    else { if ((Number.isInteger(c.ribs) || Number.isInteger(c.rafters)) && ribs !== m.counts.rib_lines) out.push({ what: 'frame.counts.ribs', recorded: ribs, measured: m.counts.rib_lines });
      if (Number.isInteger(c.purlin_lines) && c.purlin_lines !== m.counts.purlin_lines) out.push({ what: 'frame.counts.purlin_lines', recorded: c.purlin_lines, measured: m.counts.purlin_lines }); }
  }
  for (const [where, src] of [['frame.rules', doc.frame?.rules]]) for (const fam of ['rib', 'purlin']) { const name = src?.[`${fam}_section`]; if (typeof name !== 'string') continue;
    const off = (doc.frame?.members ?? []).find(x => familyOf(x.role) === fam && x.section !== name); if (off) out.push({ what: `${where}.${fam}_section`, recorded: name, measured: off.section, member: off.id }); }
  return { measured: m, disagree: out };
}
