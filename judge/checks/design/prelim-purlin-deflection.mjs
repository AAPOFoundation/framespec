// PRELIMINARY. Every beam stretch of the frame (lib/prelim.mjs: purlins, rafters, rings, flat ribs; chosen by geometry, not by
// role) under a uniform load on its measured tributary width: a span between two held points deflects 5 w L^4 / (384 E I)
// against L / ratio; a cantilever of length a deflects w a^4 / (8 E I) at its tip against 2a / ratio (a cantilever is judged
// on twice its length). A member's figure is its worst stretch. Loads and the ratio are unverified parameters. Not a code check.
import { blend, label, ramp } from '../../lib/api.mjs';
import { beams, worstPerMember } from '../../lib/prelim.mjs';
export default { id: 'prelim-purlin-deflection', preliminary: true, run(d, ctx) {
  const E = ctx.lim('steel.e_mpa'), limit = ctx.lim('prelim.deflection_span_ratio');
  const assessment = beams(d, ctx);
  const rows = worstPerMember(assessment.map(b => { const L = b.length * 1000, deflection = b.kind === 'span' ? 5 * b.w * L ** 4 / (384 * E * b.ix) : b.w * L ** 4 / (8 * E * b.ix), allowed = (b.kind === 'span' ? L : 2 * L) / limit;
    return { id: b.id, kind: b.kind, span: b.length, ratio: deflection / allowed, deflection, allowed }; }));
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.ratio > a.ratio ? b : a));
  return { score: blend(rows.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { beams: rows.length, gravity_not_assessed: assessment.not_assessed.length, over: rows.filter(r => r.ratio > 1).length, worst: label(worst.id, 80), kind: worst.kind, span_m: +worst.span.toFixed(3), deflection_mm: +worst.deflection.toFixed(1), allowed_mm: +worst.allowed.toFixed(1), preliminary: true },
    fix: worst.ratio > 1 ? `${label(worst.id)} deflects ${worst.deflection.toFixed(0)} mm against ${worst.allowed.toFixed(0)} mm (preliminary) over a ${worst.kind} of ${worst.span.toFixed(2)} m: shorten the span between the members that carry it or use a deeper section` : '' };
} };
