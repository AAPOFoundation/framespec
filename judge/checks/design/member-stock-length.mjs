// Every member can be cut from one stock length; a longer member needs a splice and loses credit in proportion.
import { blend, ramp } from '../../lib/api.mjs';
import { memberGeom } from '../../lib/geom.mjs';
export default { id: 'member-stock-length', run(d, ctx) {
  const stock = ctx.lim('roll.stock_length_m'), rows = (d.frame?.members ?? []).map(m => ({ id: m.id, length: memberGeom(m).length }));
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.length > a.length ? b : a));
  return { score: blend(rows.map(r => ramp(r.length / stock, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { members: rows.length, over: rows.filter(r => r.length > stock).length, longest: worst.id, length_m: +worst.length.toFixed(3), stock_length_m: stock },
    fix: worst.length > stock ? `${worst.id} is ${worst.length.toFixed(2)} m; stock is ${stock} m: add a rib or a splice so no member exceeds it` : '' };
} };
