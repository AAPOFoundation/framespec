import { buildDoc, registry } from '../../core/src/design.ts';
import type { Connection, DesignDoc, Point3, Spec } from '../../core/src/model.ts';
import { ANGLE_EPS_DEG, jointPairs, NODE_ANGLE_DEG, NODE_MIN_ANGLE_DEG, pathOf, sectionRadius_m } from '../../core/src/modules/framing/node.ts';
import type { Pair } from '../../core/src/modules/framing/node.ts';
import { runCheck } from '../../../judge/lib/api.mjs';
import { designChecks } from '../../../judge/lib/score.mjs';
import { CAGE_REMEDY_S, cageSeconds } from '../../core/src/budget.ts';
import type { CageWork } from '../../core/src/budget.ts';
import { context } from './context.ts';
// What a reply says about a row that a change of the design clears: the levers that were built and read again (fs-fix20), the clash note of a cage frame, and the fix text of a row.
/**
 * A change of a cage's own inputs that was built (frame only; no panels are laid) and read again by the judge's rows (fs-fix23, review s17 findings 2 and 3). `clears` holds when member-clearance reads 1 on the
 * rebuilt frame and no other critical row that read above 0 on the design as it stands falls to 0; `remains` says what is left when it does not. `min` is the smallest pair angle under 60 degrees of the rebuilt frame,
 * at a joint that carries no record as at one that does (null: none; `smallestAngle`).
 */
type Candidate = { what: string; plain: string; min: number | null; clears: boolean; remains: string | null };
const remedies = new Map<string, Candidate[]>();
// A frame-only build of a cage costs 0.2 to 1.5 s (6 x 4 x 3 m, 1.5 m ribs: .agent-work/measure/remedies.mjs) and reading its rows 0.1 to 4 s, so the search builds at most REMEDY_BUILDS, stops at REMEDY_NAMED answers,
// and is held to the call's own time by the estimate of budget.ts (a clock is not read here): the call's estimate and the estimate of each candidate read again must stay inside CAGE_REMEDY_S.
const REMEDY_BUILDS = 4, REMEDY_NAMED = 2;
// What a scoring really takes against the estimate of budget.ts (cageSeconds), measured on boxes of 157 to 630 members (.agent-work/m/ratio.mjs, ratio-shs.mjs, load 6 to 10): reading the rows of a frame of CHS members took
// 0.43 to 0.64 of its estimate, and of a frame with any other section (SHS, RHS) 1.4 to 2.2 of it, because member-clearance then takes its plain search (3 to 6 s). The call's own scoring and each candidate read again are
// charged at the upper figure of their kind, and together they must stay inside CAGE_REMEDY_S.
export const REMEDY_REAL_OVER_ESTIMATE = { chs: 0.65, other: 2.25 };
type Found = { named: Candidate[]; tried: Candidate[]; stopped: boolean };
const quoted = (list: unknown) => JSON.stringify(list);
/** The estimate of one scoring of a cage document (budget.ts cageSeconds, the call's own model); null when the work cannot be classed. */
export function seconds(doc: DesignDoc, reg: Awaited<ReturnType<typeof registry>>, panels = doc.panels.items.length): number | null {
  try { return cageSeconds(reg.get('cage').api!.work(doc.surface, doc.frame.members) as CageWork, panels, 1); } catch { return null; }
}
/** The ids of the rows the suite holds critical under a profile (thresholds.suites.design.critical less the profile's not_critical). */
export const criticalOf = (ctx: ReturnType<typeof context>): Set<string> =>
  new Set<string>(((ctx.thresholds.suites.design.critical ?? []) as string[]).filter(id => !((ctx.profile as { not_critical?: string[] }).not_critical ?? []).includes(id)));
/**
 * The score of a critical row of the design as it stands, frame only: from the card when the design has no panels and the card carries the row, otherwise from the same design rebuilt
 * without its panels (a panel row reads 0 on a frame alone, on the candidate and on this alike).
 */
function baselines(doc: DesignDoc, card: any, reg: Awaited<ReturnType<typeof registry>>, ctx: ReturnType<typeof context>) {
  const spec = (doc as DesignDoc & { spec: Spec }).spec, held = new Map<string, number | null>();
  let frameOnly: DesignDoc | undefined;
  return async (id: string): Promise<number | null> => {
    if (held.has(id)) return held.get(id)!;
    const row = !doc.panels.items.length ? card?.rows?.find((r: any) => r.id === id) : undefined;
    let score: number | null = null;
    if (row) score = row.status === 'ok' ? row.score : null;
    else {
      try {
        const { panels: _panels, ...rest } = spec as Spec & { panels?: unknown };
        frameOnly ??= doc.panels.items.length ? buildDoc(rest as Spec, reg) : doc;
        const check = (await designChecks()).find((c: any) => c.id === id), result = check ? await runCheck(check, frameOnly, ctx) : null;
        score = result && result.status === 'ok' ? result.score : null;
      } catch { score = null; }
    }
    held.set(id, score); return score;
  };
}
/**
 * What a change that was built is said to leave: member-clearance read on the rebuilt frame first (the judge's row, run as the product's scoring runs it), then, only when it reads 1, every other critical row that
 * applies to a frame, each against the design as it stands (a row that read above 0 there and reads 0 here "falls" because of the change).
 */
export async function readCandidate(made: DesignDoc, min: number | null, ctx: ReturnType<typeof context>, critical: Set<string>, was: (id: string) => Promise<number | null>): Promise<{ clears: boolean; remains: string | null }> {
  const checks = await designChecks(), clearance = checks.find((c: any) => c.id === 'member-clearance'), row = clearance ? await runCheck(clearance, made, ctx) : null;
  if (!row || row.status !== 'ok') return { clears: false, remains: 'its member-clearance could not be read' };
  if (row.score < 1) {
    const first = Array.isArray(row.evidence?.first) ? row.evidence.first as string[] : [], joint = first.length === 2 ? (await jointsOf(made, first[0]!, first[1]!))[0] : undefined;
    const angle = min !== null && min < NODE_MIN_ANGLE_DEG - ANGLE_EPS_DEG;
    return { clears: false, remains: angle ? `a joint at ${min} degrees remains, under ${NODE_MIN_ANGLE_DEG}` :
      `clears the angle (${min === null ? `no joint under ${NODE_ANGLE_DEG} degrees` : `smallest ${min} degrees`}); ${first.length === 2 && !joint ? 'an alongside pair remains' : 'a pair overlaps beyond a joint\'s zone'}` };
  }
  const fell: string[] = [];
  for (const check of checks) {
    if (check.id === 'member-clearance' || !critical.has(check.id)) continue;
    const result = await runCheck(check, made, ctx);
    if (result.status === 'n/a' || !(result.score <= 1e-9)) continue;
    const before = await was(check.id);
    if (before === null || before > 1e-9) fell.push(check.id);
  }
  return fell.length ? { clears: false, remains: `member-clearance reads 1 and ${fell.join(', ')} falls to 0` } : { clears: true, remains: null };
}
/**
 * What a member-clearance clash is told (review s16 for a pair under 30 degrees; review s17 findings 2 and 3 for every kind of first pair). A change is named only when it was built from the design's own inputs, its
 * frame was read again by the judge's rows, member-clearance reads 1 and no other critical row falls to 0 because of it; otherwise what remains is said and no change is named. The candidates are one more division along
 * the last axis of `divisions` (the height of a box: the opening then stops short of the roof edge, 41.3 degrees against 25.9 on the 6 x 4 x 3 m box with `y0-1-0` removed), each removed face besides the bottom left in
 * place when two or more are removed (one face removed in place of two: 41.3 against 25.8), then one more division along each other axis. They are built frame only, in that order, until REMEDY_NAMED clear, REMEDY_BUILDS are
 * built or the estimate leaves no room in the call; the answer is kept for the design. `null` when the surface is not a cage or has no spec. `card` is the design's own scorecard (the baseline of the rows).
 */
export async function remedyChanges(doc: DesignDoc, card?: any): Promise<Found | null> {
  const spec = (doc as DesignDoc & { spec?: Spec }).spec, surface = doc.surface as any;
  if (surface.kind !== 'cage' || !spec || !Array.isArray(surface.divisions)) return null;
  const key = `${doc.spec_hash}:${doc.profile}:clear`;
  if (!remedies.has(key)) {
    const reg = await registry(), { panels: _panels, ...frameOnly } = spec as Spec & { panels?: unknown }, tried: Candidate[] = [], ctx = context(doc.profile!), critical = criticalOf(ctx), was = baselines(doc, card, reg, ctx);
    const catalog = reg.get('catalog').api!, factor = doc.frame.members.every(m => catalog.section(m.section)?.od_mm !== undefined) ? REMEDY_REAL_OVER_ESTIMATE.chs : REMEDY_REAL_OVER_ESTIMATE.other;
    const divisions = surface.divisions as number[], removed = (surface.remove ?? []) as string[], faces = removed.filter(r => r !== 'bottom-*'), box = Array.isArray(surface.box_m);
    const along = (i: number) => (box ? ['x', 'y', 'z (the height)'][i] : ['around the ring', 'around the tube'][i]) ?? `axis ${i}`;
    const axis = (i: number) => {
      const to = divisions.map((d, k) => k === i ? d + 1 : d);
      return { what: `divisions ${quoted(divisions)} to ${quoted(to)}`, plain: `one more division ${box ? 'along ' : ''}${along(i)}`, surface: { divisions: to } };
    };
    const face = (f: string) => { const left = removed.filter(r => r !== f); return { what: `remove ${quoted(left)} in place of ${quoted(removed)}`, plain: `keeping ${f}`, surface: { remove: left } }; };
    const options = [axis(divisions.length - 1), ...(faces.length >= 2 ? faces.map(face) : []), ...divisions.slice(0, -1).map((_, i) => axis(divisions.length - 2 - i))];
    // The estimate of the call's own scoring (what frame_set has already spent on this design) and that of each candidate read again, each at its real-over-estimate ratio, must fit inside CAGE_REMEDY_S together.
    let built = 0, spent = seconds(doc, reg) ?? 0, stopped = false;
    for (const option of options) {
      if (tried.filter(t => t.clears).length >= REMEDY_NAMED || built >= REMEDY_BUILDS) break;
      try {
        const made = buildDoc({ ...frameOnly, surface: { ...surface, ...option.surface } } as Spec, reg), cost = seconds(made, reg, 0) ?? 0;
        if (factor * (spent + cost) > CAGE_REMEDY_S) { stopped = true; break; }
        built++; spent += cost;
        const min = smallestAngle(made, catalog), result = await readCandidate(made, min, ctx, critical, was);
        tried.push({ what: option.what, plain: option.plain, min, clears: result.clears, remains: result.remains });
      } catch { /* a change the surface refuses is not a candidate */ }
    }
    stopped ||= tried.filter(t => t.clears).length < REMEDY_NAMED && built < options.length;
    remedies.set(key, Object.assign(tried, { stopped }));
    while (remedies.size > 16) remedies.delete(remedies.keys().next().value!);
  }
  const tried = remedies.get(key)! as Candidate[] & { stopped: boolean };
  return { named: tried.filter(t => t.clears), tried, stopped: tried.stopped };
}
/** The earlier name of remedyChanges (it ran for a pair under 30 degrees only), kept for the scripts that import it. */
export const acuteRemedies = remedyChanges;
/**
 * The smallest pair angle of a frame under NODE_ANGLE_DEG, to 0.1 degree, read as its `node` records read it (the pairs at every connection) but also at a connection whose zone
 * cannot hold, which carries no record (framing/node.ts nodeRecord); null when no pair is under it.
 */
function smallestAngle(doc: DesignDoc, catalog: { section(name: string): any }): number | null {
  const read = new Map<string, { path: Point3[]; radius_m: number }>();
  for (const m of doc.frame.members) { const dims = catalog.section(m.section); if (dims) read.set(m.id, { path: pathOf(m), radius_m: sectionRadius_m(dims) }); }
  let least: number | null = null;
  for (const c of doc.connections) for (const p of jointPairs(c, read)) if (p.angle_deg !== null && p.angle_deg < NODE_ANGLE_DEG && (least === null || p.angle_deg < least)) least = p.angle_deg;
  return least === null ? null : Math.round(least * 10) / 10;
}
/** The joints that two members share, as the clash note reads them (the pairs the judge reads at a connection naming both), the smallest angle first; none for a pair with no shared joint. */
async function jointsOf(doc: DesignDoc, a: string, b: string): Promise<{ c: Connection; p: Pair & { angle_deg: number } }[]> {
  const catalog = (await registry()).get('catalog').api!, read = new Map<string, { path: Point3[]; radius_m: number }>();
  for (const id of [a, b]) {
    const m = doc.frame.members.find(x => x.id === id), dims = m && catalog.section(m.section);
    if (m && dims) read.set(id, { path: pathOf(m), radius_m: sectionRadius_m(dims) });
  }
  return doc.connections.filter(c => c.members.includes(a) && c.members.includes(b)).flatMap(c => jointPairs(c, read).map(p => ({ c, p: p as Pair & { angle_deg: number } })))
    .filter(({ p }) => p.angle_deg !== null).sort((x, y) => x.p.angle_deg - y.p.angle_deg);
}
/** How a named change is said: its inputs and the smallest pair angle of the frame it gives (a frame with no joint under 60 degrees reads "60 degrees or more"). */
export const said = (t: Pick<Candidate, 'what' | 'min'>) => `${t.what} (smallest angle of the frame ${t.min === null ? `${NODE_ANGLE_DEG} degrees or more` : `${t.min} degrees`})`;
/**
 * The note a frame carries for the clash its joint records cannot clear (review s15 finding 4; wave 2 plan, section 2; fs-node2: every frame kind records its joints, a patch, a form-found net, an
 * extrusion and a revolve as a cage does). The frame records every joint at which two members leave one another under 60 degrees
 * as a `node` (framing/node.ts), and the judge exempts the zone of a joint that carries one down to 30 degrees, so what is left is a pair under 30 degrees (the cage vertex has too many edges), a pair
 * that runs alongside with no shared joint and a pair that overlaps beyond the zone. The first pair of the member-clearance row is read from the members' own paths: the cage vertex it leaves (on a cage; elsewhere the point of
 * the joint) and its angle. A change is named only when it was built and read again (remedyChanges, which builds changes of a cage's inputs only, so any other surface names none): on a cage with a pair under 30 degrees
 * and, since fs-fix23, on a cage with removed faces whatever kind the first pair is. The frame is left as laid
 * out, because a rib stopped short of its vertex would lie in no connection record and the
 * judge reads a free member end only weakly (fs-fix20, second pass). A pair at 30 degrees or more at a recorded node is named only when the judge reads node records (its evidence then carries `nodes`).
 */
export async function clashNotes(doc: DesignDoc, card: any): Promise<string[]> {
  const row = card.rows.find((r: any) => r.id === 'member-clearance');
  if (!row || row.score >= 1 || !Array.isArray(row.evidence?.first)) return [];
  const [a, b] = row.evidence.first as string[], ends = (id: string) => /^E(\d+)-(\d+)/.exec(id)?.slice(1) ?? [];
  const joints = await jointsOf(doc, a!, b!);
  const deepest = typeof row.evidence.minimum_gap_m === 'number' ? Math.round(-row.evidence.minimum_gap_m * 1000) : null, pairs = row.evidence.pairs;
  const depth = deepest && deepest > 0 ? `, ${deepest} mm at the deepest of ${pairs} pair${pairs > 1 ? 's' : ''}` : '', start = `Member clearance: ${a} and ${b}`;
  const kept = 'no member is shortened, and member-clearance reads 0 for this frame';
  const surface = doc.surface as { kind: string; remove?: unknown };
  // What follows the head of a note: the changes that cleared the row, what each change left, or that none was built.
  const none = 'No change to the design was built and read again for this pair, so none is named.';
  const remedy = async (): Promise<string> => {
    const found = await remedyChanges(doc, card);
    if (!found || !found.tried.length) return found?.stopped ? 'No change to the design was built and read again for this pair (reading one again would not fit the time of the call), so none is named.' : none;
    if (found.named.length) {
      return `Built from the design's own inputs and read again (frame only, no panels laid), each of these gives a frame on which member-clearance reads 1 and no other critical row falls to 0: ` +
        `${found.named.map(said).join('; ')}; apply one in design_new (replace true), then frame_set again.`;
    }
    return `Each change built from the design's own inputs and read again leaves member-clearance at 0 (${found.tried.map(t => `${t.plain}: ${t.remains}`).join('; ')}` +
      `${found.stopped ? '; the remaining changes were not tried' : ''}), so none is named.`;
  };
  const faces = Array.isArray(surface.remove) && surface.remove.length > 0;
  if (!joints.length) {
    const head = `${start} run alongside one another with no shared joint, so no joint zone covers them and they overlap${depth}; ${kept}. `;
    return [head + (surface.kind === 'cage' && faces ? await remedy() : none)];
  }
  const { c, p } = joints[0]!, shared = doc.surface.kind === 'cage' ? ends(a!).find(v => ends(b!).includes(v)) : undefined, at = c.at.map(x => Number(x.toFixed(3))).join(', ');
  const where = shared ? `cage vertex ${shared}` : `the joint at (${at}) m`, angle = Number(p.angle_deg.toFixed(1));
  if (p.angle_deg < NODE_MIN_ANGLE_DEG - ANGLE_EPS_DEG) {
    const head = `${start} leave ${where} ${angle} degrees apart, under the ${NODE_MIN_ANGLE_DEG} degrees to which a recorded node's zone reaches, so they overlap beyond the joint${depth}; ${kept}. `;
    return [head + await remedy()];
  }
  if (!('nodes' in row.evidence)) return [];
  const zone = Math.round((c.node?.zone_m ?? p.zone_m) * 1000), head = `${start} meet at ${where} ${angle} degrees apart and still overlap beyond that joint's zone of ${zone} mm${depth}; ${kept}. `;
  return [head + (surface.kind === 'cage' && faces ? await remedy() : none)];
}
