import { formPatch, patchHeight } from '../../lib/formfind.mjs';
export default { id: 'formfind-rise', applies: d => d.surface?.kind === 'formfind', run(d, ctx) {
  try {
    const height = patchHeight(formPatch(d.surface)), rise = d.surface.rise_m;
    const error = Number.isFinite(rise) && rise > 0 ? Math.abs(height / rise - 1) : Infinity, score = Number(error <= ctx.params.relative);
    return { score, evidence: { height_m: height, rise_m: rise, relative_error: Number.isFinite(error) ? error : null },
      fix: score < 1 ? 'fit the patch so its highest point reaches the requested rise within one percent' : '' };
  } catch { return { score: 0, evidence: { patch: 'unreadable' }, fix: 'record a finite fitted patch and a positive rise' }; }
} };
