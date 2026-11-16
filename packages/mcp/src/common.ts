import { fileURLToPath } from 'node:url';
import { buildDoc, registry } from '../../core/src/design.ts';
import { canonical } from '../../core/src/model.ts';
import type { DesignDoc, Spec } from '../../core/src/model.ts';
import { aggregate, loadContext, runCheck } from '../../../judge/lib/api.mjs';
import { designChecks, drivers, scoreDesign, scoreSummary } from '../../../judge/lib/score.mjs';
import { createHash } from 'node:crypto';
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
/**
 * The member-on-skin row of a cage, held for the members and surface it was read from (fs-fix19). The row is 90 to 98 % of a cage call's time and depends on nothing else but the
 * support tolerance and the row's own parameters, so one frame_set, panels_set and design_score of a design, and the two profiles design_score scores, read it once. The key holds
 * every input the row reads (the surface, the members, the tolerance, the parameters and the aggregation), so a changed frame or surface reads it again; nothing is held across designs
 * or processes, and the outputs are copies, so every score and every exported byte is what the judge's own `scoreDesign` gives (test `fix19.test.ts` compares the two).
 */
const SHARED = ['member-on-skin'];
const rowKey = (id: string, doc: DesignDoc, ctx: any): string => {
  const { cage: _recorded, ...inputs } = doc.surface as any;   // the row builds its own skin from the inputs; the recorded cage is read by other rows
  return createHash('sha256').update(canonical([id, inputs, doc.frame.members, ctx.lim('cladding.support_tolerance_m'), ctx.thresholds.checks?.[id]?.params ?? null, ctx.thresholds.aggregation ?? null])).digest('hex');
};
const rows = new Map<string, unknown>();
export const warm = (doc: DesignDoc, profile = doc.profile!): boolean => doc.surface.kind === 'cage' && SHARED.every(id => rows.has(rowKey(id, doc, context(profile))));
/** The judge's `scoreDesign` for a cage (its loop, row by row, with the shared rows read from `rows`); every other surface goes straight to the judge. */
async function scoreDoc(doc: DesignDoc, ctx: any) {
  if (doc.surface.kind !== 'cage') return scoreDesign(doc, ctx);
  const out = [];
  for (const check of await designChecks()) {
    if (!SHARED.includes(check.id)) { out.push(await runCheck(check, doc, ctx)); continue; }
    const key = rowKey(check.id, doc, ctx);
    out.push(await runCheck({ ...check, run: async (d: unknown, c: unknown) => {
      if (rows.has(key)) return structuredClone(rows.get(key));
      const row = await check.run(d, c); rows.set(key, structuredClone(row));
      while (rows.size > 8) rows.delete(rows.keys().next().value!);
      return row;
    } }, doc, ctx));
  }
  return { profile: ctx.profile.id, ...aggregate(out, ctx.thresholds.suites.design, null, [], ctx.profile.not_critical ?? []), rows: out };
}
export function scored(doc: DesignDoc, profile = doc.profile!) {
  const key = `${doc.spec_hash}:${profile}`;
  if (!cards.has(key)) {
    const pending = scoreDoc(doc, context(profile));
    cards.set(key, pending);
    pending.catch(() => { if (cards.get(key) === pending) cards.delete(key); });
    while (cards.size > 32) cards.delete(cards.keys().next().value!);
  }
  return cards.get(key)!;
}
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
export function teachingFix(doc: DesignDoc, row: any): string {
  // Two tubes that leave a joint at an angle below about 60 degrees stay closer than their widths beyond the joint
  // neighbourhood whatever their sizes, so the remedy is the form, not the sections. Measured on the 6 m corner-supported pilot:
  // 4 degrees at each supported corner, 8 clashing pairs, clear with two supported edges.
  const pair = row.id === 'member-clearance' && ['patch', 'formfind'].includes(doc.surface.kind) ? row.evidence?.first : null;
  const angle = Array.isArray(pair) ? jointAngle_deg(doc, pair) : null;
  if (angle !== null && angle < 50) {
    return `${pair.join(' and ')} leave their joint ${Math.round(angle)} degrees apart, so the tubes overlap beyond it for any section sizes; ` +
      `edit the form so members meet at 60 degrees or more (${edgeHint(doc)})`;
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
  return { ...summary, accepted: verdict(card.accepted), scope,
    ...(!doc.frame.members.length || !doc.panels.items.length ? { stage_score: state(doc).status } : {}),
    worst: summary.worst.map((r: any) => ({ ...r, fix: teachingFix(doc, { ...r, evidence: card.rows.find((x: any) => x.id === r.id)?.evidence }) })), ...supportReport(doc, card) };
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
 * The cage call budget (fs-fix19, review s15 finding 1). A cage call is refused before it is scored when its estimate (budget.ts `cageSeconds`) is over the call limit, with a change that was
 * built and estimated again here and fits: another spacing, divisions whose cage edges are one length at every corner (the member row settles at once there), or fewer divisions.
 * The first of those that fits, in that order of how little it changes the design, is named. A spacing is tried only where it changes the members (the sheet and the surface tolerance
 * govern a cell once they bind, so a wider spacing does not always help).
 */
type Trial = { text: string; members: number; panels: number; seconds: number };
const estimate = (doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>, warmed: boolean) => cageSeconds(reg.get('cage').api!.work(doc.surface, doc.frame.members) as CageWork, doc.panels.items.length, warmed);
const compact = (x: number) => Number(x.toPrecision(4));
function cageTrials(spec: Spec, doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>, tool: string): Trial | undefined {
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
      const made = buildDoc(t.spec, reg), seconds = estimate(made, reg, false); built++;
      if (spacing && made.frame.members.length === members) spacingsDone = true;
      if (seconds <= CAGE_REMEDY_S) return { text: t.text, members: made.frame.members.length, panels: made.panels.items.length, seconds };
    } catch { built++; /* a candidate that does not build (a removed face that no longer exists, a panel count over the cap) is not a remedy */ }
  }
  return undefined;
}
export function cageBudget(spec: Spec, doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>, env: Env): void {
  if (doc.surface.kind !== 'cage' || !doc.frame.members.length) return;
  const seconds = estimate(doc, reg, warm(doc));
  if (!overBudget(seconds)) return;
  const trial = cageTrials(spec, doc, reg, env.tool);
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
