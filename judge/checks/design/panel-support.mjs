// Every panel is carried on two opposite edges. An edge counts as carried when both its corners lie on a frame member (any member: the check reads corners, not whether one member runs along the edge), so full credit means all four corners lie on the frame.
// One carried edge earns half credit. A crown cap (lib/skin.mjs crownCap) rests on the crown ring all round and is not read here. Fixing type, spacing and the unsupported span are not judged here.
import { blend, label } from '../../lib/api.mjs';
import { memberGeom, panelCorners, pointLineDist } from '../../lib/geom.mjs';
import { crownOf } from '../../lib/skin.mjs';
export default { id: 'panel-support', run(d, ctx) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  const lines = (d.frame?.members ?? []).map(m => memberGeom(m, 24).line), tol = ctx.lim('cladding.support_tolerance_m');
  const on = p => lines.some(line => pointLineDist(p, line) <= tol);
  const rows = crownOf(d, ctx.thresholds.frame).items.map(p => { const c = panelCorners(p).map(on), e = [c[0] && c[1], c[1] && c[2], c[2] && c[3], c[3] && c[0]];
    return { id: p.id, score: (e[0] && e[2]) || (e[1] && e[3]) ? 1 : e.some(Boolean) ? 0.5 : 0 }; });
  if (!rows.length) return null; const bad = rows.filter(r => r.score < 1);
  return { score: blend(rows.map(r => r.score), ctx.thresholds.aggregation), evidence: { panels: rows.length, unsupported: bad.length, first: label(bad[0]?.id ?? null, 80) },
    fix: bad.length ? `${label(bad[0].id)} and ${bad.length - 1} more lack two carried edges; every seam needs a frame line behind it (a purlin line at each joint between profile arcs), or purlin_spacing_m at the panel width` : '' };
} };
