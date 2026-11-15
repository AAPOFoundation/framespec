/**
 * Work budget for one server call, derived from measured cost (fs-fix8, recalibrated in fs-fix14; 15 Nov 2026, Node 25.9, 10-core Mac under a
 * load of about 5; the scoring constants are a fit to measured times, tabled below).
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
/**
 * Calibrated in fs-fix14 (review s12 finding 2) as an unbiased fit, not an upper bound. Review s12 timed the refused calls with the check off:
 * the estimate read 1.25 to 1.38 times real time and refused calls that finished in 15.4 s and 16.4 s. The fit below is least squares on relative error
 * over 18 stdio panels_set calls on one 10-core Mac at a load of about 5 (15 Nov 2026, Node 25.9; .agent-work/fix14/v/cal-before.json): conventional-2026
 * pavilions of 176 to 332 panels (23 to 41 moulds) 14.6 to 27.2 s, robotic pavilions of 176 to 366 panels 10.7 to 20.5 s, and rational 4 x 4 patches of
 * weights 2 to 12 (52 to 129 panels, 12 to 23 moulds) 7.8 to 36.9 s. Each estimate is within ESTIMATE_MARGIN of its measured time (ratios 0.86 to 1.16, 16 of 18
 * within 10 %): the pavilion's 196-panel call, refused at 20.5 s before, is estimated 16.1 s and took 15.0 s; the 282-panel one, 21.8 s against 22.2 s.
 * A machine under heavier load is slower than this and an idle one faster; a call is refused only when its estimate, to one decimal, is over the limit.
 */
export const ESTIMATE_MARGIN = 0.2;
export const SCORE_OVERHEAD_S = 2; // scoring a surface with a frame and no panels: 2.2 s measured
export const SCORE_PER_PANEL_S = { patch: 0.05, ruled: 0.002 }; // ruled: about 0.001 s measured, 0.002 s kept
/**
 * Moulds (fs-fix13, review s11 finding 3). Where panels are formed on moulds the judge also checks each mould against the design surface
 * (surface-deviation: a lattice of closest-point searches, bounded between samples) and projects every moulded panel onto its mould along
 * every border (kink-angle, divergence), which costs more than the panels themselves. The time per mould grows with the design surface's
 * control net (a form-found net, fitted as an 8 x 8 patch: 0.18 s; a 4 x 4 net: 0.08 s) and, on a rational surface, with its weight spread
 * (maximum over minimum weight, which loosens the bounds the closest-point search prunes with): 0.11 s for each unit above 1, 1.3 s at 12.
 */
export const SCORE_PER_MOULD_S = { base: 0.05, per_control: 0.002, per_weight_spread: 0.11 };
export type Net = { controls: number; spread: number };
/** The control net of a patch or form-found design surface (a form-found net is a fitted patch): its point count and weight spread (maximum weight over minimum; 1 for a surface with no weights). */
export function netOf(surface: unknown): Net {
  const control = (surface as { control?: unknown } | undefined)?.control;
  if (!Array.isArray(control)) return { controls: 0, spread: 1 };
  let controls = 0, lo = Infinity, hi = 0;
  for (const row of control as number[][][]) for (const c of row) { controls++; const w = c.length > 3 ? c[3]! : 1; if (w > 0) { lo = Math.min(lo, w); hi = Math.max(hi, w); } }
  return { controls, spread: hi > 0 && lo > 0 ? hi / lo : 1 };
}
export const mouldSeconds = (net: Net): number => SCORE_PER_MOULD_S.base + SCORE_PER_MOULD_S.per_control * net.controls + SCORE_PER_MOULD_S.per_weight_spread * (net.spread - 1);

/** Most panels a call may produce within the call limit (before any moulds are known: the least cost a panel can have). */
export const panelCap = (cls: 'patch' | 'ruled'): number => Math.floor((CALL_LIMIT_S - SCORE_OVERHEAD_S) / SCORE_PER_PANEL_S[cls]);
export const callSeconds = (cls: 'patch' | 'ruled', panels: number, moulds = 0, net?: Net): number =>
  SCORE_OVERHEAD_S + panels * SCORE_PER_PANEL_S[cls] + (net && moulds ? moulds * mouldSeconds(net) : 0);
/** Seconds to one decimal: a refusal never prints the limit as the figure that exceeds it. */
export const tenths = (seconds: number): string => (Math.round(seconds * 10) / 10).toFixed(1);
/** A call is over the budget only when its estimate, to one decimal, is over the limit (so "20.0 s exceeds the 20 s budget" cannot be printed). */
export const overBudget = (seconds: number): boolean => Math.round(seconds * 10) / 10 > CALL_LIMIT_S;

/** A rationalised schedule whose estimate is over the call limit: the estimate and its terms, for the caller that can run remedies. */
export class WorkRefusal extends Error {
  seconds: number; panels: number; moulds: number; net: Net; remedy: string | undefined;
  constructor(message: string, seconds: number, panels: number, moulds: number, net: Net, remedy?: string) {
    super(message); this.seconds = seconds; this.panels = panels; this.moulds = moulds; this.net = net; this.remedy = remedy;
  }
}
/**
 * A tolerance remedy that exists but is over the call budget: panelise found no bay that meets the surface tolerance inside it. `tried` are the
 * bays it ran (coarse to fine) with their panel counts and estimates; the caller re-runs the build on other levers before it refuses.
 */
export class BudgetBlocked extends Error {
  what: string; bays: boolean; tried: { m: number; panels: number; moulds: number; seconds: number }[];
  constructor(message: string, what: string, bays: boolean, tried: { m: number; panels: number; moulds: number; seconds: number }[]) { super(message); this.what = what; this.bays = bays; this.tried = tried; }
}
/** A bay (or panel bound) that meets the surface tolerance and the budget, found when the one asked for does not meet the tolerance. */
export class ToleranceRemedy extends Error {
  what: string; m: number; panels: number; bays: boolean;
  constructor(message: string, what: string, m: number, panels: number, bays: boolean) { super(message); this.what = what; this.m = m; this.panels = panels; this.bays = bays; }
}

/**
 * The refusal for a rationalised schedule whose panels and moulds are estimated over the call limit: the estimate with its terms to one
 * decimal and its stated margin, then `remedy`, which remedy.ts has built by re-running the estimate on the changed design.
 */
export function workMessage(seconds: number, panels: number, moulds: number, net: Net, remedy?: string): string {
  return `panels.max_width_m: estimated call time ${tenths(seconds)} s exceeds the ${CALL_LIMIT_S} s budget (${panels} panels, ${moulds} moulds at ${mouldSeconds(net).toFixed(2)} s, fit within ${Math.round(ESTIMATE_MARGIN * 100)} %)` +
    (remedy ? `; ${remedy}` : '; shrink the surface');
}
/** The estimate of a built schedule: its seconds and the terms. */
export function workOf(surface: unknown, schedule: { items: unknown[]; moulds?: unknown[] }): { seconds: number; panels: number; moulds: number; net: Net } {
  const net = netOf(surface), moulds = schedule.moulds?.length ?? 0, panels = schedule.items.length;
  return { seconds: callSeconds('patch', panels, moulds, net), panels, moulds, net };
}
/** Throws a WorkRefusal when the panels and moulds of a built schedule are estimated over the call limit. */
export function checkWork(surface: unknown, schedule: { items: unknown[]; moulds?: unknown[] }): void {
  const w = workOf(surface, schedule);
  if (w.moulds && overBudget(w.seconds)) throw new WorkRefusal(workMessage(w.seconds, w.panels, w.moulds, w.net), w.seconds, w.panels, w.moulds, w.net);
}

/** The refusal for a panel count over the cap: the estimate, then the parameters that bring it under. */
export function panelCountMessage(cls: 'patch' | 'ruled', panels: number, atLeast = false): string {
  const cap = panelCap(cls), times = Math.ceil(panels / cap * 10) / 10, some = atLeast ? 'at least ' : '';
  return `panels.max_width_m: estimated call time ${some}${tenths(callSeconds(cls, panels))} s exceeds the ${CALL_LIMIT_S} s budget ` +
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
