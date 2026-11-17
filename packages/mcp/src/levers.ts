import { buildDoc, registry } from '../../core/src/design.ts';
import type { DesignDoc, Point3, Spec } from '../../core/src/model.ts';
import { jointPairs, NODE_MIN_ANGLE_DEG, pathOf, sectionRadius_m } from '../../core/src/modules/framing/node.ts';
import { runCheck } from '../../../judge/lib/api.mjs';
import { designChecks } from '../../../judge/lib/score.mjs';
import { CALL_LIMIT_S, formfindSeconds, netOf } from '../../core/src/budget.ts';
import { context } from './context.ts';

// What a reply says about a row that a change of the design clears: the levers that were built and read again (fs-fix20), the clash note of a cage frame, and the fix text of a row.
/** A change of a cage's own inputs that was built and read again for the smallest angle of its frame (nodes only; no panels are laid). */
type Candidate = { what: string; min: number | null; clears: boolean };
const remedies = new Map<string, Candidate[]>();
// A frame-only build of a cage costs 0.2 to 1.5 s (6 x 4 x 3 m, 1.5 m ribs: .agent-work/measure/remedies.mjs), so the search builds at most REMEDY_BUILDS and stops at REMEDY_NAMED answers.
const REMEDY_BUILDS = 4, REMEDY_NAMED = 2;
type Found = { named: Candidate[]; tried: Candidate[]; stopped: boolean };
const quoted = (list: unknown) => JSON.stringify(list);
/**
 * What a pair under 30 degrees is told (review s16, second pass of fs-node). A change is named only when it was built from the design's own inputs and the frame of that build reads a smallest pair angle of
 * 30 degrees or more (no `node` record under that, the same records the cage frame writes). The candidates are one more division along the last axis of `divisions` (the height of a box: the opening then stops
 * short of the roof edge, 41.3 degrees against 25.9 on the 6 x 4 x 3 m box with `y0-1-0` removed), each removed face besides the bottom left in place when two or more are removed (one face removed in place
 * of two: 41.3 against 25.8), then one more division along each other axis. They are built frame only, in that order, until REMEDY_NAMED clear or REMEDY_BUILDS are built; the answer is kept for the design.
 * `null` when the surface is not a cage or has no spec.
 */
export async function acuteRemedies(doc: DesignDoc): Promise<Found | null> {
  const spec = (doc as DesignDoc & { spec?: Spec }).spec, surface = doc.surface as any;
  if (surface.kind !== 'cage' || !spec || !Array.isArray(surface.divisions)) return null;
  const key = `${doc.spec_hash}:${doc.profile}:acute`;
  if (!remedies.has(key)) {
    const reg = await registry(), { panels: _panels, ...frameOnly } = spec as Spec & { panels?: unknown }, tried: Candidate[] = [];
    const divisions = surface.divisions as number[], removed = (surface.remove ?? []) as string[], faces = removed.filter(r => r !== 'bottom-*');
    const axis = (i: number) => { const to = divisions.map((d, k) => k === i ? d + 1 : d); return { what: `divisions ${quoted(divisions)} to ${quoted(to)}`, surface: { divisions: to } }; };
    const face = (f: string) => { const left = removed.filter(r => r !== f); return { what: `remove ${quoted(left)} in place of ${quoted(removed)}`, surface: { remove: left } }; };
    const options = [axis(divisions.length - 1), ...(faces.length >= 2 ? faces.map(face) : []), ...divisions.slice(0, -1).map((_, i) => axis(divisions.length - 2 - i))];
    let built = 0;
    for (const option of options) {
      if (tried.filter(t => t.clears).length >= REMEDY_NAMED || built >= REMEDY_BUILDS) break;
      built++;
      try {
        const made = buildDoc({ ...frameOnly, surface: { ...surface, ...option.surface } } as Spec, reg), angles = made.connections.filter(c => c.node).map(c => c.node!.angle_deg);
        const min = angles.length ? Math.min(...angles) : null;
        tried.push({ what: option.what, min, clears: min === null || min >= NODE_MIN_ANGLE_DEG });
      } catch { /* a change the surface refuses is not a candidate */ }
    }
    const stopped = tried.filter(t => t.clears).length < REMEDY_NAMED && built < options.length;
    remedies.set(key, Object.assign(tried, { stopped }));
    while (remedies.size > 16) remedies.delete(remedies.keys().next().value!);
  }
  const tried = remedies.get(key)! as Candidate[] & { stopped: boolean };
  return { named: tried.filter(t => t.clears), tried, stopped: tried.stopped };
}
/**
 * The note a frame carries for the clash its joint records cannot clear (review s15 finding 4; wave 2 plan, section 2; fs-node2: every frame kind records its joints, a patch, a form-found net, an
 * extrusion and a revolve as a cage does). The frame records every joint at which two members leave one another under 60 degrees
 * as a `node` (framing/node.ts), and the judge exempts the zone of a joint that carries one down to 30 degrees, so what is left is a pair under 30 degrees (the cage vertex has too many edges) and a pair
 * that runs alongside with no shared joint. The first pair of the member-clearance row is read from the members' own paths: the cage vertex it leaves (on a cage; elsewhere the point of the joint) and
 * its angle. A change is named only when it was built and read again
 * (acuteRemedies, which builds changes of a cage's inputs only, so any other surface names none); the alongside pair and a pair beyond its zone name none, since none was built. The frame is left as laid
 * out, because a rib stopped short of its vertex would lie in no connection record and the
 * judge reads a free member end only weakly (fs-fix20, second pass). A pair at 30 degrees or more at a recorded node is named only when the judge reads node records (its evidence then carries `nodes`).
 */
export async function clashNotes(doc: DesignDoc, card: any): Promise<string[]> {
  const row = card.rows.find((r: any) => r.id === 'member-clearance');
  if (!row || row.score >= 1 || !Array.isArray(row.evidence?.first)) return [];
  const [a, b] = row.evidence.first as string[], ends = (id: string) => /^E(\d+)-(\d+)/.exec(id)?.slice(1) ?? [], catalog = (await registry()).get('catalog').api!;
  const read = new Map<string, { path: Point3[]; radius_m: number }>();
  for (const id of [a!, b!]) {
    const m = doc.frame.members.find(x => x.id === id), dims = m && catalog.section(m.section);
    if (m && dims) read.set(id, { path: pathOf(m), radius_m: sectionRadius_m(dims) });
  }
  const joints = doc.connections.filter(c => c.members.includes(a!) && c.members.includes(b!)).flatMap(c => jointPairs(c, read).map(p => ({ c, p }))).sort((x, y) => x.p.angle_deg - y.p.angle_deg);
  const deepest = typeof row.evidence.minimum_gap_m === 'number' ? Math.round(-row.evidence.minimum_gap_m * 1000) : null, pairs = row.evidence.pairs;
  const depth = deepest && deepest > 0 ? `, ${deepest} mm at the deepest of ${pairs} pair${pairs > 1 ? 's' : ''}` : '', start = `Member clearance: ${a} and ${b}`;
  const kept = 'no member is shortened, and member-clearance reads 0 for this frame';
  if (!joints.length) {
    return [`${start} run alongside one another with no shared joint, so no joint zone covers them and they overlap${depth}; ${kept}. ` +
      'No change to the design was built and read again for this pair, so none is named.'];
  }
  const { c, p } = joints[0]!, shared = doc.surface.kind === 'cage' ? ends(a!).find(v => ends(b!).includes(v)) : undefined, at = c.at.map(x => Number(x.toFixed(3))).join(', ');
  const where = shared ? `cage vertex ${shared}` : `the joint at (${at}) m`, angle = Number(p.angle_deg.toFixed(1));
  if (p.angle_deg < NODE_MIN_ANGLE_DEG) {
    const found = await acuteRemedies(doc), head = `${start} leave ${where} ${angle} degrees apart, under the ${NODE_MIN_ANGLE_DEG} degrees to which a recorded node's zone reaches, so they overlap beyond the joint${depth}; ${kept}. `;
    if (!found || !found.tried.length) return [head + 'No change to the design was built and read again for this pair, so none is named.'];
    const said = (t: Candidate) => `${t.what} (smallest angle of the frame ${t.min === null ? `${NODE_ANGLE_DEG} degrees or more` : `${t.min} degrees`})`, min = NODE_MIN_ANGLE_DEG;
    if (found.named.length) {
      return [head + `Built from the design's own inputs and read again, each of these gives a frame whose smallest joint angle is ${min} degrees or more: ` +
        `${found.named.map(said).join('; ')}; apply one in design_new (replace true), then frame_set again.`];
    }
    return [head + `Each change built from the design's own inputs and read again leaves a joint under ${min} degrees (${found.tried.map(said).join('; ')}` +
      `${found.stopped ? '; the remaining changes were not tried' : ''}), so none is named.`];
  }
  if (!('nodes' in row.evidence)) return [];
  return [`${start} meet at ${where} ${angle} degrees apart and still overlap beyond that joint's zone of ${Math.round((c.node?.zone_m ?? p.zone_m) * 1000)} mm${depth}; ${kept}. ` +
    'No change to the design was built and read again for this pair, so none is named.'];
}
/** Angle in degrees between two members where they leave a shared joint, from their sampled paths; null when it cannot be read. */
function jointAngle_deg(doc: DesignDoc, ids: string[]): { angle: number; recorded: boolean } | null {
  const [a, b] = ids.map(id => doc.frame.members.find(m => m.id === id) as any);
  const joint = doc.connections.find(c => ids.every(id => c.members.includes(id)));
  if (!a?.path || !b?.path || !joint) return null;
  const leaving = (m: any) => {
    const near = (p: number[]) => Math.hypot(p[0]! - joint.at[0], p[1]! - joint.at[1], p[2]! - joint.at[2]);
    const first = near(m.path[0]) <= near(m.path.at(-1)), points: number[][] = first ? m.path : [...m.path].reverse();
    return points[1]!.map((x, i) => x - points[0]![i]!);
  };
  const [u, v] = [leaving(a), leaving(b)], cos = u.reduce((n, x, i) => n + x * v[i]!, 0) / (Math.hypot(...u) * Math.hypot(...v));
  return Number.isFinite(cos) ? { angle: Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI, recorded: joint.node !== undefined } : null;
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
/**
 * The support lever for a purlin that deflects too far on a form-found net (fs-fix20 second pass, replay of a live pilot). `supports: perimeter` puts a support on every boundary node, which makes ribs and
 * purlins alike supported lines (judge/lib/frame.mjs: a line with a support is level 0), and a line is held only where it meets a line of a lower level, so no purlin rests on a rib and each runs as one
 * span from end to end (11.13 m on the 12 x 8 m pilot, 406 mm against 45 mm). The same frame with `supports: low` is built here and read by the judge's preliminary rows again; the text is returned when the deflection
 * row clears and no other preliminary row scores lower (the pilot read 0.664, then 0.974 and accepted), and otherwise the judge's advice stands. The surface's own supports are not changed: whether the free edges
 * are physically supported is for the engineer, and the text says so.
 */
export async function supportLever(doc: DesignDoc, card: any): Promise<string | null> {
  const row = card.rows.find((r: any) => r.id === 'prelim-purlin-deflection'), surface = doc.surface as any, spec = (doc as DesignDoc & { spec: Spec }).spec;
  if (surface.kind !== 'formfind' || !row || row.status !== 'ok' || !(row.score < 1) || (spec.frame as { supports?: string } | undefined)?.supports !== 'perimeter') return null;
  const key = `${doc.spec_hash}:${doc.profile}:supports`;
  if (levers.has(key)) return levers.get(key)!;
  const scoring = formfindSeconds(surface.grid[0], surface.grid[1], netOf(surface).controls);
  if (scoring + LEVER_BUILD_S + LEVER_BUILD_PER_S * scoring > CALL_LIMIT_S - 2) return null;
  let text: string | null = null;
  try {
    const made = buildDoc({ ...spec, frame: { ...spec.frame, supports: 'low' } } as Spec, await registry()), ctx = context(doc.profile!), read: Record<string, number> = {};
    for (const check of (await designChecks()).filter((c: any) => c.id.startsWith('prelim-'))) { const result = await runCheck(check, made, ctx); if (result.status === 'ok') read[check.id] = result.score; }
    const lower = card.rows.filter((r: any) => r.id.startsWith('prelim-') && r.status === 'ok' && r.id in read && read[r.id]! < r.score - 1e-9);
    if (read['prelim-purlin-deflection'] === 1 && !lower.length) {
      text = `: supports perimeter holds every rib and purlin at its ends, so no purlin rests on a rib; frame_set supports low (re-run: prelim-purlin-deflection clears); keep perimeter only where the free edges are physically supported`;
    }
  } catch { text = null; }
  levers.set(key, text);
  while (levers.size > 16) levers.delete(levers.keys().next().value!);
  return text;
}
/** `levers`: what bendLever and supportLever found, by the id of the row they answer. */
export type Levers = { 'panel-bend-radius'?: string | null; 'prelim-purlin-deflection'?: string | null };
export function teachingFix(doc: DesignDoc, row: any, levers: Levers = {}): string {
  // Two tubes that leave a joint at an angle below about 60 degrees stay closer than their widths beyond the joint
  // neighbourhood whatever their sizes, so the remedy is the form, not the sections. Measured on the 6 m corner-supported pilot:
  // 4 degrees at each supported corner, 8 clashing pairs, clear with two supported edges.
  const pair = row.id === 'member-clearance' && ['patch', 'formfind'].includes(doc.surface.kind) ? row.evidence?.first : null;
  const read = Array.isArray(pair) ? jointAngle_deg(doc, pair) : null, angle = read?.angle ?? null;
  // A joint that carries a node record is exempted down to NODE_MIN_ANGLE_DEG degrees, so what fails there is something else and the judge's fix stands.
  if (angle !== null && angle < 50 && !(read!.recorded && angle >= NODE_MIN_ANGLE_DEG)) {
    return `${pair.join(' and ')} leave their joint ${Math.round(angle)} degrees apart, so the tubes overlap beyond it for any section sizes; ` +
      `edit the form so members meet at 60 degrees or more (${edgeHint(doc)})`;
  }
  // a form-found net has no crown ring: the lever of its surface (bendLever), or the judge's advice without it
  if (row.id === 'panel-bend-radius' && row.score < 1 && doc.surface.kind === 'formfind') {
    return levers['panel-bend-radius'] ?? row.fix.replace(/: flatten the curve, or end the panels at a crown ring of at least that radius$/, '; panel width does not change a curve of the surface: flatten the form (lower rise_m)');
  }
  if (row.id === 'panel-support' && row.score < 1 && doc.surface.kind === 'revolve') {
    return `${row.fix}; seams along rafters need closer rib_spacing_m`;
  }
  if (row.id === 'prelim-purlin-deflection' && row.score < 1 && ['patch', 'formfind'].includes(doc.surface.kind)) {
    // a re-run lever names the supports (supportLever); otherwise the judge's advice with the reminder that perimeter supports must be real
    return levers['prelim-purlin-deflection'] ? row.fix.replace(/: shorten the span between the members that carry it or use a deeper section$/, '') + levers['prelim-purlin-deflection']
      : `${row.fix}; review actual supports with frame_set supports (perimeter only where physically supported)`;
  }
  return row.fix;
}

/** The levers re-run for the rows of a card that need them (bendLever, supportLever). */
export async function leversOf(doc: DesignDoc, card: any, shown?: string[]): Promise<Levers> {
  const want = (id: string) => !shown || shown.includes(id);
  return { ...(want('panel-bend-radius') ? { 'panel-bend-radius': await bendLever(doc, card) } : {}), ...(want('prelim-purlin-deflection') ? { 'prelim-purlin-deflection': await supportLever(doc, card) } : {}) };
}
