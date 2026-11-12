// Every panel is carried on two opposite edges: both corners of each of those edges lie on a frame member.
// One carried edge earns half credit. Fixing type, spacing and the unsupported span are not judged here.
import { blend } from '../../lib/api.mjs';
import { memberGeom, panelCorners, pointLineDist } from '../../lib/geom.mjs';
export default { id: 'panel-support', run(d, ctx) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  const lines = (d.frame?.members ?? []).map(m => memberGeom(m, 24).line), tol = ctx.lim('cladding.support_tolerance_m');
  const on = p => lines.some(line => pointLineDist(p, line) <= tol);
  const rows = items.map(p => { const c = panelCorners(p).map(on), e = [c[0] && c[1], c[1] && c[2], c[2] && c[3], c[3] && c[0]];
    return { id: p.id, score: (e[0] && e[2]) || (e[1] && e[3]) ? 1 : e.some(Boolean) ? 0.5 : 0 }; });
  const bad = rows.filter(r => r.score < 1);
  return { score: blend(rows.map(r => r.score), ctx.thresholds.aggregation), evidence: { panels: rows.length, unsupported: bad.length, first: bad[0]?.id ?? null },
    fix: bad.length ? `${bad[0].id} and ${bad.length - 1} more lack two carried edges; set align:"frame" or tighten purlin_spacing_m to the panel width` : '' };
} };
