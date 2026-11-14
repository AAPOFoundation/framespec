import { patchCornerDeviation } from '../../lib/surface.mjs';
// The panels together cover the surface: the sum of their nominal areas equals the surface area computed from the profile.
// Equal area does not prove the absence of overlaps with matching gaps: panel-overlap counts those. On a roof of revolution closed
// at the crown, the skin inside a closed frame ring about the axis is a crown opening, left out of the figure and reported (up
// to thresholds frame.crown_opening_max_radius_m), and the flat disc that closes it (lib/skin.mjs crownCap) is left out with it.
// Only the skin between that ring and the axis end it closes is exempt (lib/skin.mjs crownStations): a narrow neck or vase base
// elsewhere on the profile, however small its radius, is skin the panels must cover.
import { ramp } from '../../lib/api.mjs';
import { panelGeom } from '../../lib/geom.mjs';
import { areaOf } from '../../lib/surface.mjs';
import { areaWithin, crownOf } from '../../lib/skin.mjs';
export default { id: 'panel-coverage', run(d, ctx) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  if(d.surface?.kind==='patch'&&items.some(p=>patchCornerDeviation(d.surface,p)>ctx.lim('cladding.surface_tolerance_m')))return {score:0,evidence:{uv_geometry_mismatch:true},fix:'place panel corners on the surface at their own uv corners before claiming coverage'};
  let area; try { area = areaOf(d.surface); } catch { return { score: 0, evidence: { surface: 'missing or unreadable' }, fix: 'declare the surface (kind with profile or control)' }; }
  const crown = crownOf(d, ctx.thresholds.frame), ring = crown.ring, open = ring ? areaWithin(d.surface, ring, crown.stations) : 0;
  const covered = crown.items.reduce((n, p) => n + panelGeom(p).area, 0), ratio = covered / (area - open);
  return { score: ramp(Math.abs(ratio - 1), ctx.params.bad_gap, ctx.params.good_gap),
    evidence: { surface_m2: +area.toFixed(3), panels_m2: +covered.toFixed(3), ratio: +ratio.toFixed(4), ...(open ? { crown_opening_m2: +open.toFixed(3), crown_ring_radius_m: +ring.toFixed(3), crown_cap: crown.cap?.id ?? null } : {}) },
    fix: Math.abs(ratio - 1) > ctx.params.good_gap ? `panels cover ${(ratio * 100).toFixed(1)} % of the surface; rerun panels_set over the whole surface` : '' };
} };
