// Every curved member has a radius the section can be bent to: radius >= factor(family) x section depth. The radius is measured:
// an arc from its three points, a free path from the tightest three points in a row along it; a claimed radius_m is not used.
// An arc or free path whose points lie on one straight line has no radius to roll: it is counted as `straight` and left out,
// where its infinite radius would otherwise pass through ramp() as a non-finite value and score 0 with nothing to advise.
// The advice gives the tightest member with its figures, then the next two by name, then how many more lie below their least radius.
import { blend, label, ramp } from '../../lib/api.mjs';
import { memberGeom } from '../../lib/geom.mjs';
export default { id: 'member-roll-radius', run(d, ctx) {
  const rows = []; let straight = 0;
  for (const m of d.frame?.members ?? []) {
    const s = ctx.section(m); if ((m.shape !== 'arc' && m.shape !== 'spline') || !s) continue;
    const radius = memberGeom(m).radius, least = ctx.lim(`roll.min_radius_per_depth.${s.family}`) * s.props.depth_mm / 1000;
    if (radius === Infinity) { straight++; continue; }
    rows.push({ id: m.id, ratio: radius / least, radius, least });
  }
  if (!rows.length) return null;
  const tight = rows.filter(r => !(r.ratio >= 1)).sort((a, b) => a.ratio - b.ratio), worst = tight[0] ?? rows.reduce((a, b) => (b.ratio < a.ratio ? b : a)), rest = tight.slice(1);
  const also = rest.length ? `; also too tight: ${rest.slice(0, 2).map(r => label(r.id, 24)).join(', ')}${rest.length > 2 ? ` and ${rest.length - 2} more` : ''}` : '';
  return { score: blend(rows.map(r => ramp(r.ratio, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { curved: rows.length, straight, below: tight.length, worst: label(worst.id, 80), radius_m: +worst.radius.toFixed(3), min_radius_m: +worst.least.toFixed(3) },
    fix: tight.length ? `${label(worst.id)} bends to ${worst.radius.toFixed(2)} m; its section needs at least ${worst.least.toFixed(2)} m: use a shallower section or a flatter curve${also}` : '' };
} };
