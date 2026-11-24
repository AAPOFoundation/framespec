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
/**
 * The remedy search of a refusal (fs-fix16, review s13 finding 2: a refusal took 12.9 s). Each candidate bay, width, profile or weight spread is built, rationalised and
 * estimated, which costs core time of its own, and a refusal that searches freely costs more than the call it refuses. The search may build REMEDY_LIMIT_S / REMEDY_S_PER_PANEL
 * panels in all and then stops, naming what it has found so far. Two refusals of conventional-2026 pavilions (258 and 268 panels) ran 5 and 6 candidates of 1,000 to 1,166
 * panels in all, 4.9 and 6.4 s in `rationalise` and about 3 s more in panelling: 0.006 s a panel, load-normalised, so the search is held to about 3 s on top of the build
 * that was refused and the first estimate (about 7 s of load-normalised cpu in all for these two refusals, which spent 5.7 s on candidates; review s13 timed 12.9 s at a load of 10 to 16).
 */
export const REMEDY_LIMIT_S = 3;
export const REMEDY_S_PER_PANEL = 0.006;
export const REMEDY_PANELS = Math.round(REMEDY_LIMIT_S / REMEDY_S_PER_PANEL);
/**
 * A remedy trial that passes the panel cap is stopped by it after 576 to 738 panels of panelling and no scoring (fs-fix17, 0.29 to 0.39 s of CPU on the 6 x 6 m patch at 0.3, 0.2 and 0.15 m,
 * against 0.8 s for 336 panels built and rationalised at 0.4 m): it counts 0.4 s of the search's allowance, so a search that keeps meeting the cap is bounded as one that builds.
 */
export const CAP_TRIAL_PANELS = Math.round(0.4 / REMEDY_S_PER_PANEL);
/** The control net of a patch or form-found design surface (a form-found net is a fitted patch): its point count and weight spread (maximum weight over minimum; 1 for a surface with no weights). */
export function netOf(surface: unknown): Net {
  const control = (surface as { control?: unknown } | undefined)?.control;
  if (!Array.isArray(control)) return { controls: 0, spread: 1 };
  let controls = 0, lo = Infinity, hi = 0;
  for (const row of control as number[][][]) for (const c of row) { controls++; const w = c.length > 3 ? c[3]! : 1; if (w > 0) { lo = Math.min(lo, w); hi = Math.max(hi, w); } }
  return { controls, spread: hi > 0 && lo > 0 ? hi / lo : 1 };
}
/**
 * Nets above 8 x 8 (fs-fix16, after fs-fix15 refined form-found nets to 10, 12, 16 ... controls a side). The per-panel and per-mould constants above were
 * measured on 8 x 8 nets (and 4 x 4: the same per-panel time, since a small net's cost is the closest-point search itself); on larger nets each panel's
 * curvature, deviation and seam reads also walk the interior knot lines (fs-judge16), so both grow with the control count beyond NET_REF_CONTROLS. The
 * per-panel time grows as (controls / 64)^0.5 and the per-mould net term as (controls / 64)^0.8, fitted to 13 panels_set calls on 8 x 8, 10 x 10, 12 x 12 and
 * 16 x 16 form-found nets (robotic-forming and conventional-2026, 102 to 313 panels, 0 to 16 moulds), each divided by the load of its moment (a fixed
 * 8 x 8 design timed first in the same process); the estimate is 0.88 to 1.13 times each. Nets of 64 controls or fewer cost what they did.
 */
export const NET_REF_CONTROLS = 64;
export const PANEL_NET_EXPONENT = 0.5;
export const MOULD_NET_EXPONENT = 0.8;
const netScale = (net: Net | undefined, exponent: number): number => net ? Math.max(1, net.controls / NET_REF_CONTROLS) ** exponent : 1;
export const panelSeconds = (cls: 'patch' | 'ruled', net?: Net): number => SCORE_PER_PANEL_S[cls] * (cls === 'patch' ? netScale(net, PANEL_NET_EXPONENT) : 1);
export const mouldSeconds = (net: Net): number => (SCORE_PER_MOULD_S.base + SCORE_PER_MOULD_S.per_control * net.controls) * netScale(net, MOULD_NET_EXPONENT) +
  SCORE_PER_MOULD_S.per_weight_spread * (net.spread - 1);

/** Most panels a call may produce within the call limit (before the net or any moulds are known: the least cost a panel can have). */
export const panelCap = (cls: 'patch' | 'ruled'): number => Math.floor((CALL_LIMIT_S - SCORE_OVERHEAD_S) / panelSeconds(cls));
export const callSeconds = (cls: 'patch' | 'ruled', panels: number, moulds = 0, net?: Net): number =>
  SCORE_OVERHEAD_S + panels * panelSeconds(cls, net) + (net && moulds ? moulds * mouldSeconds(net) : 0);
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
export type Tried = { m: number; panels: number; moulds: number; seconds: number };
export class BudgetBlocked extends Error {
  what: string; bays: boolean; tried: Tried[]; unformable: (Tried & { count: number })[];
  /** `unformable` (fs-fix18): the bays (or bounds) that meet the tolerance and the budget but leave panels that cannot be formed, which is not a build (review s14 finding 3). */
  constructor(message: string, what: string, bays: boolean, tried: Tried[], unformable: (Tried & { count: number })[] = []) { super(message); this.what = what; this.bays = bays; this.tried = tried; this.unformable = unformable; }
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
  const terms = moulds ? `${panels} panels, ${moulds} moulds at ${mouldSeconds(net).toFixed(2)} s` : `${panels} panels at about ${Number(panelSeconds('patch', net).toFixed(3))} s`;
  return `panels.max_width_m: estimated call time ${tenths(seconds)} s exceeds the ${CALL_LIMIT_S} s budget (${terms}, fit within ${Math.round(ESTIMATE_MARGIN * 100)} %)` +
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
  if ((w.moulds || w.net.controls) && overBudget(w.seconds)) throw new WorkRefusal(workMessage(w.seconds, w.panels, w.moulds, w.net), w.seconds, w.panels, w.moulds, w.net);
}

/**
 * The refusal for a panel count over the cap: the estimate, then what brings it under. `remedy` is a change design.ts has re-run (a max_width_m or bay whose build and
 * estimate were run, remedy.ts); without one (a ruled surface, or a caller outside design.ts) it names the lever and the cap, never a ratio that was not run (review s13 finding 4).
 * `net` scales the per-panel time of a patch (fs-fix18); the cap itself stays at the least cost a panel can have.
 */
export function panelCountMessage(cls: 'patch' | 'ruled', panels: number, atLeast = false, remedy?: string, net?: Net): string {
  const some = atLeast ? 'at least ' : '';
  // The per-panel time is the net's own (fs-fix18, review s14 finding 4): a net above 8 x 8 controls costs more for each panel than the least cost the cap is counted at.
  return `panels.max_width_m: estimated call time ${some}${tenths(callSeconds(cls, panels, 0, net))} s exceeds the ${CALL_LIMIT_S} s budget ` +
    `(${some}${panels} panels at about ${Number(panelSeconds(cls, net).toPrecision(3))} s each when scored); ` +
    (remedy ? remedy : `raise max_width_m or max_length_m until at most ${panelCap(cls)} panels result, or shrink the surface`);
}
/** Thrown by the caller's `afford` for a second layout (panels/module.ts `layout`) in which a retried panel cannot be formed: the refusal that layout would replace stands. */
export class RetryRejected extends Error {
  /** How many of the panels asked about cannot be formed. */
  unformable: number;
  constructor(message: string, unformable = 1) { super(message); this.unformable = unformable; }
}
/** A panel count over the cap (divide.ts), carrying what design.ts needs to re-run the lever. */
export class PanelCap extends Error {
  cls: 'patch' | 'ruled'; panels: number; atLeast: boolean;
  constructor(cls: 'patch' | 'ruled', panels: number, atLeast = false) { super(panelCountMessage(cls, panels, atLeast)); this.cls = cls; this.panels = panels; this.atLeast = atLeast; }
}
export const sampleMessage = (field: string, hint: string): string =>
  `${field}: needs more than ${CORE_LIMIT_S} s of core time (${SAMPLE_LIMIT} weighted samples at ${CORE_SAMPLES_PER_S} per second); ${hint}`;

/**
 * Scoring a form-found net (fs-fix9, review s8 finding 3; refitted in fs-fix16). The judge's form-finding checks cost time that grows with the grid, not with the
 * panel count, and since fs-fix15 refines the net to the fewest controls that fit (8, 10, 12, 16 ... a side), also with the net's controls: each node of the grid is
 * measured against the fitted patch. fs-fix9 timed an 8 x 8 net on every grid (61 x 61 36 s, 56 x 56 26 s, 50 x 50 18 s, 40 x 40 8.3 s, 30 x 30 3.4 s, at a load of about 5); a grid now brings
 * its own net (a 30 x 30 grid 12 x 12 controls on two supported edges, 16 x 16 on one; a 40 x 40 grid 12, 16 or 20; a 48 x 48 16 or 24). The two terms are fitted together on
 * those 14 calls and 28 more timed in fs-fix16 (design_new and frame_set cpu seconds, 8 x 8 to 24 x 24 controls, 12 x 12 to 56 x 56 grids, each divided by the load of its
 * moment, a fixed 8 x 8 design timed first; .agent-work/fix16/): seconds = FORMFIND_BASE_S + FORMFIND_GRID_S x N^1.4 x (controls / 64)^0.7 with N the cell count. The
 * estimate reads 0.59 to 1.65 times the measure, 0.75 to 1.25 for 32 of 42; a frame_set costs the same plus about a second. The form finding itself (`buildDoc`) takes 0.1 to 4 s
 * of it, so a net whose scoring is over the call limit is refused after it is built and before it is scored (mcp common.ts commit), the one point where its controls are
 * known; design_new refuses on the grid alone (the least net, 64 controls) only a grid that no net could score inside the limit.
 */
export const FORMFIND_BASE_S = 0.5;
export const FORMFIND_GRID_S = 0.000272;
export const FORMFIND_GRID_EXPONENT = 1.4;
export const FORMFIND_NET_EXPONENT = 0.7;
export const formfindSeconds = (nu: number, nv: number, controls = NET_REF_CONTROLS): number =>
  FORMFIND_BASE_S + FORMFIND_GRID_S * (nu * nv) ** FORMFIND_GRID_EXPONENT * (Math.max(controls, NET_REF_CONTROLS) / NET_REF_CONTROLS) ** FORMFIND_NET_EXPONENT;

/** The refusal for a form-found grid whose scoring is estimated above the call limit: the estimate, then the largest grid of the same shape that fits the same net. */
export function gridMessage(nu: number, nv: number, controls = NET_REF_CONTROLS): string {
  // Scaling both sides by s multiplies the cell term by s^(2 x 1.4).
  const scale = ((CALL_LIMIT_S - FORMFIND_BASE_S) / (formfindSeconds(nu, nv, controls) - FORMFIND_BASE_S)) ** (1 / (2 * FORMFIND_GRID_EXPONENT));
  let fit: [number, number] = [Math.max(2, Math.floor(nu * scale)), Math.max(2, Math.floor(nv * scale))];
  while (formfindSeconds(...fit, controls) > CALL_LIMIT_S && Math.max(...fit) > 2) fit = fit.map(n => Math.max(2, n - 1)) as [number, number];
  const side = Math.round(Math.sqrt(Math.max(controls, NET_REF_CONTROLS)));
  return `estimated call time ${Math.round(formfindSeconds(nu, nv, controls))} s exceeds the ${CALL_LIMIT_S} s budget (scoring a ${nu} x ${nv} form-found net, ` +
    `${nu * nv} cells${controls > NET_REF_CONTROLS ? ` fitted as ${side} x ${side} controls` : ''}); use a coarser grid such as [${fit[0]}, ${fit[1]}] (about ${Math.round(formfindSeconds(...fit, controls))} s)`;
}

/**
 * Scoring a cage (fs-fix19, review s15 finding 1; refitted in fs-fix20 after fs-judge21). fs-fix19 fitted the judge as it was: the member-on-skin row was 90 to 98 % of a cage call, because
 * its closest-point search near an uneven irregular vertex rebuilt the refinement at every evaluation, so the fit weighted each sample point of a member by its class (`cage.work`). fs-judge21
 * keeps the refinement per document, and the call fell to 0.7 to 3.5 s on every cage of 112 to 348 panels (CPU of `buildDoc` and the judge's design rows: closed 6 x 4 x 3 box 28.7 to 2.0 s,
 * side-opening 8 x 5 x 3 box 58.2 to 3.5, 20 x 3 x 2 arcade 68.5 to 3.4, guide box 15.4 to 1.3); the member row is now 30 to 45 % of it and panel-surface-deviation about as much, and
 * the cost is close to proportional to the panels and the sample points of the members.
 * The constants are a non-negative least-squares fit, on relative error, to the frame stage and the panels stage of 21 cages, each built and scored in a process of its own (17 Nov 2026, Node 25.9,
 * one 10-core Mac at a load of 4 to 6; .agent-work/fix20/t1.jsonl and t-big.jsonl): 16 closed, open, torus, equal-edge and arcade boxes of 112 to 348 panels, and 5 larger ones of 504 to 944
 * panels (an open torus, a torus of 12 x 6 divisions, a 12 x 8 x 4 box at two spacings, a 16 x 10 x 5 box), which the cap of 400 panels, then in force, did not let through. Each of the 42 estimates is 0.89 to 1.63
 * times its measure (mean 1.2): it leans high on small cages, where the fixed cost counts for most, and reads 0.9 to 1.1 times on the larger ones. fs-fix21 lifted the fixed cap of 400 panels, which
 * these fits showed to be no time limit (400 panels score in 3 s), so this estimate and CAGE_PANEL_CEILING below are the only cage limits;
 * design_score may score a second profile, which `scores` counts. `cage.work` still classes the sample points (a face that holds an uneven corner, a member along an opening's edge), at nearly the weight of a regular point
 * since the judge no longer pays for them. A call is refused only when the estimate, to one decimal, is over the limit.
 */
export const CAGE_FIXED_S = 0.2;
export const CAGE_PER_PANEL_S = 0.0014;
export const CAGE_POINT_S = { regular: 0.0008, edge_closed: 0.0008, face: 0.0015, face2: 0.0015, edge_open: 0.0025 };
/**
 * Beyond about 900 panels or 400 members a scoring costs more than the linear terms give (fs-fix21, 17 Nov 2026, with the cap of 400 panels lifted: 13 cages of 336 to 2,304 panels and 153 to
 * 1,504 members, each built in a process of its own at a load of 5 to 14, .agent-work/fix21/sweep*.jsonl): a 2,304-panel ring took 33.5 s to panel and score where the linear terms gave 18.5 s, a 1,504-member
 * box 29.8 s to frame where they gave 7 s, while the cages of 336 to 816 panels were read 1.0 to 1.4 times high as before.
 * The growth was fitted and not traced to a judge row: a term on the square of the panels and one on the square of the members, each fitted to the residuals of the larger cages,
 * brings the nine measured cages to 0.9 to 1.4 times their timed call
 * (a 2,304-panel ring 0.89, a 1,504-member box 1.12) and moves a cage under 400 panels
 * and 250 members by 0.5 s or less. The residuals were taken under a changing load, so these two are the figures to re-measure first.
 */
export const CAGE_PANEL_SQ_S = 1.5e-6;
export const CAGE_MEMBER_SQ_S = 1e-5;
/**
 * Extruded and creased cages (fs-cage-ops, 17 Nov 2026, a 10-core Mac at a load of 9 to 10, each figure read against box-3-2-1 timed in the same session, 1.18 times its estimate): cages made by `extrude` alone (a 984-panel
 * branch, a 1,016-panel prism) read as plain boxes do (1.03 after the reference), so extrusion adds no term. A creased cage costs more for its panels (the surface rows meet the sharp rules): the branch with its roof creased,
 * 422 panels, 1.64; an extruded face creased on its own, 690 panels, 1.56; a chained prism, 1.18; plain cages 0.97 to 1.28. One factor for any creased edge, 1.3 (the creased cages' mean excess, 1.26); `sharp` is the figure to re-measure.
 */
export const CAGE_CREASE_FACTOR = 1.3;
export type CageWork = { points: number; face: number; face2: number; edge_open: number; edge_closed: number; regular: number; members?: number; sharp?: number };
/** The seconds the sample points of the members cost in one scoring of the design. */
export const cageMemberSeconds = (work: CageWork): number => (Object.keys(CAGE_POINT_S) as (keyof typeof CAGE_POINT_S)[]).reduce((s, k) => s + CAGE_POINT_S[k] * work[k], 0) + CAGE_MEMBER_SQ_S * (work.members ?? 0) ** 2;
/** Cold retained reading: preparation once, no CHS discount (measure-h). */
export const wholeFrameSeconds = (size: { dofs: number; band: number } | null): number =>
  size && size.dofs > 0 && size.dofs * size.band <= 14_000_000 ? 2.03 + 0.38 * (size.dofs * size.band / 1e6) : 0;
/** Cage call cost: one native score per profile, plus one retained reading. */
export const cageSeconds = (work: CageWork, panels: number, scores = 1, retained_s = 0): number =>
  retained_s + CAGE_FIXED_S + scores * (work.sharp ? CAGE_CREASE_FACTOR : 1) * (CAGE_PER_PANEL_S * panels + CAGE_PANEL_SQ_S * panels ** 2 + cageMemberSeconds(work));
/** A change named as a remedy for a cage call must be estimated inside this share of the limit (a change estimated at 14 to 17 s took 3 to 13 s timed), because the estimate's error is wider than the 20 % of the patch fits. */
export const CAGE_REMEDY_S = 0.85 * CALL_LIMIT_S;
/** Candidate builds a cage refusal may run (each 0.1 to 0.4 s of core time: the search is held to about 3 s, as REMEDY_LIMIT_S holds the patch searches). */
export const CAGE_TRIALS = 16;
/**
 * The panel count past which no cage can be scored inside the call limit, which replaces the fixed cap of 400 panels (fs-fix21). Layout (core) does not know the members, so it uses the
 * least cost a panel can have: one scoring, and the 4 sample points that the shortest line of a one-cell-wide face gives each panel at the cheapest class. A layout that needs more is
 * refused at once with the count and what governs it; one under it is estimated from its members (cageSeconds) once it is built.
 */
export const CAGE_MIN_POINTS_PER_PANEL = 4;
export const cageFloorSeconds = (panels: number): number => CAGE_FIXED_S + CAGE_PER_PANEL_S * panels + CAGE_PANEL_SQ_S * panels ** 2 + CAGE_MIN_POINTS_PER_PANEL * CAGE_POINT_S.regular * panels;
export const CAGE_PANEL_CEILING = (() => { let n = 1; while (!overBudget(cageFloorSeconds(n))) n++; return n - 1; })();
/** A cage layout whose panel count (the spacings, the surface tolerance and the sheet together) is past CAGE_PANEL_CEILING; `by` counts the refinements each of the two cell tests asked for. */
export class CageOverBudget extends Error {
  panels: number; atLeast: boolean; spacingPanels: number; by: { tolerance: number; sheet: number };
  constructor(message: string, panels: number, atLeast: boolean, spacingPanels: number, by: { tolerance: number; sheet: number }) {
    super(message); this.panels = panels; this.atLeast = atLeast; this.spacingPanels = spacingPanels; this.by = by;
  }
}
