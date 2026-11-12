// Rationalisation: kilograms of steel per square metre of skin, against a band held as data (limits economy.*; placeholders).
// Mass is measured (member length x catalogue mass), the skin is the surface area; claims are not used. Not a strength check:
// a frame can be light and inadequate, which the preliminary checks and the engineer address.
import { ramp } from '../../lib/api.mjs';
import { memberGeom } from '../../lib/geom.mjs';
import { areaOf } from '../../lib/surface.mjs';
export default { id: 'steel-intensity', run(d, ctx) {
  const members = d.frame?.members ?? []; if (!members.length) return null;
  let area; try { area = areaOf(d.surface); } catch { return null; }
  let steel = 0; for (const m of members) { const s = ctx.section(m); if (s) steel += memberGeom(m).length * s.props.mass_kg_m; }
  const intensity = steel / area, good = ctx.lim('economy.steel_good_kg_m2'), bad = ctx.lim('economy.steel_bad_kg_m2');
  return { score: ramp(intensity, bad, good), evidence: { steel_kg: +steel.toFixed(1), skin_m2: +area.toFixed(2), kg_per_m2: +intensity.toFixed(2), good_kg_m2: good, bad_kg_m2: bad },
    fix: intensity > good ? `${intensity.toFixed(1)} kg of steel per m2 of skin; the band starts at ${good}: widen spacings or use lighter sections where the preliminary checks allow` : '' };
} };
