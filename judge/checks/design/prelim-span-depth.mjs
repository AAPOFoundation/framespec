// PRELIMINARY. Every arch stretch of the frame (lib/prelim.mjs: a stretch that rises above its chord, whatever its role or
// shape) by span over depth: the chord between its held points over the depth of the shallowest section it runs through,
// against a band held as data (limits prelim.arch_span_depth_*; placeholders, not from a published table). A cantilevered
// arch is judged on twice its chord. This is a proportion, not an analysis: it says nothing about thrust at the feet,
// buckling, unsymmetrical load or the ties and abutments an arch needs. The beam rows cover every stretch that is not an arch.
import { blend, label, ramp } from '../../lib/api.mjs';
import { arches, worstPerMember } from '../../lib/prelim.mjs';
export default { id: 'prelim-span-depth', preliminary: true, run(d, ctx) {
  const good = ctx.lim('prelim.arch_span_depth_good', ctx.params.good_ratio), bad = ctx.lim('prelim.arch_span_depth_bad', ctx.params.bad_ratio);
  const rows = worstPerMember(arches(d, ctx).map(a => ({ id: a.id, span: a.span, depth: a.depth, ratio: a.span * 1000 / a.depth })));
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.ratio > a.ratio ? b : a));
  return { score: blend(rows.map(r => ramp(r.ratio, bad, good)), ctx.thresholds.aggregation),
    evidence: { arches: rows.length, over: rows.filter(r => r.ratio > good).length, worst: label(worst.id, 80), span_m: +worst.span.toFixed(3), depth_mm: worst.depth, span_over_depth: +worst.ratio.toFixed(1), good, bad, preliminary: true },
    fix: worst.ratio > good ? `${label(worst.id)} spans ${worst.span.toFixed(1)} m on a ${worst.depth} mm section, span over depth ${worst.ratio.toFixed(0)} against ${good} (preliminary): use a deeper rib_section or a shorter span` : '' };
} };
