// PRELIMINARY. Each purlin under a uniform load from its declared spacing, stretch by stretch between the points where it is
// carried (lib/spans.mjs): a span between two carried points deflects 5 w L^4 / (384 E I) against L / ratio; a cantilever of
// length a deflects w a^4 / (8 E I) at its tip against 2a / ratio (a cantilever is judged on twice its length). The member's
// figure is its worst stretch. Lengths are measured along the member. Loads and the ratio are unverified parameters. Not a code check.
import { blend, ramp } from '../../lib/api.mjs';
import { carriedSpans } from '../../lib/spans.mjs';
export default { id: 'prelim-purlin-deflection', preliminary: true, run(d, ctx) {
  const spacing = d.frame?.rules?.purlin_spacing_m, rows = [];
  const kpa = (d.loads?.roof_live_kpa ?? ctx.lim('prelim.roof_live_kpa')) + (d.loads?.cladding_dead_kpa ?? 0);
  for (const m of d.frame?.members ?? []) {
    const s = ctx.section(m); if (m.role !== 'purlin' || m.shape === 'arc' || !s) continue;
    if (!(spacing > 0)) return { score: 0, evidence: { spacing: spacing ?? null }, fix: 'declare frame.rules.purlin_spacing_m so the load on a purlin can be estimated' };
    const w = kpa * spacing + s.props.mass_kg_m * 9.81 / 1000, EI = ctx.lim('steel.e_mpa') * s.props.ix_mm4, limit = ctx.lim('prelim.deflection_span_ratio');
    const stretches = carriedSpans(m, d, ctx.params.node_tol_m).map(st => { const L = st.length * 1000, deflection = st.kind === 'span' ? 5 * w * L ** 4 / (384 * EI) : w * L ** 4 / (8 * EI), allowed = (st.kind === 'span' ? L : 2 * L) / limit;
      return { id: m.id, kind: st.kind, span: st.length, ratio: deflection / allowed, deflection, allowed }; });
    rows.push(stretches.reduce((a, b) => (b.ratio > a.ratio ? b : a)));
  }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.ratio > a.ratio ? b : a));
  return { score: blend(rows.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { purlins: rows.length, over: rows.filter(r => r.ratio > 1).length, worst: worst.id, kind: worst.kind, span_m: +worst.span.toFixed(3), deflection_mm: +worst.deflection.toFixed(1), allowed_mm: +worst.allowed.toFixed(1), preliminary: true },
    fix: worst.ratio > 1 ? `${worst.id} deflects ${worst.deflection.toFixed(0)} mm against ${worst.allowed.toFixed(0)} mm (preliminary) over a ${worst.kind} of ${worst.span.toFixed(2)} m: close rib_spacing_m or use a deeper purlin` : '' };
} };
