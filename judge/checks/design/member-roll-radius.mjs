// Every curved member has a radius the section can be rolled to: radius >= factor(family) x section depth.
// The radius is measured from the member's three points, not from its claimed radius_m.
import { blend, ramp } from '../../lib/api.mjs';
import { memberGeom } from '../../lib/geom.mjs';
export default { id: 'member-roll-radius', run(d, ctx) {
  const rows = [];
  for (const m of d.frame?.members ?? []) {
    const s = ctx.section(m); if (m.shape !== 'arc' || !s) continue;
    const radius = memberGeom(m).radius, least = ctx.lim(`roll.min_radius_per_depth.${s.family}`) * s.props.depth_mm / 1000;
    rows.push({ id: m.id, ratio: radius / least, radius, least });
  }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.ratio < a.ratio ? b : a));
  return { score: blend(rows.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { arcs: rows.length, below: rows.filter(r => r.ratio < 1).length, worst: worst.id, radius_m: +worst.radius.toFixed(3), min_radius_m: +worst.least.toFixed(3) },
    fix: worst.ratio < 1 ? `${worst.id} is rolled to ${worst.radius.toFixed(2)} m; its section needs at least ${worst.least.toFixed(2)} m: use a shallower section or a flatter curve` : '' };
} };
