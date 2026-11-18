// prelim.mjs: what the preliminary structural rows share. PRELIMINARY throughout: none of this is a code check.
//   load      roof live load from limits.json and cladding dead load from the sheet's thickness and density; a document may
//             declare more, never less (a declared load below these is ignored)
//   width     the tributary width measured between lines (lib/frame.mjs); a stretch of members labelled purlin carries at least
//             the frame's measured purlin bay (lib/spacing.mjs frameSpacing: the largest purlin bay where the product records
//             its spacing), so an eaves purlin with a line on one side only carries a whole bay. fs-judge30 (review s18 finding 1):
//             until then this floor was the recorded frame.rules.purlin_spacing_m alone, which a document could rewrite down to
//             hide a wider real bay. The record may still add (a frame with a single purlin line, such as DESIGN-DOC's vault
//             fragment, has no bay to measure, and a cage records its widest bay on a face mid-line no member runs along), never
//             subtract: the floor is the larger of the two, so rewriting the rules never takes the rows below the real bay
//   beams     every stretch that is not an arch, whatever its role or shape, over its length along the member, with the
//             weakest section it runs through
//   arches    every stretch that rises above its chord by arch_min_rise_ratio or more, by its chord
// Not covered by any of it: arch thrust and buckling, ring and shell action, wind, uplift, point loads, lateral stability,
// torsion in members curved in plan, connections, foundations. An engineer covers these.
import { stretches } from './frame.mjs';
import { frameSpacing } from './spacing.mjs';
export const frameOpts = ctx => ({ tol: ctx.thresholds.frame.node_tol_m, kink_deg: ctx.thresholds.frame.kink_deg });
export function roofLoad(d, ctx) {
  const sheet = ctx.cladding.get(d.panels?.sheet), live = Math.max(Number(d.loads?.roof_live_kpa) || 0, ctx.lim('prelim.roof_live_kpa'));
  return live + Math.max(Number(d.loads?.cladding_dead_kpa) || 0, sheet ? ctx.lim('cladding.density_kg_m3') * 9.81 * sheet.thickness_mm / 1e6 : 0);
}
const weakest = (st, ctx) => { const s = st.members.map(m => ctx.section(m)); if (s.some(x => !x)) return null;
  return { ix: Math.min(...s.map(x => x.props.ix_mm4)), zx: Math.min(...s.map(x => x.props.zx_mm3)), depth: Math.min(...s.map(x => x.props.depth_mm)), fy: Math.min(...s.map(x => x.fy_mpa)), mass: Math.max(...s.map(x => x.props.mass_kg_m)) }; };
export function beams(d, ctx) {
  const kpa = roofLoad(d, ctx), spacing = Math.max(frameSpacing(d, { tol: ctx.thresholds.frame.node_tol_m }).purlin?.gap ?? 0, Number(d.frame?.rules?.purlin_spacing_m) || 0), min = ctx.thresholds.frame.arch_min_rise_ratio, out = [];
  out.not_assessed = [];
  for (const st of stretches(d, frameOpts(ctx))) { if (st.rise_ratio >= min) continue; const s = weakest(st, ctx); if (!s) continue;
    const width = Math.max(st.tributary, st.members.every(m => m.role === 'purlin') ? spacing : 0);
    // Horizontal tributary area per member metre is width*cos(theta). Project its
    // vertical load normal to the member once more: q*width*cos(theta)^2.
    // Member self-weight is per actual metre, so it gets only one cosine.
    // Within one degree of vertical, gravity bending is not assessed: axial/wind
    // response dominates and these beam rows do not model either.
    const cos = Math.hypot(st.dir[0], st.dir[1]);
    if (cos < Math.sin(Math.PI / 180)) { out.not_assessed.push(st.id); continue; }
    out.push({ id: st.id, kind: st.kind, length: st.length, width, w: kpa * width * cos * cos + s.mass * 9.81 / 1000 * cos, ...s }); }
  return out;
}
export function arches(d, ctx) {
  const min = ctx.thresholds.frame.arch_min_rise_ratio, out = [];
  for (const st of stretches(d, frameOpts(ctx))) { if (st.rise_ratio < min) continue; const s = weakest(st, ctx); if (!s) continue;
    out.push({ id: st.id, kind: st.kind, span: st.kind === 'span' ? st.chord : 2 * st.chord, rise_ratio: st.rise_ratio, depth: s.depth }); }
  return out;
}
// One row per member: its worst stretch.
export const worstPerMember = rows => { const by = new Map(); for (const r of rows) if (!by.has(r.id) || r.ratio > by.get(r.id).ratio) by.set(r.id, r); return [...by.values()]; };
