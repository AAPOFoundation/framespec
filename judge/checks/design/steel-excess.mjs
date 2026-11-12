// Steel per square metre of skin far above anything a roof needs (limits economy.steel_excess_*; placeholders). steel-intensity
// grades the ordinary band and has weight 1; this row begins where that one has long reached 0, and is critical: at several
// times the band the frame is not a rationalised design, whatever else scores well. Mass is measured, not claimed.
import { ramp } from '../../lib/api.mjs';
import { memberGeom } from '../../lib/geom.mjs';
import { areaOf } from '../../lib/surface.mjs';
export default { id: 'steel-excess', run(d, ctx) {
  const members = d.frame?.members ?? []; if (!members.length) return null;
  let area; try { area = areaOf(d.surface); } catch { return null; }
  let steel = 0; for (const m of members) { const s = ctx.section(m); if (s) { try { steel += memberGeom(m).length * s.props.mass_kg_m; } catch { /* doc-wellformed */ } } }
  const intensity = steel / area, good = ctx.lim('economy.steel_excess_good_kg_m2', ctx.params.good_kg_m2), bad = ctx.lim('economy.steel_excess_bad_kg_m2', ctx.params.bad_kg_m2);
  return { score: ramp(intensity, bad, good), evidence: { kg_per_m2: +intensity.toFixed(1), good_kg_m2: good, bad_kg_m2: bad },
    fix: intensity > good ? `${intensity.toFixed(0)} kg of steel per m2 of skin, against ${good}: widen rib_spacing_m and purlin_spacing_m or use lighter sections` : '' };
} };
