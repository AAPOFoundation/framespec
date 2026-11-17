// Every curved panel is rolled to a radius the sheet allows. A cone piece is judged at its tightest ring; a double panel at the
// radius its grid bends to against its own normal (lib/geom.mjs bendRadius, fs-judge24), not the curve of its grid lines within it.
// fs-judge24 (review s16 finding 2): the forming radius is a hard fabrication limit. A panel at or above it scores 1; one whose
// curvature exceeds the limit's by up to the measuring margin (params.margin), radius from least / (1 + margin) to least, is
// graded on the usual ramp to bad_ratio; one tighter than least / (1 + margin) scores 0, which holds the row at or under 0.4 and,
// the row being critical, the total at or under 0.76 of the mean, under the 0.8 bar. Until then a form-found pavilion with panels
// bent to 0.24 m against the robotic 0.3 m was accepted at 0.847.
import { blend, label, ramp } from '../../lib/api.mjs';
import { panelGeom } from '../../lib/geom.mjs';
export default { id: 'panel-bend-radius', run(d, ctx) {
  const sheet = ctx.cladding.get(d.panels?.sheet), rows = [];
  if (!sheet) return null;
  const least = ctx.lim('cladding.min_form_radius_m', sheet.min_roll_radius_m);   // a profile may form tighter than the sheet rolls
  for (const p of d.panels?.items ?? []) { const r = panelGeom(p).minRadius; if (Number.isFinite(r)) rows.push({ id: p.id, radius: r, ratio: r / least }); }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.ratio < a.ratio ? b : a)), past = r => r.ratio * (1 + ctx.params.margin) < 1, beyond = rows.filter(past).length;
  return { score: blend(rows.map(r => (past(r) ? 0 : ramp(r.ratio, ctx.params.bad_ratio, 1))), ctx.thresholds.aggregation),
    evidence: { curved: rows.length, below: rows.filter(r => r.ratio < 1).length, past_margin: beyond, worst: label(worst.id, 80), radius_m: +worst.radius.toFixed(3), min_radius_m: least, margin_radius_m: +(least / (1 + ctx.params.margin)).toFixed(4) },
    fix: worst.ratio < 1 ? `${label(worst.id)} curves to ${worst.radius.toFixed(2)} m; this profile forms the sheet to ${least} m at the tightest: flatten the curve, or end the panels at a crown ring of at least that radius${beyond ? `; ${beyond} under ${+(least / (1 + ctx.params.margin)).toFixed(3)} m (the margin) fail the design` : ''}` : '' };
} };
