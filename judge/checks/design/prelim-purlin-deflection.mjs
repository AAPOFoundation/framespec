// PRELIMINARY. Every beam stretch of the frame (lib/prelim.mjs: purlins, rafters, rings, flat ribs; chosen by geometry, not by
// role) under a uniform load on its measured tributary width: a span between two held points deflects 5 w L^4 / (384 E I)
// against L / ratio; a cantilever of length a deflects w a^4 / (8 E I) at its tip against 2a / ratio (a cantilever is judged
// on twice its length). A member's figure is its worst stretch. Loads and the ratio are unverified parameters. Not a code check.
import { blend, label, ramp } from '../../lib/api.mjs';
import { archEnds, archEndsShort, beams, worstPerMember } from '../../lib/prelim.mjs';
export default { id: 'prelim-purlin-deflection', preliminary: true, run(d, ctx) {
  const E = ctx.lim('steel.e_mpa'), limit = ctx.lim('prelim.deflection_span_ratio');
  const assessment = beams(d, ctx);
  const row = b => { const L = b.length * 1000, deflection = b.arch ? b.deflection : b.kind === 'span' ? 5 * b.w * L ** 4 / (384 * E * b.ix) : b.w * L ** 4 / (8 * E * b.ix), allowed = b.arch ? b.allowed : (b.kind === 'span' ? L : 2 * L) / limit;
    return { id: b.id, kind: b.kind, span: b.length, ratio: deflection / allowed, deflection, allowed, arch: !!b.arch, ...(b.arch ? { ends_text: archEnds(b), ends_short: archEndsShort(b) } : {}), landing: b.landing ?? 0 }; };
  // fs-judge33 (review s20 finding 1): every arch stretch is read by an in-plane analysis of the stretch (lib/prelim.mjs beams,
  // lib/inplane.mjs), in place of fs-judge31's near-straight parts. As the parts were, the arch rows are an added reading: they may
  // lower the row, never raise it (the score is the lower of the blend over the beam stretches alone and the blend with the arch
  // rows too, so an arch that passes adds no passing row to dilute a failing beam); `beams` counts the beam stretches' rows and
  // `arches_analysed` the members the arch rows are named by. On a frame with no beam stretch (every line an arch: a free patch
  // under robotic forming) the row stays n/a unless an arch is over its limit. The worst row named, when it is an arch, carries
  // the footing assumption (`ends`): pinned where it stands on a support or a line of a lower level, a roller elsewhere.
  const plain = worstPerMember(assessment.filter(b => !b.arch).map(row)), rows = worstPerMember(assessment.map(row)), parts = new Set(assessment.filter(b => b.arch).map(b => b.id)).size;
  if (!rows.length || (!plain.length && !rows.some(r => r.ratio > 1))) return null;   // arch rows alone that pass leave the row n/a, as before
  const mix = list => blend(list.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation);
  const use = plain.length && mix(plain) <= mix(rows) ? plain : rows, worst = use.reduce((a, b) => (b.ratio > a.ratio ? b : a));   // the worst named is from the rows that set the score
  return { score: mix(use),
    evidence: { beams: plain.length, ...(parts ? { arches_analysed: parts } : {}), ...(worst.arch ? { ends: worst.ends_text } : {}), ...(worst.landing ? { landing: worst.landing } : {}), gravity_not_assessed: assessment.not_assessed.length, over: rows.filter(r => r.ratio > 1).length, worst: label(worst.id, 80), kind: worst.kind, span_m: +worst.span.toFixed(3), deflection_mm: +worst.deflection.toFixed(1), allowed_mm: +worst.allowed.toFixed(1), preliminary: true },
    fix: worst.ratio > 1 ? (worst.arch ? `${label(worst.id, 40)} deflects ${worst.deflection.toFixed(0)} mm against ${worst.allowed.toFixed(0)} mm (preliminary) as an arch of ${worst.span.toFixed(2)} m ${worst.ends_short}${worst.landing ? `, ${worst.landing} lines landing` : ''}: hold it at more points or use a deeper section`
      : `${label(worst.id)} deflects ${worst.deflection.toFixed(0)} mm against ${worst.allowed.toFixed(0)} mm (preliminary) over a ${worst.kind} of ${worst.span.toFixed(2)} m${worst.landing ? `, ${worst.landing} lines landing` : ''}: shorten the span between the members that carry it or use a deeper section`) : '' };
} };
