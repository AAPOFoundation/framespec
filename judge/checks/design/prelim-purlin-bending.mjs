// PRELIMINARY. Every beam stretch of the frame (lib/prelim.mjs; chosen by geometry, not by role) under a uniform load on its
// measured tributary width: a span between two held points bends to w L^2 / 8, a cantilever of length a to w a^2 / 2; the
// stress M / Z is compared with capacity_factor x fy. A member's figure is its worst stretch. Loads and the factor are
// unverified parameters. Not a code check: no buckling, no combination of actions.
import { blend, label, ramp } from '../../lib/api.mjs';
import { beams, worstPerMember } from '../../lib/prelim.mjs';
export default { id: 'prelim-purlin-bending', preliminary: true, run(d, ctx) {
  const factor = ctx.lim('prelim.capacity_factor');
  const assessment = beams(d, ctx);
  const row = b => { const L = b.length * 1000, stress = b.w * L * L / (b.kind === 'span' ? 8 : 2) / b.zx, allowed = factor * b.fy;
    return { id: b.id, kind: b.kind, span: b.length, ratio: stress / allowed, stress, allowed }; };
  // fs-judge31 (review s19 finding 1): the near-straight parts of arch stretches (lib/frame.mjs archParts) are an added reading.
  // They may lower the row, never raise it: the score is the lower of the blend over the stretches alone (as before) and the blend
  // with the parts as rows too, so a part that passes adds no passing row to dilute a failing beam; `beams` counts the stretches'
  // rows and `arch_parts` the members the parts are named by. On a frame with no beam stretch (every line an arch: a free patch
  // under robotic forming) the row stays n/a unless a part is over its limit, so a document no part fails scores as before.
  const plain = worstPerMember(assessment.filter(b => !b.part).map(row)), rows = worstPerMember(assessment.map(row)), parts = new Set(assessment.filter(b => b.part).map(b => b.id)).size;
  if (!rows.length || (!plain.length && !rows.some(r => r.ratio > 1))) return null;   // parts alone that pass leave the row n/a, as before
  const mix = list => blend(list.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation);
  const use = plain.length && mix(plain) <= mix(rows) ? plain : rows, worst = use.reduce((a, b) => (b.ratio > a.ratio ? b : a));   // the worst named is from the rows that set the score
  return { score: mix(use),
    evidence: { beams: plain.length, ...(parts ? { arch_parts: parts } : {}), gravity_not_assessed: assessment.not_assessed.length, over: rows.filter(r => r.ratio > 1).length, worst: label(worst.id, 80), kind: worst.kind, span_m: +worst.span.toFixed(3), stress_mpa: +worst.stress.toFixed(1), allowed_mpa: +worst.allowed.toFixed(1), preliminary: true },
    fix: worst.ratio > 1 ? `${label(worst.id)} reaches ${worst.stress.toFixed(0)} MPa against ${worst.allowed.toFixed(0)} MPa (preliminary) over a ${worst.kind} of ${worst.span.toFixed(2)} m: shorten the span between the members that carry it or use a deeper section` : '' };
} };
