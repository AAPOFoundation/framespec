import { CALL_LIMIT_S, mouldSeconds, REMEDY_LIMIT_S, overBudget, SCORE_PER_MOULD_S, tenths } from './budget.ts';
import type { Net } from './budget.ts';

/**
 * Remedies for a call the budget refuses (fs-fix14, review s12 findings 2 and 3). A remedy is named only after the same estimate has been run on
 * it: `run` builds the changed design (panelling and rationalising, about 0.5 s) and returns its panel and mould counts and estimated seconds.
 * Moulds do not fall with the panel count (review s12: 40 moulds at 366 panels, 24 at 196), so a panel count never stands for a remedy.
 */
export type Trial = { panels: number; moulds: number; seconds: number; unformable: number; at?: string; bound?: number };
export type Change = { max_width_m?: number; max_length_m?: number; bay_m?: number; profile?: string; spread?: number };
export type Levers = {
  /** The sheet's usable width: a max_width_m above it changes nothing. */
  usable_width_m: number;
  /** The max_width_m in force (undefined: the sheet's usable width) and the frame's bays (null: none). */
  max_width_m: number | undefined; bay_m: number | null;
  net: Net;
  /**
   * Set when the refusal is blocked (no bay or panel bound that meets the surface tolerance fits the budget): the coarsest bound that meets the tolerance, which another
   * profile is run at (fs-fix17, review s13 finding 3) because, unbounded, it asks for the panels that fail the tolerance.
   */
  blocked?: { m: number; bays: boolean; /** fs-fix18: the bound meets the tolerance and the budget but leaves panels unformable; the other profile is run at the frame in force only. */ unformable?: boolean };
  /** Another profile that forms the surface without moulds, when the profile in force uses them. */
  other_profile: string | undefined;
  /** Weights are a lever on a patch whose net carries them. */
  weights: boolean;
  /** `grace`: run it although the search's allowance is spent (the one more width `nearest` may take when it holds no build). */
  run(change: Change, grace?: boolean): Trial | null;
  /** True once the search has built its allowance of panels (budget.ts REMEDY_LIMIT_S): the candidates left were not run. */
  stopped?: () => boolean;
};
const WIDTHS_M = [0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.75, 0.9, 1, 1.2, 1.5, 2];
const BAYS_M = [0.5, 0.75, 1, 1.2, 1.5, 2, 2.5, 3];
const SPREADS = [8, 4, 2, 1.5];
const builds = (t: Trial | null): t is Trial => t !== null && !overBudget(t.seconds) && t.unformable === 0;
type Found = { value: number; trial: Trial | null; ok: boolean; why?: string };

/**
 * The finest value of a list ordered from dearest to cheapest (ascending widths or bays; descending weight spreads) whose estimate is inside the budget, by bisection (a wider panel or larger bay is
 * cheaper). That value is the best the lever can do, since wider panels also form worse: it builds when nothing is left unformable, and otherwise the
 * lever is reported with the figures of that value. Undefined when the list is empty.
 */
function finest(values: number[], trial: (v: number) => Trial | null): Found | undefined {
  if (!values.length) return undefined;
  const within = (t: Trial | null): t is Trial => t !== null && !overBudget(t.seconds);
  const coarsest = trial(values.at(-1)!);
  if (!within(coarsest)) return { value: values.at(-1)!, trial: coarsest, ok: false, why: 'budget' };
  let lo = 0, hi = values.length - 1, best = { value: values[hi]!, trial: coarsest };
  while (lo < hi) {
    const mid = (lo + hi) >> 1, t = trial(values[mid]!);
    if (within(t)) { best = { value: values[mid]!, trial: t }; hi = mid; } else lo = mid + 1;
  }
  return builds(best.trial) ? { ...best, ok: true } : { ...best, ok: false, why: 'formable' };
}
/**
 * The panel widths nearest the request that build (fs-fix18, review s14 finding 4). `values` run from the width nearest the request (the dearest) to the widest. The search is
 * `finest`'s bisection without its first trial of the widest width: the widest is run only when no narrower width has fitted, so that trial's share of the search's allowance
 * (budget.ts REMEDY_LIMIT_S, 86 to 213 panels of 500) goes to the widths near the answer, and a width such as 0.45 m is reached where 0.5 m was named when the allowance ran out
 * first. When the allowance is spent and nothing has fitted, the widest still gets its trial (`grace`), so that something is named. `stopped` is the allowance.
 */
export function nearest(values: number[], trial: (v: number, grace?: boolean) => Trial | null, stopped: () => boolean = () => false): Found | undefined {
  if (!values.length) return undefined;
  const within = (t: Trial | null): t is Trial => t !== null && !overBudget(t.seconds);
  let lo = 0, hi = values.length - 1, best: { index: number; trial: Trial } | undefined;
  while (lo < hi && !stopped()) {
    const mid = (lo + hi) >> 1, t = trial(values[mid]!);
    if (within(t)) { best = { index: mid, trial: t }; hi = mid; } else lo = mid + 1;
  }
  if (!best) {
    // Nothing narrower fitted (or the allowance ended): the widest is the one left, and its trial is what is reported when it too is over the budget.
    const widest = trial(values[hi]!, true);
    if (!within(widest)) return { value: values[hi]!, trial: widest, ok: false, why: 'budget' };
    best = { index: hi, trial: widest };
  }
  const found = { value: values[best.index]!, trial: best.trial };
  return builds(best.trial) ? { ...found, ok: true } : { ...found, ok: false, why: 'formable' };
}
type From = { panels: number; moulds?: number; atLeast?: boolean };
// `atLeast`: the refused build stopped counting past the panel cap, so its count is a floor.
const counts = (t: { panels: number; moulds: number }, from: From) =>
  `${t.panels} panels${t.panels === from.panels ? '' : ` (from ${from.atLeast ? 'at least ' : ''}${from.panels})`}, ${t.moulds} moulds${t.moulds === from.moulds || from.moulds === undefined ? '' : ` (from ${from.moulds})`}`;
const change = (what: string, from: From, t: Trial) =>
  `${what}: ${counts(t, from)}, ${tenths(t.seconds)} s`;

/**
 * What to change, with the estimate re-run on it. `from` is the refused build. Levers are tried in this order and the first that builds is named
 * alone: a wider max_width_m, larger bays, the profile that needs no moulds, lower weights. A lever that does not build is reported with the
 * figures of the coarsest value tried, so the refusal says that the moulds did not fall with the panels. The text is the refusal's last clauses
 * (the interface keeps the first and last, 300 bytes in all): lever statements that failed come first, then the lever that builds, led by the
 * weights' cost when the net has weights.
 */
export function remedyText(from: From & { seconds: number; at?: string; unformable?: number }, levers: Levers): string {
  const failed: string[] = [], { net } = levers, w0 = levers.max_width_m ?? levers.usable_width_m;
  const cost = mouldSeconds(net), weight = SCORE_PER_MOULD_S.per_weight_spread * (net.spread - 1);
  const heavy = net.spread > 1 && weight >= 0.2;
  // A blocked build (no bay meets the tolerance inside the budget) is described by the finer bay that did: its figures, with the weights' share of each mould.
  const lead = from.unformable !== undefined ? `${from.at} leave ${from.unformable} panels unformable: `
    : from.at ? `${from.at} take ${tenths(from.seconds)} s on ${from.moulds} moulds${heavy ? ` (weights ${Number(net.spread.toFixed(1))}:1: ${weight.toFixed(1)} s of each)` : ''}: `
    : heavy ? `weights ${Number(net.spread.toFixed(1))}:1 cost ${weight.toFixed(1)} s of each ${cost.toFixed(1)} s mould: ` : '';
  let named: string | undefined, tried = false;
  const lever = (found: Found | undefined, say: (v: number) => string, notBuilt: (v: number) => string) => {
    if (!found || named) return;
    tried = true;
    if (!found.ok) {
      if (found.trial) failed.push(found.why === 'budget' ? `${notBuilt(found.value)} still takes ${tenths(found.trial.seconds)} s: ${counts(found.trial, from)}`
        : `${notBuilt(found.value)} is inside the budget (${tenths(found.trial.seconds)} s) but leaves ${found.trial.unformable} panels unformable: ${counts(found.trial, from)}`);
      return;
    }
    named = change(say(found.value), from, found.trial!);
  };
  const widths = WIDTHS_M.filter(w => w > w0 + 1e-9 && w <= levers.usable_width_m + 1e-9);
  if (levers.max_width_m !== undefined && !widths.includes(levers.usable_width_m) && levers.usable_width_m > w0 + 1e-9) widths.push(levers.usable_width_m);
  lever(nearest(widths, (w, grace) => levers.run({ max_width_m: w }, grace), levers.stopped), v => `set max_width_m to ${v}`, v => `max_width_m ${v}`);
  if (levers.bay_m !== null) {
    lever(finest(BAYS_M.filter(b => b > levers.bay_m! + 1e-9), b => levers.run({ bay_m: b })), v => `frame_set rib_spacing_m and purlin_spacing_m ${v} build it`, v => `bays of ${v} m`);
  }
  if (!named && levers.other_profile) {
    // The other profile as it stands, then (a blocked build) at the blocked bounds: the two changes are named together, since either alone leaves the tolerance unmet.
    const blocked = levers.blocked, other = levers.other_profile;
    let t = levers.run({ profile: other }), atBound = false;
    if (!builds(t) && blocked && !blocked.unformable) { t = levers.run({ profile: other, ...(blocked.bays ? { bay_m: blocked.m } : { max_width_m: blocked.m, max_length_m: blocked.m }) }); atBound = true; }
    if (builds(t)) {
      // The refusal's lead already names the bound (`from.at`), so the clause stays within the tool's 300 bytes with two-digit cell numbers; it is the build at that bound that is named,
      // unless the profile's own run built at the frame in force or followed its tolerance remedy to another bound (fs-fix18: a bay the first profile could not form is skipped, and a
      // layout laid again along v can build where the first profile's could not), which is then said.
      const current = ` at the current ${blocked?.bays === false ? 'bounds' : 'frame'}`;
      const where = !from.at ? t.at ?? '' : atBound || (t.bound !== undefined && blocked && Math.abs(t.bound - blocked.m) < 1e-9) ? '' : t.bound === undefined ? current : t.at ?? '';
      named = from.unformable === undefined && from.at ? `${other}${where} forms ${t.panels} panels on ${t.moulds} moulds in ${tenths(t.seconds)} s` : `${other}${where} forms ${counts(t, from)}, ${tenths(t.seconds)} s`;
    }
  }
  if (!named && levers.weights && net.spread > 1) {
    const found = finest(SPREADS.filter(s => s < net.spread - 1e-9).sort((a, b) => b - a), s => levers.run({ spread: s }));
    if (found?.ok) named = change(`weights of ${found.value}:1${found.trial!.at ?? ''} build it`, from, found.trial!);
  }
  if (!named && !tried && !lead && !levers.other_profile) return '';
  const stopped = levers.stopped?.() ? ` (search stopped at its ${REMEDY_LIMIT_S} s limit)` : '';
  const none = from.unformable !== undefined ? `no other profile forms it either${stopped}` : `no change tried builds it inside the ${CALL_LIMIT_S} s budget${stopped}`;
  return [...failed, `${lead}${named ?? none}${named ? stopped : ''}`].join('; ');
}
