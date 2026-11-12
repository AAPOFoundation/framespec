// Every curved panel is rolled to a radius the sheet allows. A cone piece is judged at its tightest ring.
import { blend, label, ramp } from '../../lib/api.mjs';
import { panelGeom } from '../../lib/geom.mjs';
export default { id: 'panel-bend-radius', run(d, ctx) {
  const sheet = ctx.cladding.get(d.panels?.sheet), rows = [];
  if (!sheet) return null;
  const least = ctx.lim('cladding.min_form_radius_m', sheet.min_roll_radius_m);   // a profile may form tighter than the sheet rolls
  for (const p of d.panels?.items ?? []) { const r = panelGeom(p).minRadius; if (Number.isFinite(r)) rows.push({ id: p.id, radius: r, ratio: r / least }); }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.ratio < a.ratio ? b : a));
  return { score: blend(rows.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { curved: rows.length, below: rows.filter(r => r.ratio < 1).length, worst: label(worst.id, 80), radius_m: +worst.radius.toFixed(3), min_radius_m: least },
    fix: worst.ratio < 1 ? `${label(worst.id)} curves to ${worst.radius.toFixed(2)} m; this profile forms the sheet to ${least} m at the tightest: flatten the curve, or end the panels at a crown ring of at least that radius` : '' };
} };
