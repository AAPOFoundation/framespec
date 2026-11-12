// Every panel's flat pattern, less the joint, fits the usable area of the named sheet in one of the two orientations.
import { blend, label, ramp } from '../../lib/api.mjs';
import { panelGeom } from '../../lib/geom.mjs';
export default { id: 'panel-fits-sheet', run(d, ctx) {
  const items = d.panels?.items ?? [], sheet = ctx.cladding.get(d.panels?.sheet);
  if (!items.length) return { score: 0, evidence: { panels: 0 }, fix: 'add panels with panels_set' };
  if (!sheet) return { score: 0, evidence: { sheet: label(d.panels?.sheet ?? null, 80) }, fix: 'name a sheet from catalog_find kind:"sheets"' };
  const edge = ctx.lim('cladding.edge_allowance_m'), joint = d.panels.joint_m ?? 0;
  const usable = [sheet.width_m - 2 * edge, sheet.length_m - 2 * edge].sort((a, b) => a - b);
  const rows = items.map(p => { const [w, l] = panelGeom(p).box; return { id: p.id, w: w - joint, l: l - joint, ratio: Math.max((w - joint) / usable[0], (l - joint) / usable[1]) }; });
  const worst = rows.reduce((a, b) => (b.ratio > a.ratio ? b : a));
  return { score: blend(rows.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { panels: rows.length, over: rows.filter(r => r.ratio > 1).length, worst: label(worst.id, 80), pattern_m: [+worst.w.toFixed(3), +worst.l.toFixed(3)], usable_m: usable.map(x => +x.toFixed(3)) },
    fix: worst.ratio > 1 ? `${label(worst.id)} needs ${worst.w.toFixed(2)} x ${worst.l.toFixed(2)} m; the sheet gives ${usable[0].toFixed(2)} x ${usable[1].toFixed(2)} m: lower max_width_m or max_length_m, or pick a larger sheet` : '' };
} };
