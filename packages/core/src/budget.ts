/**
 * Work budget for one server call, derived from measured cost (fs-fix8; 15 Nov 2026, Node 25.9, 10-core Mac under a load
 * of about 6; the constants are the slowest measured values rounded, so an idle machine finishes sooner).
 *
 * A call is allowed when both limits hold, and refused otherwise with the estimate and the parameter that brings it under:
 *  - core time: panelling or framing may spend CORE_LIMIT_S seconds of core time, counted in weighted surface samples
 *    (a sample costs about 1 / CORE_SAMPLES_PER_S seconds; a patch sample is weighted by its control net size / 16);
 *  - scoring time: the judge scores every call's result before it returns, so the call also costs SCORE_OVERHEAD_S plus
 *    a per-panel time that depends on the surface class (a patch or form-found panel is tested against the spline surface
 *    by closest-point search, a ruled panel is analytic).
 * The measurements are tabled in .agent-work/pr-body.md; the scoring constants belong to the judge's speed and are the
 * numbers to re-measure when the judge changes.
 */
export const CORE_LIMIT_S = 5;
export const CORE_SAMPLES_PER_S = 1_000_000; // measured 0.74e6 to 4.4e6 on panelling, 1.5e6 or more on framing
export const SAMPLE_LIMIT = CORE_LIMIT_S * CORE_SAMPLES_PER_S;
export const CALL_LIMIT_S = 20;
export const SCORE_OVERHEAD_S = 2.5; // scoring a surface with a frame and no panels: 2.2 s measured
export const SCORE_PER_PANEL_S = { patch: 0.04, ruled: 0.002 }; // measured 0.036 to 0.048 and about 0.001

/** Most panels a call may produce within the call limit. */
export const panelCap = (cls: 'patch' | 'ruled'): number => Math.floor((CALL_LIMIT_S - SCORE_OVERHEAD_S) / SCORE_PER_PANEL_S[cls]);
export const callSeconds = (cls: 'patch' | 'ruled', panels: number): number => SCORE_OVERHEAD_S + panels * SCORE_PER_PANEL_S[cls];

/** The refusal for a panel count over the cap: the estimate, then the parameters that bring it under. */
export function panelCountMessage(cls: 'patch' | 'ruled', panels: number, atLeast = false): string {
  const cap = panelCap(cls), times = Math.ceil(panels / cap * 10) / 10, some = atLeast ? 'at least ' : '';
  return `panels.max_width_m: estimated call time ${some}${Math.round(callSeconds(cls, panels))} s exceeds the ${CALL_LIMIT_S} s budget ` +
    `(${some}${panels} panels at about ${SCORE_PER_PANEL_S[cls]} s each when scored); raise max_width_m or max_length_m ` +
    `for at most ${cap} panels (${atLeast ? 'over' : 'about'} ${times}x the panel area), or shrink the surface`;
}
export const sampleMessage = (field: string, hint: string): string =>
  `${field}: needs more than ${CORE_LIMIT_S} s of core time (${SAMPLE_LIMIT} weighted samples at ${CORE_SAMPLES_PER_S} per second); ${hint}`;
