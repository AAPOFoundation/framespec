import { buildDoc, registry } from '../../core/src/design.ts';
import type { DesignDoc, Spec } from '../../core/src/model.ts';
import { drivers, scoreDesign, scoreSummary } from '../../../judge/lib/score.mjs';
import { definitions } from './tools/index.ts';
import { openDesign, saveDesign } from './store.ts';
import { refuse, translate, validate } from './validate.ts';
import { CAGE_PANEL_CEILING, CAGE_REMEDY_S, CAGE_TRIALS, CageOverBudget, CALL_LIMIT_S, cageSeconds, formfindSeconds, gridMessage, netOf, overBudget, tenths } from '../../core/src/budget.ts';
import type { CageWork } from '../../core/src/budget.ts';

export type Env = { workspace: string; tool: string; briefWork?: ReturnType<typeof briefBudget> };
export { root, context, scope } from './context.ts';
import { context, scope } from './context.ts';
import { leversOf, teachingFix } from './levers.ts';
import { architectureSummary, conciseFix } from './reply.ts';
import { REMEDY_REAL_OVER_ESTIMATE } from './clash.ts';
const cards = new Map<string, Promise<any>>();
export function scored(doc: DesignDoc, profile = doc.profile!) {
  const key = `${doc.spec_hash}:${profile}`;
  if (!cards.has(key)) {
    const pending = scoreDesign(doc, context(profile));
    cards.set(key, pending);
    pending.catch(() => { if (cards.get(key) === pending) cards.delete(key); });
    while (cards.size > 32) cards.delete(cards.keys().next().value!);
  }
  return cards.get(key)!;
}
/** The tool a result names next: design_export only for a design at or over the bar; below it design_score, which lists what to change (review s15 finding 5: a design below the bar was offered export). */
export const after = (accepted: string | undefined, step: string): string => (step === 'design_export' && accepted === 'no' ? 'design_score' : step);
export const verdict = (passes: boolean) => passes ? 'yes' : 'no';
export function state(doc: DesignDoc) {
  const frame = doc.frame.members.length > 0, panels = doc.panels.items.length > 0;
  const status = !frame && !panels ? 'surface only; not yet scored as a building: run frame_set, then panels_set' :
    !frame ? 'panels only; not yet scored as a building: run frame_set' :
    !panels ? 'frame only; not yet scored as a building: run panels_set' : 'frame and panels present';
  return { status, preliminary: true, ...(doc.measurements ? { measurements: doc.measurements } : {}),
    ...(doc.crown_summary ? { crown_summary: doc.crown_summary } : {}) };
}
/** Cage edits carry short measurements; design_describe diagnostic pages retain the full block. */
export const brief = (doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>) => doc.surface.kind === 'cage' ? { measurements: reg.get('cage').api!.short(doc.measurements), body: reg.get('cage').api!.body(doc) } : {};
export async function structureNote(doc: DesignDoc): Promise<string> {
  const card = await scored(doc);
  const checks = card.rows.filter((r: any) => r.id.startsWith('prelim-') && r.status !== 'n/a').map((r: any) => r.id);
  return (checks.length ? `Preliminary checks run: ${checks.join(', ')}.` : 'No preliminary structural checks apply to this stage.') +
    ' A licensed structural engineer must verify the design.';
}
export function supportReport(doc: DesignDoc, card: any) {
  if (!doc.panels.items.length) return {};
  const row = card.rows.find((r: any) => r.id === 'panel-support');
  const count = row?.evidence?.unsupported;
  if (count === 0) return {};
  if (typeof count !== 'number') return { panel_support: { unassessed: doc.panels.items.length,
    reason: 'support check unavailable; no claim of two carried edges' } };
  return { panel_support: { without_two_carried_edges: count,
    reason: !doc.frame.members.length ? 'no frame; run frame_set' :
      'sheet or curvature subdivisions leave seams between frame lines; use frame_set with closer rib_spacing_m or purlin_spacing_m so panel edges land on members, then design_score to recheck support' } };
}
export const score = async (doc: DesignDoc, teach = true) => {
  const card = await scored(doc), summary = scoreSummary(card);
  // brief_set shows only totals: its optional search supplies the one actionable improvement.
  if (!teach) return { ...summary, accepted: verdict(card.accepted), scope };
  // The row that limits a form-found design's total is shown with its fix even where three rows score lower (review s15 finding 5: the pilot's limiting row was the bend radius of a free edge; the second
  // pilot's was the deflection of a purlin held at its ends only; fs-fix27: a cage's purlin rows likewise). A lever re-run for it (bendLever, supportLever, purlinLever) is named in that fix.
  const lead = doc.surface.kind === 'formfind' ? ['panel-bend-radius', 'prelim-purlin-deflection'] : doc.surface.kind === 'cage' ? ['prelim-purlin-deflection', 'prelim-purlin-bending'] : [];
  const limiting = lead.includes(card.limited_by) && !summary.worst.some((r: any) => r.id === card.limited_by) ? card.rows.find((r: any) => r.id === card.limited_by) : undefined;
  const worst = limiting ? [...summary.worst.slice(0, 2), { id: limiting.id, score: limiting.score, fix: limiting.fix ?? limiting.evidence?.error }] : summary.worst;
  const levers = await leversOf(doc, card, worst.map((r: any) => r.id));
  return { ...summary, accepted: verdict(card.accepted), scope,
    ...(doc.brief ? { architecture: architectureSummary((await registry()).get('brief').api!.score(doc)) } : {}),
    ...(!doc.frame.members.length || !doc.panels.items.length ? { stage_score: state(doc).status } : {}),
    worst: worst.map((r: any) => ({ ...r, fix: conciseFix(teachingFix(doc, { ...r, evidence: card.rows.find((x: any) => x.id === r.id)?.evidence }, levers)) })), ...supportReport(doc, card) };
};
export async function profiles(doc: DesignDoc) {
  const reg = await registry(), result: Record<string, object> = {};
  for (const id of reg.get('profiles').api!.list()) {
    const card = await scored(doc, id);
    result[id] = { total: card.total, accepted: verdict(card.accepted), limited_by: card.limited_by, scope };
  }
  return { profiles: result, drivers: drivers(doc, context(doc.profile!)) };
}
export const round = (value: number) => Number(value.toFixed(6));
export function handler(tool: string, run: (args: any, env: Env) => Promise<object>) {
  return async (input: any, env: Env): Promise<object> => {
    try {
      validate(tool, input, definitions.find(d => d.name === tool)!.inputSchema);
      const result = await run(structuredClone(input), { workspace: env.workspace, tool });
      if (Buffer.byteLength(JSON.stringify(result)) > 8192) {
        refuse(tool, tool === 'design_new' ? 'surface' : tool === 'catalog_find' ? 'kind' : 'design', 'result exceeds 8192 bytes', 'use design_describe with limit 1, or catalog_find with a family filter');
      }
      return result;
    } catch (error) { return translate(tool, error, input); }
  };
}
export async function opened(env: Env, design?: string) {
  const reg = await registry(), spec = openDesign(env.workspace, env.tool, design);
  return { reg, spec, doc: buildDoc(spec, reg) };
}
/** Cage calls are guarded before scoring. A refused layout searches bounded, rebuilt remedies in order of least geometric change. */
type Trial = { text: string; members: number; panels: number; seconds: number };
/** The estimate of a cage call (budget.ts `cageSeconds`) for the document and the number of scorings the tool makes; a caller may pass its own (the tests do, to run the refusal on a design the real estimate lets through). */
export type Estimate = (doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>, scores: number) => number;
const estimate: Estimate = (doc, reg, scores) => cageSeconds(reg.get('cage').api!.work(doc.surface, doc.frame.members) as CageWork, doc.panels.items.length, scores);
/** One deterministic allowance covers planning, the retained build/score and optional improvements. No clock controls the reply. */
export function briefBudget(plan: { surface: Spec['surface']; evaluations: number }, reg: Awaited<ReturnType<typeof registry>>) {
  // B16 before reuse: 9.1 s / two evaluations / 70 faces. Keep that conservative planning allowance after clipping reuse.
  const cage = plan.surface.kind === 'cage';
  const planning_s = plan.evaluations * (cage ? 0.065 * reg.get('cage').api!.cage(plan.surface).faces.length : 0.5);
  let spent_s = planning_s;
  const cost = (doc: DesignDoc) => {
    if (doc.surface.kind !== 'cage') return 1.5;
    const chs = doc.frame.members.every(m => reg.get('catalog').api!.section(m.section)?.od_mm !== undefined);
    return REMEDY_REAL_OVER_ESTIMATE[chs ? 'chs' : 'other'] * estimate(doc, reg, 1);
  };
  return {
    get seconds() { return spent_s; },
    built(doc: DesignDoc) { spent_s = planning_s + cost(doc); },
    reserve(doc: DesignDoc, scale = 1) {
      // Smaller bays can grow both the member/panel count and their pair checks; reserve before constructing the candidate.
      const next_s = cost(doc) / (doc.surface.kind === 'cage' ? scale ** 4 : 1);
      if (spent_s + next_s > 12) return false;
      spent_s += next_s; return true;
    },
  };
}
const compact = (x: number) => Number(x.toPrecision(4));
type Search = { trial?: Trial; spacingHolds: boolean };
/** What set the count of a layout refused past the ceiling (core CageOverBudget): where the surface tolerance or the sheet set it, a wider spacing (and for the tolerance a larger sheet) leaves it where it was, so none is tried. */
type Governs = { tolerance: boolean; sheet: boolean };
/** A trial whose layout runs to the ceiling and fails costs about 4 s of core time (the judge's contract cages x-n6, x-n7, x-n12, x-checker: 3.5 to 5 s), against 0.1 to 0.4 s for one that builds: it counts this many builds. */
const FAILED_LAYOUT_TRIALS = 4;
/** `members`: the member count of the refused design when it was built (a refusal from layout has none, and the first spacing trial stands in for it). */
function cageTrials(spec: Spec, reg: Awaited<ReturnType<typeof registry>>, tool: string, scores: number, estimateOf: Estimate, members?: number, governs?: Governs): Search {
  const surface = spec.surface as any, frame = spec.frame as any, tries: { text: string; spec: Spec }[] = [], panels = spec.panels as { sheet: string } | undefined;
  // A cage that extrudes or creases is searched on what its operations do (below); a plain cage is searched as it was, so its refusals are unchanged.
  const operations = Array.isArray(surface.extrude) || Array.isArray(surface.crease);
  const spacings = (rib: number, purlin: number) => `rib_spacing_m ${compact(rib)} and purlin_spacing_m ${compact(purlin)}`;
  const again = (rib: number, purlin: number) => tool === 'frame_set' ? spacings(rib, purlin) : `frame_set with ${spacings(rib, purlin)}, then panels_set`;
  // Without a frame (panels_set or design_new alone) the cells lay out at the sheet's own bays, so there is no spacing to widen.
  if (frame && !(operations && (governs?.tolerance || governs?.sheet))) for (const k of [1.5, 2, 3, 4]) {
    const rib = Math.min(12, frame.rib_spacing_m * k), purlin = Math.min(6, frame.purlin_spacing_m * k);
    if (rib > frame.rib_spacing_m || purlin > frame.purlin_spacing_m) tries.push({ text: again(rib, purlin), spec: { ...spec, frame: { ...frame, rib_spacing_m: rib, purlin_spacing_m: purlin } } });
  }
  // A sheet that cuts more of a cell's area: where the sheet sets the count, the largest one lets whole edge classes stay coarse.
  if (panels && !(operations && governs?.tolerance)) {
    const sheets = reg.get('catalog').api!.sheets() as { name: string; width_m: number; length_m: number }[], area = (x: { width_m: number; length_m: number }) => x.width_m * x.length_m;
    const largest = sheets.reduce((a, b) => (area(b) > area(a) ? b : a));
    if (largest.name !== panels.sheet) tries.push({ text: `panels_set with sheet ${largest.name}${spec.panels && ((spec.panels as any).max_width_m || (spec.panels as any).max_length_m) ? ' and no max_width_m or max_length_m' : ''}`,
      spec: { ...spec, panels: { joint_m: (spec.panels as any).joint_m ?? 0.01, sheet: largest.name } } });
  }
  // Operations (extrude and crease, fs-cage-ops): their face ids name places in the lattice, so a change of divisions or size would move what they name; each is tried first and on its own. Dropping the crease, then keeping the first
  // half, quarter ... of the extrude entries (an entry names only faces that earlier entries made, so every prefix builds), each built and estimated like the others.
  const entries = Array.isArray(surface.extrude) ? surface.extrude as unknown[] : [];
  if (Array.isArray(surface.crease)) { const { crease: _crease, ...rest } = surface; tries.push({ text: 'start again without crease', spec: { ...spec, surface: rest } }); }
  for (const k of [...new Set([entries.length - 1, Math.ceil(entries.length / 2), Math.ceil(entries.length / 4), 1])].filter(k => k >= 1 && k < entries.length).sort((a, b) => b - a)) {
    tries.push({ text: `start again with only the first ${k === 1 ? 'extrude entry' : `${k} extrude entries`}`, spec: { ...spec, surface: { ...surface, extrude: entries.slice(0, k) } } });
  }
  // Then each entry shorter (a shorter branch leaves fewer cells the surface tolerance has to refine round its base): three quarters and a half of every by_m, to 0.1 m.
  for (const k of entries.length ? [0.75, 0.5] : []) {
    const lifted = entries.map(e => ({ ...(e as object), by_m: Math.round((e as { by_m: number }).by_m * k * 10) / 10 }));
    if (lifted.every(e => Number.isFinite(e.by_m) && e.by_m !== 0)) {
      tries.push({ text: `start again with extrude by_m ${lifted.map(e => e.by_m).join(', ')} (${k * 100} % of each)`, spec: { ...spec, surface: { ...surface, extrude: lifted } } });
    }
  }
  if (Array.isArray(surface.divisions) && surface.box_m) {
    const box = surface.box_m as number[], now = surface.divisions as number[], faces = (d: number[]) => 2 * (d[0]! * d[1]! + d[0]! * d[2]! + d[1]! * d[2]!), divide = (d: number[]) => `design_new divisions [${d.join(', ')}]`;
    const even: number[][] = [];
    for (let k = 1; k <= 12; k++) {
      const edge = Math.min(...box) / k, d = box.map(x => Math.round(x / edge));
      if (d.every((n, i) => n >= 1 && n <= 12 && Math.abs(n * edge - box[i]!) < 1e-9) && JSON.stringify(d) !== JSON.stringify(now) && !even.some(e => JSON.stringify(e) === JSON.stringify(d))) even.push(d);
    }
    const nearest = even.sort((a, b) => Math.abs(faces(a) - faces(now)) - Math.abs(faces(b) - faces(now))).slice(0, 2);
    for (const d of nearest) tries.push({ text: `start again with ${divide(d)}, whose corner edges are one length`, spec: { ...spec, surface: { ...surface, divisions: d } } });
    for (let axis = 0; axis < 3; axis++) if (now[axis]! > 1) { const d = now.map((n, i) => (i === axis ? n - 1 : n)); tries.push({ text: `start again with ${divide(d)}`, spec: { ...spec, surface: { ...surface, divisions: d } } }); }
  }
  // A torus has no corner of unequal edges to even out: fewer divisions, one axis at a time.
  if (Array.isArray(surface.divisions) && surface.torus_m) {
    const now = surface.divisions as number[];
    for (let axis = 0; axis < 2; axis++) if (now[axis]! > 3) {
      const d = now.map((n, i) => (i === axis ? n - 1 : n));
      tries.push({ text: `start again with design_new divisions [${d.join(', ')}]`, spec: { ...spec, surface: { ...surface, divisions: d } } });
    }
  }
  // A closed body gains the guide's opening: the cage with its bottom removed is the box the guide builds.
  if (surface.box_m && surface.remove === undefined) tries.push({ text: 'start again with remove ["bottom-*"] (an open bottom)', spec: { ...spec, surface: { ...surface, remove: ['bottom-*'] } } });
  // The same cage smaller: the longest size alone with its divisions in proportion (a shorter bay of an arcade), then every size, each also without openings beyond the bottom.
  if (surface.box_m && Array.isArray(surface.divisions)) {
    const box = surface.box_m as number[], now = surface.divisions as number[], round1 = (x: number) => Math.round(x * 10) / 10, longest = box.indexOf(Math.max(...box));
    const removes: (string[] | undefined)[] = [surface.remove, ...(Array.isArray(surface.remove) && surface.remove.some((r: string) => r !== 'bottom-*') ? [['bottom-*']] : [])];
    const shown = (size: number[], d: number[], remove: string[] | undefined) => {
      const divisions = d.join() === now.join() ? '' : ` and divisions [${d.join(', ')}]`, dropped = remove !== surface.remove ? ` and remove ${JSON.stringify(remove)} (the other openings dropped)` : '';
      return `start again with box_m [${size.join(', ')}]${divisions}${dropped}`;
    };
    for (const remove of removes) {
      for (const k of [0.75, 0.5]) {
        const size = box.map((x, i) => (i === longest ? round1(x * k) : x)), d = now.map((n, i) => (i === longest ? Math.max(1, Math.round(n * k)) : n));
        if (size[longest]! >= 0.5) tries.push({ text: shown(size, d, remove), spec: { ...spec, surface: { ...surface, box_m: size, divisions: d, ...(remove ? { remove } : {}) } } });
      }
      for (const k of [0.75, 0.5]) { const size = box.map(x => round1(x * k)); tries.push({ text: shown(size, now, remove), spec: { ...spec, surface: { ...surface, box_m: size, ...(remove ? { remove } : {}) } } }); }
    }
  }
  if (surface.torus_m) {
    const t = surface.torus_m as number[], round2 = (x: number) => Math.round(x * 100) / 100;
    for (const k of [0.75, 0.5]) { const size = t.map(x => round2(x * k)); if (size[1]! >= 0.25) tries.push({ text: `start again with torus_m [${size.join(', ')}]`, spec: { ...spec, surface: { ...surface, torus_m: size } } }); }
  }
  // The search builds each candidate (core time, 0.1 to 0.4 s) and stops after CAGE_TRIALS builds, as the patch remedies stop at their allowance (budget.ts REMEDY_LIMIT_S). A wider spacing
  // that leaves the members as they were (the surface tolerance and the sheet govern the cells) ends the spacing candidates, since the wider ones leave them so too.
  let built = 0, spacingsDone = false, spacingHolds = false, previous = members;
  for (const t of tries) {
    const spacing = t.spec.frame !== spec.frame && t.spec.surface === spec.surface;
    if (spacing && spacingsDone) continue;
    if (built >= CAGE_TRIALS) break;
    try {
      const made = buildDoc(t.spec, reg), seconds = estimateOf(made, reg, scores); built++;
      if (spacing) { if (made.frame.members.length === previous) { spacingsDone = true; spacingHolds = true; } previous = made.frame.members.length; }
      if (seconds <= CAGE_REMEDY_S) return { trial: { text: t.text, members: made.frame.members.length, panels: made.panels.items.length, seconds }, spacingHolds };
    } catch (error) { built += operations && error instanceof CageOverBudget ? FAILED_LAYOUT_TRIALS : 1; /* a candidate that does not build (a removed face that no longer exists, a panel count past the ceiling) is not a remedy */ }
  }
  return { spacingHolds };
}
/** The refusal of a cage call over the budget: the estimate and what it is for, then the change that was built and estimated again (or what remains to try). */
function cageRefusal(spec: Spec, reg: Awaited<ReturnType<typeof registry>>, env: Env, scores: number, estimateOf: Estimate, what: string, members?: number, governs?: Governs): never {
  const { trial, spacingHolds } = cageTrials(spec, reg, env.tool, scores, estimateOf, members, governs);
  const rerun = trial ? ` (re-run: ${trial.members} members${trial.panels ? `, ${trial.panels} panels` : ''}, ${tenths(trial.seconds)} s)` : '';
  // The refusal keeps its fix whole and cuts its fault first (validate.ts refuse), so the fault is short and the remedy carries its re-run.
  refuse(env.tool, env.tool === 'design_new' ? 'spec' : 'design', what + (spacingHolds ? '; spacings do not change it' : ''),
    trial ? trial.text + rerun : 'no change tried (a wider spacing, a larger sheet, fewer divisions, a smaller cage) brings it under: shrink the cage or give it fewer, larger faces');
}
/** Scorings a call makes that are not already held: design_score scores each profile, the other tools the design's own (a profile scored by an earlier call in this server costs nothing). */
function scorings(doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>, tool: string): number {
  return tool === 'design_score' ? reg.get('profiles').api!.list().filter((id: string) => !cards.has(`${doc.spec_hash}:${id}`)).length : 1;
}
export function cageBudget(spec: Spec, doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>, env: Env, estimateOf: Estimate = estimate): void {
  if (doc.surface.kind !== 'cage' || !doc.frame.members.length) return;
  const scores = scorings(doc, reg, env.tool), seconds = Math.max(env.briefWork?.seconds ?? 0, scores ? estimateOf(doc, reg, scores) : 0);
  if (!overBudget(seconds)) return;
  const terms = `${doc.frame.members.length} members, ${doc.panels.items.length} panels${scores > 1 ? ', two profiles' : ''}`;
  cageRefusal(spec, reg, env, scores, estimateOf, `estimated call time ${tenths(seconds)} s exceeds the ${CALL_LIMIT_S} s budget (${terms})`, doc.frame.members.length);
}
/** Builds the document, turning a layout past the ceiling (core CageOverBudget) into the refusal with a tested change. */
function build(spec: Spec, reg: Awaited<ReturnType<typeof registry>>, env: Env, estimateOf: Estimate = estimate): DesignDoc {
  try { return buildDoc(spec, reg); } catch (error) {
    if (!(error instanceof CageOverBudget)) throw error;
    const set = error.spacingPanels >= CAGE_PANEL_CEILING ? 'the spacings set' : error.by.tolerance >= error.by.sheet ? 'the surface tolerance sets' : 'the sheet sets';
    const spacingsFit = error.spacingPanels < CAGE_PANEL_CEILING;
    cageRefusal(spec, reg, env, env.tool === 'design_score' ? 2 : 1, estimateOf,
      `layout needs ${error.atLeast ? 'at least ' : ''}${error.panels} panels, over the ${CALL_LIMIT_S} s call budget (${set} the count; spacings alone give ${error.spacingPanels})`, undefined,
      { tolerance: spacingsFit && error.by.tolerance >= error.by.sheet, sheet: spacingsFit && error.by.sheet > error.by.tolerance });
  }
}
export async function commit(spec: Spec, env: Env) {
  const reg = await registry(), doc = build(spec, reg, env);
  env.briefWork?.built(doc);
  cageBudget(spec, doc, reg, env);
  // The net's controls are known only now (a grid brings its own net since fs-fix15): a grid whose scoring is estimated over the call budget is refused
  // after the fit (0.1 to 4 s) and before the scoring (up to 50 s). design_new has already refused a grid no net could score inside the budget (budget.ts).
  if (doc.surface.kind === 'formfind') {
    const [nu, nv] = (spec.surface as { grid: number[] }).grid, controls = netOf(doc.surface).controls;
    if (overBudget(formfindSeconds(nu!, nv!, controls))) throw new Error(`surface.grid: ${gridMessage(nu!, nv!, controls)}`);
  }
  const summary = await score(doc, env.tool !== 'brief_set');
  saveDesign(env.workspace, env.tool, (doc as DesignDoc & { spec: Spec }).spec);
  return { doc, score: summary, id: doc.id, hash: doc.spec_hash };
}
export function surfaceSummary(doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>) {
  const summary = reg.get('surface').api!.summary(doc.surface);
  if (doc.surface.kind === 'formfind') return { kind: 'formfind', curvature: summary.curvature, area_m2: round(summary.area_m2) };
  const [lo, hi] = summary.bounds_m;
  return { ...summary, min_radius_m: Number.isFinite(summary.min_radius_m) ? round(summary.min_radius_m) : null,
    span_m: round(hi[0] - lo[0]), rise_m: round(hi[2] - lo[2]),
    ...(doc.surface.kind === 'extrude' ? { length_m: doc.surface.length_m } : {}),
    ...(doc.crown_summary ? { crown_summary: doc.crown_summary } : {}) };
}
