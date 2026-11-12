// Every member lies on the skin it carries: the largest distance from the member's curve to the surface, against the support
// tolerance. A tie across the span, a column, a brace or a mast is a member the tool does not model and no row measures.
import { blend, label, ramp } from '../../lib/api.mjs';
import { add, memberGeom, mul, sub } from '../../lib/geom.mjs';
import { readSurface } from '../../lib/surface.mjs';
import { skinDist } from '../../lib/skin.mjs';
export default { id: 'member-on-skin', run(d, ctx) {
  const members = d.frame?.members ?? []; if (!members.length) return null;
  let segments; try { segments = readSurface(d.surface); } catch { return null; }
  const tol = ctx.lim('cladding.support_tolerance_m'), rows = [];
  for (const m of members) { let line; try { line = memberGeom(m, 8).line; } catch { continue; }
    const pts = line.length > 2 ? line : [0, 0.25, 0.5, 0.75, 1].map(t => add(line[0], mul(sub(line[1], line[0]), t)));
    rows.push({ id: m.id, off: Math.max(...pts.map(p => skinDist(d.surface, p, segments))) }); }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.off > a.off ? b : a)), away = rows.filter(r => r.off > tol);
  return { score: blend(rows.map(r => ramp(r.off / tol, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation), evidence: { members: rows.length, off_skin: away.length, worst: label(worst.id, 80), distance_m: +worst.off.toFixed(3), tolerance_m: tol },
    fix: away.length ? `${label(worst.id)} and ${away.length - 1} more stand up to ${worst.off.toFixed(2)} m off the skin; the tool models members on the surface only: remove them, or leave ties, columns and braces to the engineer` : '' };
} };
