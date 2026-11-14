// Every panel is carried on two opposite edges. An edge counts as carried when both its corners lie on a frame member (any member: the check reads corners, not whether one member runs along the edge), so full credit means all four corners lie on the frame.
// Score the unsupported share: 1 at zero, 0 at 20%, linearly between. A crown cap (lib/skin.mjs crownCap) rests on the crown ring all round and is not read here. Fixing type, spacing and the unsupported span are not judged here.
import { ramp, label } from '../../lib/api.mjs';
import { memberGeom, panelCorners, pointLineDist } from '../../lib/geom.mjs';
import { crownOf } from '../../lib/skin.mjs';
export default { id: 'panel-support', run(d, ctx) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  const lines = (d.frame?.members ?? []).map(m => memberGeom(m, 24).line), tol = ctx.lim('cladding.support_tolerance_m');
  const on = p => lines.some(line => pointLineDist(p, line) <= tol);
  // Under this corner-based carried-edge definition, either opposite pair is
  // carried exactly when all four corners are on the frame.
  const rows = crownOf(d, ctx.thresholds.frame).items.map(p => ({ id: p.id, carried: panelCorners(p).every(on) }));
  if (!rows.length) return null; const bad = rows.filter(r => !r.carried);
  return { score: ramp(bad.length / rows.length, 0.2, 0), evidence: { panels: rows.length, unsupported: bad.length, first: label(bad[0]?.id ?? null, 80) },
    fix: bad.length ? `${label(bad[0].id)} and ${bad.length - 1} more lack two carried edges; every seam needs a frame line behind it (a purlin line at each joint between profile arcs), or reduce rib_spacing_m or purlin_spacing_m to carry the panel seams` : '' };
} };
