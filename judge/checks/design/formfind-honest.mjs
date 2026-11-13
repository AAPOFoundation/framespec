import { formMeasurements } from '../../lib/formfind.mjs';
export default { id: 'formfind-honest', applies: d => d.surface?.kind === 'formfind', run(d, ctx) {
  try {
    const s = d.surface, m = formMeasurements(s), p = ctx.params;
    const fit = Number.isFinite(s.fit_deviation_m) && s.fit_deviation_m >= 0 && Math.abs(s.fit_deviation_m - m.fit_deviation_m) <= Math.max(p.deviation_absolute_m, p.deviation_relative * m.fit_deviation_m);
    const scale = Number.isFinite(s.q_scale) && s.q_scale > 0 && Math.abs(s.q_scale / m.q_scale - 1) <= p.scale_relative;
    const residual = Number.isFinite(s.max_equilibrium_residual_kn) && s.max_equilibrium_residual_kn >= 0 && s.max_equilibrium_residual_kn < p.residual_kn && m.max_equilibrium_residual_kn < p.residual_kn;
    const score = Number(fit && scale && residual);
    return { score, evidence: { fit, scale, residual, deviation_m: m.fit_deviation_m, q_scale: m.q_scale, residual_kn: m.max_equilibrium_residual_kn },
      fix: score < 1 ? 'report the measured fit deviation, common density scale and free-node equilibrium residual honestly' : '' };
  } catch (error) { return { score: 0, evidence: { invalid: String(error.message).slice(0, 160) }, fix: 'record valid inputs and recompute all form-finding measurements' }; }
} };
