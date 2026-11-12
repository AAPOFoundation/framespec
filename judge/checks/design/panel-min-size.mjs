// No panel is a sliver: the shorter side of each flat pattern, against the least width a shop will cut and fix
// (limits cladding.min_panel_width_m; a placeholder, not a supplier figure).
import { blend, label, ramp } from '../../lib/api.mjs';
import { panelGeom } from '../../lib/geom.mjs';
import { developedBox } from '../../lib/developed.mjs';
export default { id: 'panel-min-size', run(d, ctx) {
  const least = ctx.lim('cladding.min_panel_width_m', ctx.params.min_width_m), rows = [];
  // The shop fixes the cut piece, after joints. Measuring the nominal box overstates the narrowest dome strip
  // by a whole joint (69 mm nominal versus 59 mm cut); cone insets are derived in developed.mjs.
  for (const p of d.panels?.items ?? []) { try { rows.push({ id: p.id, width: developedBox(panelGeom(p), d.panels.joint_m ?? 0)[0] }); } catch { /* doc-wellformed */ } }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.width < a.width ? b : a)), thin = rows.filter(r => r.width < least);
  return { score: blend(rows.map(r => ramp(r.width / least, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation), evidence: { panels: rows.length, slivers: thin.length, narrowest: label(worst.id, 80), width_m: +worst.width.toFixed(3), min_width_m: least },
    fix: thin.length ? `${label(worst.id)} is ${(worst.width * 1000).toFixed(0)} mm wide and ${thin.length - 1} more are under ${least} m; move a purlin line or change purlin_spacing_m so no strip is left over` : '' };
} };
