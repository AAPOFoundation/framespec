// Every curved member has a radius the section can be bent to: radius >= factor(family) x section depth. The radius is measured:
// an arc from its three points, a free path from the tightest three points in a row along it; a claimed radius_m is not used.
import { blend, ramp } from '../../lib/api.mjs';
import { memberGeom } from '../../lib/geom.mjs';
export default { id: 'member-roll-radius', run(d, ctx) {
  const rows = [];
  for (const m of d.frame?.members ?? []) {
    const s = ctx.section(m); if ((m.shape !== 'arc' && m.shape !== 'spline') || !s) continue;
    const radius = memberGeom(m).radius, least = ctx.lim(`roll.min_radius_per_depth.${s.family}`) * s.props.depth_mm / 1000;
    rows.push({ id: m.id, ratio: radius / least, radius, least });
  }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.ratio < a.ratio ? b : a));
  return { score: blend(rows.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { curved: rows.length, below: rows.filter(r => r.ratio < 1).length, worst: worst.id, radius_m: +worst.radius.toFixed(3), min_radius_m: +worst.least.toFixed(3) },
    fix: worst.ratio < 1 ? `${worst.id} bends to ${worst.radius.toFixed(2)} m; its section needs at least ${worst.least.toFixed(2)} m: use a shallower section or a flatter curve` : '' };
} };
