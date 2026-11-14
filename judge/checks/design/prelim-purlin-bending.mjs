// PRELIMINARY. Every beam stretch of the frame (lib/prelim.mjs; chosen by geometry, not by role) under a uniform load on its
// measured tributary width: a span between two held points bends to w L^2 / 8, a cantilever of length a to w a^2 / 2; the
// stress M / Z is compared with capacity_factor x fy. A member's figure is its worst stretch. Loads and the factor are
// unverified parameters. Not a code check: no buckling, no combination of actions.
import { blend, label, ramp } from '../../lib/api.mjs';
import { beams, worstPerMember } from '../../lib/prelim.mjs';
export default { id: 'prelim-purlin-bending', preliminary: true, run(d, ctx) {
  const factor = ctx.lim('prelim.capacity_factor');
  const assessment = beams(d, ctx);
  const rows = worstPerMember(assessment.map(b => { const L = b.length * 1000, stress = b.w * L * L / (b.kind === 'span' ? 8 : 2) / b.zx, allowed = factor * b.fy;
    return { id: b.id, kind: b.kind, span: b.length, ratio: stress / allowed, stress, allowed }; }));
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.ratio > a.ratio ? b : a));
  return { score: blend(rows.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { beams: rows.length, gravity_not_assessed: assessment.not_assessed.length, over: rows.filter(r => r.ratio > 1).length, worst: label(worst.id, 80), kind: worst.kind, span_m: +worst.span.toFixed(3), stress_mpa: +worst.stress.toFixed(1), allowed_mpa: +worst.allowed.toFixed(1), preliminary: true },
    fix: worst.ratio > 1 ? `${label(worst.id)} reaches ${worst.stress.toFixed(0)} MPa against ${worst.allowed.toFixed(0)} MPa (preliminary) over a ${worst.kind} of ${worst.span.toFixed(2)} m: shorten the span between the members that carry it or use a deeper section` : '' };
} };
