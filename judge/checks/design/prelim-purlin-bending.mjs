// PRELIMINARY. Each purlin stretch by stretch between the points where it is carried (lib/spans.mjs): bending stress M / Z
// against capacity_factor x fy, with M = w L^2 / 8 on a span between two carried points and w a^2 / 2 at the root of a
// cantilever of length a. The member's figure is its worst stretch. No buckling, no combination factors, no wind. Loads and
// factors are unverified parameters. Not a code check.
import { blend, ramp } from '../../lib/api.mjs';
import { carriedSpans } from '../../lib/spans.mjs';
export default { id: 'prelim-purlin-bending', preliminary: true, run(d, ctx) {
  const spacing = d.frame?.rules?.purlin_spacing_m, rows = [];
  const kpa = (d.loads?.roof_live_kpa ?? ctx.lim('prelim.roof_live_kpa')) + (d.loads?.cladding_dead_kpa ?? 0);
  for (const m of d.frame?.members ?? []) {
    const s = ctx.section(m); if (m.role !== 'purlin' || m.shape === 'arc' || !s) continue;
    if (!(spacing > 0)) return { score: 0, evidence: { spacing: spacing ?? null }, fix: 'declare frame.rules.purlin_spacing_m so the load on a purlin can be estimated' };
    const w = kpa * spacing + s.props.mass_kg_m * 9.81 / 1000, allowed = ctx.lim('prelim.capacity_factor') * s.fy_mpa;
    const stretches = carriedSpans(m, d, ctx.params.node_tol_m).map(st => { const L = st.length * 1000, stress = w * L * L / (st.kind === 'span' ? 8 : 2) / s.props.zx_mm3; return { id: m.id, kind: st.kind, span: st.length, ratio: stress / allowed, stress, allowed }; });
    rows.push(stretches.reduce((a, b) => (b.ratio > a.ratio ? b : a)));
  }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.ratio > a.ratio ? b : a));
  return { score: blend(rows.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { purlins: rows.length, over: rows.filter(r => r.ratio > 1).length, worst: worst.id, kind: worst.kind, span_m: +worst.span.toFixed(3), stress_mpa: +worst.stress.toFixed(1), allowed_mpa: +worst.allowed.toFixed(1), preliminary: true },
    fix: worst.ratio > 1 ? `${worst.id} reaches ${worst.stress.toFixed(0)} MPa against ${worst.allowed.toFixed(0)} MPa (preliminary) over a ${worst.kind} of ${worst.span.toFixed(2)} m: close rib_spacing_m or use a deeper purlin` : '' };
} };
