// PRELIMINARY. Each straight purlin as a simply supported beam: bending stress (w L^2 / 8) / Z against capacity_factor x fy.
// No buckling, no combination factors, no wind. Loads and factors are unverified parameters. Not a code check.
import { blend, ramp } from '../../lib/api.mjs';
import { memberGeom } from '../../lib/geom.mjs';
export default { id: 'prelim-purlin-bending', preliminary: true, run(d, ctx) {
  const spacing = d.frame?.rules?.purlin_spacing_m, rows = [];
  const kpa = (d.loads?.roof_live_kpa ?? ctx.lim('prelim.roof_live_kpa')) + (d.loads?.cladding_dead_kpa ?? 0);
  for (const m of d.frame?.members ?? []) {
    const s = ctx.section(m); if (m.role !== 'purlin' || m.shape === 'arc' || !s) continue;
    if (!(spacing > 0)) return { score: 0, evidence: { spacing: spacing ?? null }, fix: 'declare frame.rules.purlin_spacing_m so the load on a purlin can be estimated' };
    const span = memberGeom(m).length * 1000, w = kpa * spacing + s.props.mass_kg_m * 9.81 / 1000;
    const stress = w * span * span / 8 / s.props.zx_mm3, allowed = ctx.lim('prelim.capacity_factor') * s.fy_mpa;
    rows.push({ id: m.id, ratio: stress / allowed, stress, allowed });
  }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.ratio > a.ratio ? b : a));
  return { score: blend(rows.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { purlins: rows.length, over: rows.filter(r => r.ratio > 1).length, worst: worst.id, stress_mpa: +worst.stress.toFixed(1), allowed_mpa: +worst.allowed.toFixed(1), preliminary: true },
    fix: worst.ratio > 1 ? `${worst.id} reaches ${worst.stress.toFixed(0)} MPa against ${worst.allowed.toFixed(0)} MPa (preliminary): close rib_spacing_m or use a deeper purlin` : '' };
} };
