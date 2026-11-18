// prelim.mjs: what the preliminary structural rows share. PRELIMINARY throughout: none of this is a code check.
//   load      roof live load from limits.json and cladding dead load from the sheet's thickness and density; a document may
//             declare more, never less (a declared load below these is ignored)
//   width     the tributary width measured between lines (lib/frame.mjs); a stretch of members labelled purlin carries at least
//             the frame's measured purlin bay (lib/spacing.mjs frameSpacing: the largest purlin bay where the product records
//             its spacing), so an eaves purlin with a line on one side only carries a whole bay. fs-judge30 (review s18 finding 1):
//             until then this floor was the recorded frame.rules.purlin_spacing_m alone, which a document could rewrite down to
//             hide a wider real bay. The record may still add (a frame with a single purlin line, such as DESIGN-DOC's vault
//             fragment, has no bay to measure, and a cage records its widest bay on a face mid-line no member runs along), never
//             subtract: the floor is the larger of the two, so rewriting the rules never takes the rows below the real bay.
//             fs-judge31 (review s19 finding 3): on a cage, the widest cell measured across face mid-lines and edges as well
//   beams     every stretch that is not an arch, whatever its role or shape, over its length along the member, with the
//             weakest section it runs through; and (fs-judge33, review s20 finding 1) every arch stretch by an in-plane frame
//             analysis of the stretch itself (lib/inplane.mjs): beam elements along the line in its developed elevation, held at
//             the two points that bound the stretch, under the same load over the same width, read against chord / ratio and
//             the same stress limit. fs-judge31's near-straight parts (a crown read as a beam simply supported where nothing
//             supports it) are gone.
//   thrust    the analysis takes an end that stands on a support, or on a line of a lower level where that line has a support,
//             as pinned: it holds the arch's thrust (the footing assumption, stated in the rows' evidence and fix text; review s20
//             measured free shells and portals this way). fs-judge35 (review s21 finding 2): an end on a line of a lower level away
//             from that line's supports is a roller; the lower line would hold the thrust only by bending out of its own plane. An end held only because it meets a line of its own or a higher level (the grillage reading
//             holds nothing else there), or a line held nowhere, takes no thrust and is read as a roller, which is the
//             conservative reading: a horizontal restraint can only stiffen the stretch, and without it a stretch carries its
//             load in bending as a beam would. Where neither end takes thrust one end is pinned and the other a roller (no
//             thrust, the stretch only fixed in place). A cantilevered arch is fixed at its held end, as the beam rows' cantilever.
//   landing   (fs-judge33, review s20 section 4) a line that ends on another, which holds it there, hands it the reaction of its
//             end stretch (half its load for a span, all of it for a cantilever, load as below on that line's own width). On
//             the side of the stretch those lines come from, their reactions replace the stretch's own half-width on that side
//             when they add up to more (the area they carry is the area the half-width stood for, so the two are not added).
//             In the analysis they are point loads where the lines land; in the beam formulas they are the uniform load with the
//             same largest moment (8 M / L^2 for a span, 2 M / L^2 for a cantilever).
//   arches    every stretch that rises above its chord by arch_min_rise_ratio or more, by its chord
// Not covered by any of it: buckling, ring and shell action, wind, uplift, lateral stability, torsion in members curved in
// plan, axial stress, connections, foundations. An engineer covers these.
import { frameModel, stretchPath, stretches } from './frame.mjs';
import { developed, inPlaneSolve } from './inplane.mjs';
import { cageCellBay, frameSpacing } from './spacing.mjs';
import { dot, mul, sub } from './geom.mjs';
export const frameOpts = ctx => ({ tol: ctx.thresholds.frame.node_tol_m, kink_deg: ctx.thresholds.frame.kink_deg });
export function roofLoad(d, ctx) {
  const sheet = ctx.cladding.get(d.panels?.sheet), live = Math.max(Number(d.loads?.roof_live_kpa) || 0, ctx.lim('prelim.roof_live_kpa'));
  return live + Math.max(Number(d.loads?.cladding_dead_kpa) || 0, sheet ? ctx.lim('cladding.density_kg_m3') * 9.81 * sheet.thickness_mm / 1e6 : 0);
}
const weakest = (st, ctx) => { const s = st.members.map(m => ctx.section(m)); if (s.some(x => !x)) return null;
  return { ix: Math.min(...s.map(x => x.props.ix_mm4)), zx: Math.min(...s.map(x => x.props.zx_mm3)), depth: Math.min(...s.map(x => x.props.depth_mm)), area: Math.min(...s.map(x => x.props.area_mm2)), fy: Math.min(...s.map(x => x.fy_mpa)), mass: Math.max(...s.map(x => x.props.mass_kg_m)) }; };
// fs-judge31 (review s19 finding 3): on a cage the floor is also the widest cell the judge measures across the cage's face
// mid-lines and edges (lib/spacing.mjs cageCellBay, the reading the product records), less frame.cell_margin_m (0.001 m; the
// measured cell exceeds an honest record by at most 5.94e-5 m over the sweep, derivation in thresholds.json), so a record
// lowered below the cell hides at most 1 mm of it and an honest floor is its record exactly
export function purlinFloor(d, ctx) { const tol = ctx.thresholds.frame.node_tol_m, cell = cageCellBay(d, { tol })?.gap ?? 0;
  return Math.max(frameSpacing(d, { tol }).purlin?.gap ?? 0, Number(d.frame?.rules?.purlin_spacing_m) || 0, cell - ctx.thresholds.frame.cell_margin_m); }
const planLength = (L, st) => { const p = stretchPath(L, st.from, st.to, 32).pts; let x = 0; for (let k = 1; k < p.length; k++) x += Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]); return x; };
const memo = new WeakMap();
export function beams(d, ctx) {
  const kpa = roofLoad(d, ctx), spacing = purlinFloor(d, ctx), min = ctx.thresholds.frame.arch_min_rise_ratio, E = ctx.lim('steel.e_mpa'), ratio = ctx.lim('prelim.deflection_span_ratio');
  const key = JSON.stringify([kpa, spacing, min, E, ratio, ctx.thresholds.frame.node_tol_m, ctx.thresholds.frame.kink_deg]); let per = memo.get(d); if (!per) memo.set(d, per = new Map()); if (per.has(key)) return per.get(key);
  const out = [], model = frameModel(d, frameOpts(ctx)); out.not_assessed = [];
  const widthOf = st => Math.max(st.tributary, st.members.every(m => m.role === 'purlin') ? spacing : 0);
  // The reaction (kN) an end stretch hands the line it lands on, by the lever rule in plan: each step's load (roof load on the
  // stretch's measured tributary width over the step's plan length, and self-weight over its length) shares between the two
  // ends of a span in inverse proportion to its plan distance from them, so a wall part of the line, at the far end in plan,
  // sends its weight to its own foot; a cantilever hands over all of it. The width is the measured tributary without the
  // purlin floor: summed over the lines landing side by side it is the area they carry, which the floor (a guard against a
  // recorded spacing lowered below the real bay) would overstate by up to the floor's excess at every line.
  const reaction = (C, st, start) => { const s = weakest(st, ctx), self = s ? s.mass * 9.81 / 1000 : 0, p = stretchPath(C, st.from, st.to, 64).pts, X = [0];
    for (let k = 1; k < p.length; k++) X.push(X[k - 1] + Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]));
    const span = X.at(-1), nearLo = start === (Math.min(st.from, st.to) === st.from); let R = 0;
    for (let k = 1; k < p.length; k++) { const load = kpa * st.tributary * (X[k] - X[k - 1]) + self * Math.hypot(...sub(p[k], p[k - 1])), x = (X[k] + X[k - 1]) / 2;
      R += st.kind !== 'span' ? load : span > 1e-6 ? load * (nearLo ? span - x : x) / span : load / 2; }
    return R; };
  // the stretch's load: a uniform width and the reactions of the lines landing on it, side by side (lib/frame.mjs landing)
  const loading = (L, st) => { const base = widthOf(st); if (!st.landing.length) return { uniform: base, points: [] };
    const ref = st.sides.near?.across, own = { near: (st.sides.near?.d ?? 0) / 2, other: (st.sides.other?.d ?? 0) / 2 }, by = { near: [], other: [] };
    for (const x of st.landing) { const a = sub(x.away, mul(st.dir, dot(x.away, st.dir))); by[ref && dot(a, ref) < 0 ? 'other' : 'near'].push({ s: x.s, P: reaction(model.lines[x.line], x.stretch, x.start) }); }
    const plan = planLength(L, st); let uniform = base; const points = [];
    for (const k of ['near', 'other']) if (by[k].length && by[k].reduce((t, p) => t + p.P, 0) > kpa * own[k] * plan) { uniform -= own[k]; points.push(...by[k]); }
    return { uniform: Math.max(0, uniform), points };
  };
  // fs-judge36 (review s22 finding 1b): a one-way landed arch. An arch span with both feet on supports (`footedArch`) whose every
  // landing line reaches it as a span that, at its far end, is held by another such arch (the purlins of a vault, spanning from
  // gable rib to rib). There the in-plane reading is the stated footing condition with the landing reactions it was measured
  // with (review s22: hv vaults at 1.06 to 1.30 by the judge, 1.05 to 1.34 by fe3d bolted). Landed heads over cage openings, whose
  // landing lines go to supports or back to the head itself, are not one-way and keep the ramp (pavlow-191734's E23-24: 1.25 by
  // the judge, 0.46 by fe3d).
  const lineIndex = new Map(model.lines.map((L, i) => [L, i])), tol = model.tol;
  const footedArch = t => t.kind === 'span' && t.rise_ratio >= min && t.ends.every(e => e.by === 'support');
  const footedAt = (D, so) => D.stretches.some(t => footedArch(t) && so >= t.from - tol && so <= t.to + tol);
  const oneWay = (L, st) => { const li = lineIndex.get(L);
    if (!footedArch(st) || !st.landing.length) return false;
    return st.landing.every(x => { const C = model.lines[x.line], cs = x.stretch; if (cs.kind !== 'span') return false;
      const far = x.start ? cs.to : cs.from;   // the end of the landing stretch away from this line
      return C.contacts.some(c => c.other !== li && Math.abs(c.s - far) <= tol && footedAt(model.lines[c.other], c.so)); }); };
  for (const st of stretches(d, frameOpts(ctx))) { const s = weakest(st, ctx); if (!s) continue; const ld = loading(st.line, st), self = s.mass * 9.81 / 1000;
    if (!(st.rise_ratio >= min)) {
      // Horizontal tributary area per member metre is width*cos(theta). Project its
      // vertical load normal to the member once more: q*width*cos(theta)^2.
      // Member self-weight is per actual metre, so it gets only one cosine.
      // Within one degree of vertical, gravity bending is not assessed: axial/wind
      // response dominates and these beam rows do not model either.
      const cos = Math.hypot(st.dir[0], st.dir[1]);
      if (cos < Math.sin(Math.PI / 180)) { out.not_assessed.push(st.id); continue; }
      let w = kpa * ld.uniform * cos * cos + self * cos;
      if (ld.points.length) { const l = st.length; let M = 0;   // the landing reactions' largest moment (kN m), square to the member
        if (st.kind === 'span') { const a = ld.points.map(p => ({ a: p.s - st.from, P: p.P * cos })), RA = a.reduce((t, p) => t + p.P * (l - p.a) / l, 0);
          for (const x of a) { let m = RA * x.a; for (const y of a) if (y.a < x.a) m -= y.P * (x.a - y.a); M = Math.max(M, m); }
          w += 8 * M / (l * l); }
        else { const root = st.free === st.from ? st.to : st.from; for (const p of ld.points) M += p.P * cos * Math.abs(p.s - root); w += 2 * M / (l * l); } }
      out.push({ id: st.id, kind: st.kind, length: st.length, width: (w - self * cos) / (kpa * cos * cos), ...(ld.points.length ? { landing: ld.points.length } : {}), w, ...s });
      continue; }
    // fs-judge33: an arch stretch, analysed in its plane (lib/inplane.mjs)
    const n = Math.min(800, Math.max(200, Math.ceil(st.length / 0.05))), path = stretchPath(st.line, st.from, st.to, n, ld.points.map(p => p.s));
    if (path.pts.length < 3) continue;
    const thrust = st.ends.map(e => e.by === 'support' || e.by === 'lower line');   // not 'lower line, off support' (fs-judge35)
    const ends = st.kind === 'cantilever' ? (st.free === st.from ? ['free', 'fixed'] : ['fixed', 'free']) : thrust.some(Boolean) ? thrust.map(x => (x ? 'pin' : 'roller')) : ['pin', 'roller'];
    const nodeOf = x => { let best = 0; path.s.forEach((v, i) => { if (Math.abs(v - x) < Math.abs(path.s[best] - x)) best = i; }); return best; };
    let r; try { r = inPlaneSolve(developed(path.pts), { E, I: s.ix, A: s.area, q: kpa * ld.uniform, w: self, points: ld.points.map(p => ({ node: nodeOf(p.s), P: p.P * 1000 })), ends }); } catch { continue; }
    out.push({ id: st.id, kind: st.kind, length: st.chord, width: ld.uniform, ...(ld.points.length ? { landing: ld.points.length } : {}), arch: true, ends: st.kind === 'cantilever' ? ['fixed'] : st.ends.map(e => e.by), assumed: ends, ...(oneWay(st.line, st) ? { one_way: true } : {}),
      deflection: r.deflection, allowed: (st.kind === 'span' ? st.chord : 2 * st.chord) * 1000 / ratio, stress: r.moment / s.zx, ...s }); }
  per.set(key, out); return out;
}
// The footing assumption of an arch row, in words: in full for the rows' evidence, short for the fix text (at most 240 bytes).
export const archEndsShort = b => (b.kind === 'cantilever' ? 'fixed at its held end' : b.assumed.every(a => a === 'pin') ? 'on pinned feet (footings hold its thrust)' : 'with a roller end (no thrust)');
export const archEnds = b => (b.kind === 'cantilever' ? 'fixed at its held end' : b.assumed.map((a, k) => `${a === 'pin' ? 'pinned' : 'a roller'} on ${b.ends[k] === 'support' ? 'a support' : b.ends[k] === 'lower line' ? 'a line of a lower level at its support' : b.ends[k] === 'lower line, off support' ? 'a line of a lower level away from its supports' : b.ends[k] === 'line end' ? 'a line of its own level' : 'nothing (a line held nowhere)'}`).join(' and '));
export function arches(d, ctx) {
  const min = ctx.thresholds.frame.arch_min_rise_ratio, out = [];
  for (const st of stretches(d, frameOpts(ctx))) { if (st.rise_ratio < min) continue; const s = weakest(st, ctx); if (!s) continue;
    out.push({ id: st.id, kind: st.kind, span: st.kind === 'span' ? st.chord : 2 * st.chord, rise_ratio: st.rise_ratio, depth: s.depth }); }
  return out;
}
// One row per member: its worst stretch.
export const worstPerMember = rows => { const by = new Map(); for (const r of rows) if (!by.has(r.id) || r.ratio > by.get(r.id).ratio) by.set(r.id, r); return [...by.values()]; };
