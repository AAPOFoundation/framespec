import { fileURLToPath } from 'node:url';
import { buildDoc, registry } from '../../core/src/design.ts';
import type { DesignDoc, Spec } from '../../core/src/model.ts';
import { loadContext, runCheck } from '../../../judge/lib/api.mjs';
import { designChecks, drivers, scoreDesign, scoreSummary } from '../../../judge/lib/score.mjs';
import { definitions } from './tools/index.ts';
import { openDesign, saveDesign } from './store.ts';
import { refuse, translate, validate } from './validate.ts';
import { CAGE_REMEDY_S, CAGE_TRIALS, CALL_LIMIT_S, cageSeconds, formfindSeconds, gridMessage, netOf, overBudget, tenths } from '../../core/src/budget.ts';
import type { CageWork } from '../../core/src/budget.ts';

export type Env = { workspace: string; tool: string };
export const root = fileURLToPath(new URL('../../../', import.meta.url));
export const context = (profile: string) => loadContext({ root, profile });
export const scope = 'fabrication only; not a strength check';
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
/** A cage design's results carry the short measurements: the full block comes with design_new and the summary of design_describe (core/src/modules/cage). */
export const brief = (doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>) => doc.surface.kind === 'cage' ? { measurements: reg.get('cage').api!.short(doc.measurements) } : {};
export async function structureNote(doc: DesignDoc): Promise<string> {
  const card = await scored(doc);
  const checks = card.rows.filter((r: any) => r.id.startsWith('prelim-') && r.status !== 'n/a').map((r: any) => r.id);
  return (checks.length ? `Preliminary checks run: ${checks.join(', ')}.` : 'No preliminary structural checks apply to this stage.') +
    ' A licensed structural engineer must verify the design.';
}
/** Angle in degrees between two members where they leave a shared joint, from their sampled paths; null when it cannot be read. */
function jointAngle_deg(doc: DesignDoc, ids: string[]): number | null {
  const [a, b] = ids.map(id => doc.frame.members.find(m => m.id === id) as any);
  const joint = doc.connections.find(c => ids.every(id => c.members.includes(id)));
  if (!a?.path || !b?.path || !joint) return null;
  const leaving = (m: any) => {
    const near = (p: number[]) => Math.hypot(p[0]! - joint.at[0], p[1]! - joint.at[1], p[2]! - joint.at[2]);
    const first = near(m.path[0]) <= near(m.path.at(-1)), points: number[][] = first ? m.path : [...m.path].reverse();
    return points[1]!.map((x, i) => x - points[0]![i]!);
  };
  const [u, v] = [leaving(a), leaving(b)], cos = u.reduce((n, x, i) => n + x * v[i]!, 0) / (Math.hypot(...u) * Math.hypot(...v));
  return Number.isFinite(cos) ? Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI : null;
}
// A form-found net with supported edges still draws its free edges inward to meet the supports obliquely; supporting those
// edges too cleared the 33 degree clash of the 12 x 8 m two-edge pilot (fs-fix15). Corner-only supports pinch them into a cusp.
function edgeHint(doc: DesignDoc): string {
  const s = doc.surface as { kind: string; supports?: { edges?: string[] } };
  const held = s.kind === 'formfind' ? s.supports?.edges ?? [] : [];
  const free = ['u0', 'u1', 'v0', 'v1'].filter(e => !held.includes(e));
  return held.length && free.length ? `free edges ${free.join(' and ')} curve inward to meet the supports at a narrow angle: support them too`
    : 'corner-only supports pinch the free edges into a cusp: support edges instead';
}
/**
 * The surface lever for a panel that bends too tightly along a free edge of a form-found net (fs-fix20, review s15 finding 5). Such a radius belongs to the surface: the free edge of the net
 * curves to it, so no panels_set width can widen it and the judge's own advice (a crown ring) means nothing there. The lever is a value of the surface's `edge_q_ratio` (the force density
 * of the free edges: a larger one draws them straight), or the support of that edge, that was built here and read by the judge's panel-bend-radius row again, in that order of how little
 * it changes the form; the text claims that row and nothing else (the review's pilot, 0.8 to 3, then also scored 0.974 on the whole design). The search is held to LEVER_TRIES builds of the ratio
 * and one of the support, and its answer is kept for the design (a design_score after a panels_set reads it again).
 */
// A variant costs a build, 0.8 to 1.8 s of CPU on nets of 9 x 7 to 36 x 26 cells (116 to 124 panels, both profiles; .agent-work/fix20/lever-cost.mjs): about LEVER_BUILD_S plus LEVER_BUILD_PER_S for each second the
// net's own scoring is estimated at (budget.ts formfindSeconds, 0.6 to 5.9 s for those). The ratio is tried up to LEVER_TRIES times and the support once.
const LEVER_TRIES = 3, LEVER_RATIOS = [1, 2, 3, 4, 6], LEVER_BUILD_S = 1, LEVER_BUILD_PER_S = 0.3;
const levers = new Map<string, string | null>();
export async function bendLever(doc: DesignDoc, card: any): Promise<string | null> {
  const row = card.rows.find((r: any) => r.id === 'panel-bend-radius'), surface = doc.surface as any;
  if (surface.kind !== 'formfind' || !row || row.status !== 'ok' || !(row.score < 1) || !doc.panels.items.length) return null;
  const key = `${doc.spec_hash}:${doc.profile}`;
  if (levers.has(key)) return levers.get(key)!;
  // A net whose scoring leaves no room under the call limit for the builds of its variants is left to the judge's advice.
  const scoring = formfindSeconds(surface.grid[0], surface.grid[1], netOf(surface).controls);
  if (scoring + (LEVER_TRIES + 1) * (LEVER_BUILD_S + LEVER_BUILD_PER_S * scoring) > CALL_LIMIT_S - 2) return null;
  const worst = doc.panels.items.find(p => p.id === row.evidence?.worst), uv = (worst as { uv?: number[] } | undefined)?.uv, held: string[] = surface.supports?.edges ?? [];
  const touched = uv ? [['u0', uv[0]! < 1e-6], ['u1', uv[2]! > 1 - 1e-6], ['v0', uv[1]! < 1e-6], ['v1', uv[3]! > 1 - 1e-6]].filter(([, on]) => on).map(([edge]) => edge as string) : [];
  const free = touched.filter(edge => !held.includes(edge));
  let text: string | null = null;
  if (free.length) {
    const reg = await registry(), check = (await designChecks()).find((c: any) => c.id === 'panel-bend-radius'), ctx = context(doc.profile!), spec = (doc as DesignDoc & { spec: Spec }).spec;
    const tried: string[] = [], ran = async (change: object, what: string): Promise<{ panels: number } | null> => {
      try {
        const made = buildDoc({ ...spec, surface: { ...(spec.surface as object), ...change } } as Spec, reg);
        const result = await runCheck(check, made, ctx);
        tried.push(what);
        return result.status === 'ok' && result.score === 1 ? { panels: made.panels.items.length } : null;
      } catch { return null; }
    };
    const now = surface.edge_q_ratio ?? 1, where = `${worst!.id} curves to ${Number(row.evidence.radius_m.toFixed(2))} m along the free edge ${free.join(' and ')}, a curve of the surface itself`;
    const again = 'then frame_set and panels_set';
    for (const ratio of LEVER_RATIOS.filter(r => r > now).slice(0, LEVER_TRIES)) {
      const hit = await ran({ edge_q_ratio: ratio }, `edge_q_ratio ${ratio}`);
      if (hit) { text = `${where}: raise edge_q_ratio from ${now} to ${ratio} in design_new (replace true), ${again} (re-run: panel-bend-radius clears, ${hit.panels} panels)`; break; }
    }
    if (!text) {
      const hit = await ran({ supports: { ...surface.supports, edges: [...held, ...free] } }, `support ${free.join(' and ')}`);
      if (hit) text = `${where}: support ${free.join(' and ')} (supports.edges) in design_new (replace true), ${again} (re-run: panel-bend-radius clears, ${hit.panels} panels)`;
    }
    if (!text) text = `${where}; edge_q_ratio and supporting ${free.join(' and ')} were re-run${tried.length ? ` (${tried.join(', ')})` : ''} and none clears it: lower rise_m`;
  }
  levers.set(key, text);
  while (levers.size > 16) levers.delete(levers.keys().next().value!);
  return text;
}
export function teachingFix(doc: DesignDoc, row: any, lever?: string | null): string {
  // Two tubes that leave a joint at an angle below about 60 degrees stay closer than their widths beyond the joint
  // neighbourhood whatever their sizes, so the remedy is the form, not the sections. Measured on the 6 m corner-supported pilot:
  // 4 degrees at each supported corner, 8 clashing pairs, clear with two supported edges.
  const pair = row.id === 'member-clearance' && ['patch', 'formfind'].includes(doc.surface.kind) ? row.evidence?.first : null;
  const angle = Array.isArray(pair) ? jointAngle_deg(doc, pair) : null;
  if (angle !== null && angle < 50) {
    return `${pair.join(' and ')} leave their joint ${Math.round(angle)} degrees apart, so the tubes overlap beyond it for any section sizes; ` +
      `edit the form so members meet at 60 degrees or more (${edgeHint(doc)})`;
  }
  // a form-found net has no crown ring: the lever of its surface (bendLever), or the judge's advice without it
  if (row.id === 'panel-bend-radius' && row.score < 1 && doc.surface.kind === 'formfind') {
    return lever ?? row.fix.replace(/: flatten the curve, or end the panels at a crown ring of at least that radius$/, '; panel width does not change a curve of the surface: flatten the form (lower rise_m)');
  }
  if (row.id === 'panel-support' && row.score < 1 && doc.surface.kind === 'revolve') {
    return `${row.fix}; seams along rafters need closer rib_spacing_m`;
  }
  return row.id === 'prelim-purlin-deflection' && row.score < 1 && ['patch', 'formfind'].includes(doc.surface.kind) ?
    `${row.fix}; review actual supports with frame_set supports (perimeter only where physically supported)` : row.fix;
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
export const score = async (doc: DesignDoc) => {
  const card = await scored(doc), summary = scoreSummary(card);
  // The row that limits a form-found design's total is shown with its fix even where three rows score lower (review s15 finding 5: the pilot's limiting row was the bend radius of a free edge).
  const limiting = doc.surface.kind === 'formfind' && card.limited_by === 'panel-bend-radius' && !summary.worst.some((r: any) => r.id === card.limited_by) ? card.rows.find((r: any) => r.id === card.limited_by) : undefined;
  const worst = limiting ? [...summary.worst.slice(0, 2), { id: limiting.id, score: limiting.score, fix: limiting.fix ?? limiting.evidence?.error }] : summary.worst;
  const lever = worst.some((r: any) => r.id === 'panel-bend-radius') ? await bendLever(doc, card) : null;
  return { ...summary, accepted: verdict(card.accepted), scope,
    ...(!doc.frame.members.length || !doc.panels.items.length ? { stage_score: state(doc).status } : {}),
    worst: worst.map((r: any) => ({ ...r, fix: teachingFix(doc, { ...r, evidence: card.rows.find((x: any) => x.id === r.id)?.evidence }, lever) })), ...supportReport(doc, card) };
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
/**
 * The cage call budget (fs-fix19, review s15 finding 1; the estimate refitted in fs-fix20, after which no cage under the panel cap reaches it). A cage call is refused before it is scored when its
 * estimate (budget.ts `cageSeconds`) is over the call limit, with a change that was built and estimated again here and fits: another spacing, divisions whose cage edges are one length at every
 * corner, or fewer divisions.
 * The first of those that fits, in that order of how little it changes the design, is named. A spacing is tried only where it changes the members (the sheet and the surface tolerance
 * govern a cell once they bind, so a wider spacing does not always help).
 */
type Trial = { text: string; members: number; panels: number; seconds: number };
/** The estimate of a cage call (budget.ts `cageSeconds`) for the document and the number of scorings the tool makes; a caller may pass its own (the tests do, to run the refusal on a design the real estimate lets through). */
export type Estimate = (doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>, scores: number) => number;
const estimate: Estimate = (doc, reg, scores) => cageSeconds(reg.get('cage').api!.work(doc.surface, doc.frame.members) as CageWork, doc.panels.items.length, scores);
const compact = (x: number) => Number(x.toPrecision(4));
function cageTrials(spec: Spec, doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>, tool: string, scores: number, estimateOf: Estimate): Trial | undefined {
  const surface = spec.surface as any, frame = spec.frame as any, tries: { text: string; spec: Spec }[] = [];
  const spacings = (rib: number, purlin: number) => `rib_spacing_m ${compact(rib)} and purlin_spacing_m ${compact(purlin)}`;
  const again = (rib: number, purlin: number) => tool === 'frame_set' ? spacings(rib, purlin) : `frame_set with ${spacings(rib, purlin)}, then panels_set`;
  for (const k of [1.5, 2, 3, 4]) {
    const rib = Math.min(12, frame.rib_spacing_m * k), purlin = Math.min(6, frame.purlin_spacing_m * k);
    if (rib > frame.rib_spacing_m || purlin > frame.purlin_spacing_m) tries.push({ text: again(rib, purlin), spec: { ...spec, frame: { ...frame, rib_spacing_m: rib, purlin_spacing_m: purlin } } });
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
  // The search builds each candidate (core time, 0.1 to 0.4 s) and stops after CAGE_TRIALS builds, as the patch remedies stop at their allowance (budget.ts REMEDY_LIMIT_S). A wider spacing
  // that leaves the members as they were (the surface tolerance and the sheet govern the cells) ends the spacing candidates, since the wider ones leave them so too.
  const members = doc.frame.members.length;
  let built = 0, spacingsDone = false;
  for (const t of tries) {
    const spacing = t.spec.frame !== spec.frame && t.spec.surface === spec.surface;
    if (spacing && spacingsDone) continue;
    if (built >= CAGE_TRIALS) break;
    try {
      const made = buildDoc(t.spec, reg), seconds = estimateOf(made, reg, scores); built++;
      if (spacing && made.frame.members.length === members) spacingsDone = true;
      if (seconds <= CAGE_REMEDY_S) return { text: t.text, members: made.frame.members.length, panels: made.panels.items.length, seconds };
    } catch { built++; /* a candidate that does not build (a removed face that no longer exists, a panel count over the cap) is not a remedy */ }
  }
  return undefined;
}
export function cageBudget(spec: Spec, doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>, env: Env, estimateOf: Estimate = estimate): void {
  if (doc.surface.kind !== 'cage' || !doc.frame.members.length) return;
  // design_score scores the design under every profile; the other tools under its own.
  const scores = env.tool === 'design_score' ? reg.get('profiles').api!.list().length : 1, seconds = estimateOf(doc, reg, scores);
  if (!overBudget(seconds)) return;
  const trial = cageTrials(spec, doc, reg, env.tool, scores, estimateOf);
  const terms = `${doc.frame.members.length} members, ${doc.panels.items.length} panels scored on a cage with uneven corner edges`;
  const rerun = trial ? ` (re-run: ${trial.members} members${trial.panels ? `, ${trial.panels} panels` : ''}, ${tenths(trial.seconds)} s)` : '';
  refuse(env.tool, env.tool === 'design_new' ? 'spec' : 'design', `estimated call time ${tenths(seconds)} s exceeds the ${CALL_LIMIT_S} s budget (${terms})`,
    trial ? trial.text + rerun : 'no wider spacing or fewer divisions brings it under: shrink the cage, or give every corner edges of one length');
}
export async function commit(spec: Spec, env: Env) {
  const reg = await registry(), doc = buildDoc(spec, reg);
  cageBudget(spec, doc, reg, env);
  // The net's controls are known only now (a grid brings its own net since fs-fix15): a grid whose scoring is estimated over the call budget is refused
  // after the fit (0.1 to 4 s) and before the scoring (up to 50 s). design_new has already refused a grid no net could score inside the budget (budget.ts).
  if (doc.surface.kind === 'formfind') {
    const [nu, nv] = (spec.surface as { grid: number[] }).grid, controls = netOf(doc.surface).controls;
    if (overBudget(formfindSeconds(nu!, nv!, controls))) throw new Error(`surface.grid: ${gridMessage(nu!, nv!, controls)}`);
  }
  const summary = await score(doc);
  saveDesign(env.workspace, env.tool, (doc as DesignDoc & { spec: Spec }).spec);
  return { doc, score: summary, id: doc.id, hash: doc.spec_hash };
}
export function surfaceSummary(doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>) {
  const summary = reg.get('surface').api!.summary(doc.surface);
  const [lo, hi] = summary.bounds_m;
  return { ...summary, min_radius_m: Number.isFinite(summary.min_radius_m) ? round(summary.min_radius_m) : null,
    span_m: round(hi[0] - lo[0]), rise_m: round(hi[2] - lo[2]),
    ...(doc.surface.kind === 'extrude' ? { length_m: doc.surface.length_m } : {}),
    ...(doc.crown_summary ? { crown_summary: doc.crown_summary } : {}),
    ...(doc.measurements ? { ...doc.measurements, kind: 'formfind' } : {}) };
}
