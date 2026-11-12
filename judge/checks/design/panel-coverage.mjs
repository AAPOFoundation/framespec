// The panels together cover the surface: the sum of their nominal areas equals the surface area computed from the profile.
// Equal area does not prove the absence of overlaps with matching gaps; that case is on the validator's list.
import { ramp } from '../../lib/api.mjs';
import { panelGeom } from '../../lib/geom.mjs';
import { areaOf } from '../../lib/surface.mjs';
export default { id: 'panel-coverage', run(d, ctx) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  let area; try { area = areaOf(d.surface); } catch { return { score: 0, evidence: { surface: 'missing or unreadable' }, fix: 'declare the surface (kind with profile or control)' }; }
  const covered = items.reduce((n, p) => n + panelGeom(p).area, 0), ratio = covered / area;
  return { score: ramp(Math.abs(ratio - 1), ctx.params.bad_gap, ctx.params.good_gap),
    evidence: { surface_m2: +area.toFixed(3), panels_m2: +covered.toFixed(3), ratio: +ratio.toFixed(4) },
    fix: Math.abs(ratio - 1) > ctx.params.good_gap ? `panels cover ${(ratio * 100).toFixed(1)} % of the surface; rerun panels_set over the whole surface` : '' };
} };
