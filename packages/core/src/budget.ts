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
// Patch: 0.046 s, recalibrated in fs-fix9 (review s8 finding 3) from 0.04 s, where a 408-panel form-found panels_set took 20.0 s against an 18.8 s
// estimate. Measured on the 12 x 8 m pavilion (grid 25 x 17, 44 members): 204 panels 11.8 s, 376 panels 17.8 s, 408 panels 19.1 s (review: 20.0 s);
// fs-fix8: 282 panels 11.5 s, 828 panels 34 s, 1063 panels 50 s. 2.5 s + 0.046 s per panel is at or above every one of those points (11.8, 19.8,
// 21.3, 15.5, 40.6, 51.4 s). Ruled: about 0.001 s measured, 0.002 s kept.
export const SCORE_PER_PANEL_S = { patch: 0.046, ruled: 0.002 };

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

/**
 * Scoring a form-found net (fs-fix9, review s8 finding 3). The judge's form-finding checks cost time that grows with the grid, not
 * with the panel count: a 61 x 61 grid took 36.2 s in design_new and 35.3 s in the first frame_set, 56 x 56 26.1 s, 50 x 50 18.0 s,
 * 48 x 48 14.9 s, 40 x 40 8.3 s, 32 x 32 4.0 s, 24 x 24 1.8 s, 8 x 8 0.3 s (Node 25.9, load about 5, a fresh server per grid; the table
 * is in .agent-work/pr-body.md). Non-square grids: 61 x 40 17.8 s, 61 x 20 8.3 s, 61 x 12 4.4 s, 12 x 61 4.3 s, 40 x 24 3.7 s, 24 x 40 3.8 s.
 * The time follows the cell count N = nu x nv to about the power 1.75, and a long thin grid costs more than N alone predicts, so the
 * estimate is FORMFIND_BASE_S + FORMFIND_GRID_S x N^1.75 x (long side / short side)^0.3. The constant is the smallest that keeps the
 * estimate at or above every measured point from 576 cells up (the estimate then reads 1.0 to 1.4 times the measure). The grid term is paid
 * by the first scoring of a net without a frame (design_new) and by the first with one (frame_set), and the judge then caches it for later
 * calls on that net (the second frame_set at 40 x 40 took 2.2 s and panels_set 2.5 s), so the estimate describes the first call.
 */
export const FORMFIND_BASE_S = 1; // frame_set at 8 x 8 took 1.0 s, design_new 0.3 s
export const FORMFIND_GRID_S = 2.1e-5;
export const FORMFIND_GRID_EXPONENT = 1.75;
export const FORMFIND_ASPECT_EXPONENT = 0.3;
const gridTerm = (nu: number, nv: number): number => (nu * nv) ** FORMFIND_GRID_EXPONENT * (Math.max(nu, nv) / Math.min(nu, nv)) ** FORMFIND_ASPECT_EXPONENT;
export const formfindSeconds = (nu: number, nv: number): number => FORMFIND_BASE_S + FORMFIND_GRID_S * gridTerm(nu, nv);

/** The refusal for a form-found grid whose scoring is estimated above the call limit: the estimate, then the largest grid of the same shape that fits. */
export function gridMessage(nu: number, nv: number): string {
  // Scaling both sides by s multiplies the grid term by s^(2 x 1.75).
  const scale = ((CALL_LIMIT_S - FORMFIND_BASE_S) / (FORMFIND_GRID_S * gridTerm(nu, nv))) ** (1 / (2 * FORMFIND_GRID_EXPONENT));
  let fit: [number, number] = [Math.max(2, Math.floor(nu * scale)), Math.max(2, Math.floor(nv * scale))];
  while (formfindSeconds(...fit) > CALL_LIMIT_S && Math.max(...fit) > 2) fit = fit.map(n => Math.max(2, n - 1)) as [number, number];
  return `estimated call time ${Math.round(formfindSeconds(nu, nv))} s exceeds the ${CALL_LIMIT_S} s budget (scoring a ${nu} x ${nv} form-found net, ` +
    `${nu * nv} cells); use a coarser grid such as [${fit[0]}, ${fit[1]}] (about ${Math.round(formfindSeconds(...fit))} s)`;
}
