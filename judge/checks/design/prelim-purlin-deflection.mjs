// PRELIMINARY. Each straight purlin as a simply supported beam under a uniform load from its declared spacing:
// deflection 5 w L^4 / (384 E I) against span / ratio. Loads and the ratio are unverified parameters. Not a code check.
import { blend, ramp } from '../../lib/api.mjs';
import { memberGeom } from '../../lib/geom.mjs';
export default { id: 'prelim-purlin-deflection', preliminary: true, run(d, ctx) {
  const spacing = d.frame?.rules?.purlin_spacing_m, rows = [];
  const kpa = (d.loads?.roof_live_kpa ?? ctx.lim('prelim.roof_live_kpa')) + (d.loads?.cladding_dead_kpa ?? 0);
  for (const m of d.frame?.members ?? []) {
    const s = ctx.section(m); if (m.role !== 'purlin' || m.shape === 'arc' || !s) continue;
    if (!(spacing > 0)) return { score: 0, evidence: { spacing: spacing ?? null }, fix: 'declare frame.rules.purlin_spacing_m so the load on a purlin can be estimated' };
    const span = memberGeom(m).length * 1000, w = kpa * spacing + s.props.mass_kg_m * 9.81 / 1000;
    const deflection = 5 * w * span ** 4 / (384 * ctx.lim('steel.e_mpa') * s.props.ix_mm4), allowed = span / ctx.lim('prelim.deflection_span_ratio');
    rows.push({ id: m.id, ratio: deflection / allowed, deflection, allowed });
  }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.ratio > a.ratio ? b : a));
  return { score: blend(rows.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { purlins: rows.length, over: rows.filter(r => r.ratio > 1).length, worst: worst.id, deflection_mm: +worst.deflection.toFixed(1), allowed_mm: +worst.allowed.toFixed(1), preliminary: true },
    fix: worst.ratio > 1 ? `${worst.id} deflects ${worst.deflection.toFixed(0)} mm against ${worst.allowed.toFixed(0)} mm (preliminary): close rib_spacing_m or use a deeper purlin` : '' };
} };
