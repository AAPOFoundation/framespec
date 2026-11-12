// Every member can be cut from one stock length; a longer member needs a splice, which the tools do not model, and loses credit
// in proportion.
import { blend, label, ramp } from '../../lib/api.mjs';
import { memberGeom } from '../../lib/geom.mjs';
export default { id: 'member-stock-length', run(d, ctx) {
  const stock = ctx.lim('roll.stock_length_m'), rows = (d.frame?.members ?? []).map(m => ({ id: m.id, length: memberGeom(m).length }));
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.length > a.length ? b : a));
  return { score: blend(rows.map(r => ramp(r.length / stock, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { members: rows.length, over: rows.filter(r => r.length > stock).length, longest: label(worst.id, 80), length_m: +worst.length.toFixed(3), stock_length_m: stock },
    fix: worst.length > stock ? `${label(worst.id)} is ${worst.length.toFixed(2)} m; stock is ${stock} m: no member may be one piece longer than that; lower rib_spacing_m or purlin_spacing_m so pieces end at frame lines, or shorten the form` : '' };
} };
