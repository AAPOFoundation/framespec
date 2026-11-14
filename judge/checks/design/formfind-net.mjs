import { ramp } from '../../lib/api.mjs';
import { formMeasurements } from '../../lib/formfind.mjs';
export default { id: 'formfind-net', applies: d => d.surface?.kind === 'formfind', run(d, ctx) {
  try {
    const m = formMeasurements(d.surface), tol = ctx.lim('cladding.surface_tolerance_m');
    const score = ramp(m.two_way_deviation_m / tol, ctx.params.bad_ratio, 1);
    return { score, evidence: { nodes: m.points.length, deviation_m: m.two_way_deviation_m, tolerance_m: tol },
      fix: score < 1 ? 'fit the patch to the equilibrium net within the fabrication surface tolerance' : '' };
  } catch (error) { return { score: 0, evidence: { invalid: String(error.message).slice(0, 160) }, fix: 'provide valid supported form-finding inputs and a finite fitted patch' }; }
} };
