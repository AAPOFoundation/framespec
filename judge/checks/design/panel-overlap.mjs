import { patchCornerDeviation } from '../../lib/surface.mjs';
// Every part of the skin is under exactly one panel. panel-coverage sums areas, and a bare half offsets a doubled half there;
// this row counts: the skin's parameter rectangle is cut into cells and each cell centre is looked up in every panel
// (lib/skin.mjs census). The score falls with the share of cells that are bare or under more than one panel. Cells are equal
// in the parameters, not in area. The crown opening of a roof of revolution (inside a frame ring, between it and the axis end
// it closes: lib/skin.mjs crownStations) is left out.
import { ramp } from '../../lib/api.mjs';
import { census, crownOf } from '../../lib/skin.mjs';
export default { id: 'panel-overlap', run(d, ctx) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  if(d.surface?.kind==='patch'&&items.some(p=>patchCornerDeviation(d.surface,p)>ctx.lim('cladding.surface_tolerance_m')))return {score:0,evidence:{uv_geometry_mismatch:true},fix:'place panel corners on the surface at their own uv corners before claiming overlap'};
  let c; try { const crown = crownOf(d, ctx.thresholds.frame); c = census(d.surface, crown.items, ctx.params.cells, crown.ring, crown.stations); } catch { return null; }
  const wrong = c.bare + c.doubled;
  return { score: ramp(wrong, ctx.params.bad_share, ctx.params.good_share), evidence: { cells: c.cells, bare_share: +c.bare.toFixed(4), doubled_share: +c.doubled.toFixed(4) },
    fix: wrong > ctx.params.good_share ? `${(c.bare * 100).toFixed(1)} % of the skin is bare and ${(c.doubled * 100).toFixed(1)} % is under two panels; rerun panels_set so each part is covered once` : '' };
} };
