import { buildDoc, registry } from '../../core/src/design.ts';
import type { DesignDoc, Spec } from '../../core/src/model.ts';
import { runCheck } from '../../../judge/lib/api.mjs';
import { designChecks } from '../../../judge/lib/score.mjs';
import { CALL_LIMIT_S, formfindSeconds, netOf } from '../../core/src/budget.ts';
import { context } from './context.ts';

// What a reply says about a row that a change of the design clears: the levers that were built and read again (fs-fix20), the clash note of a cage frame, and the fix text of a row.
/**
 * The note a cage frame carries when two of its members overlap beyond their joint (review s15 finding 4: on a side-opening box two ribs of the cage edges E20-21 and E21-35 leave an irregular
 * vertex 41 degrees apart and lie 13 mm into each other). The members, the cage vertex they share and the deepest overlap are read from the judge's member-clearance row; the frame is left as laid out,
 * because a rib stopped short of its vertex would lie in no connection record and the judge reads a free member end only weakly (fs-fix20, second pass).
 */
export function clashNotes(doc: DesignDoc, card: any): string[] {
  if (doc.surface.kind !== 'cage') return [];
  const row = card.rows.find((r: any) => r.id === 'member-clearance');
  if (!row || row.score >= 1 || !Array.isArray(row.evidence?.first)) return [];
  const [a, b] = row.evidence.first as string[], ends = (id: string) => /^E(\d+)-(\d+)/.exec(id)?.slice(1) ?? [], shared = ends(a!).find(v => ends(b!).includes(v));
  const deepest = typeof row.evidence.minimum_gap_m === 'number' ? Math.round(-row.evidence.minimum_gap_m * 1000) : null, pairs = row.evidence.pairs;
  const depth = deepest && deepest > 0 ? `, ${deepest} mm at the deepest of ${pairs} pair${pairs > 1 ? 's' : ''}` : '';
  return [`Member clearance: ${a} and ${b}${shared ? ` at cage vertex ${shared}` : ''} overlap beyond their joint${depth}; ` +
    'both run whole to the vertex, no rib end is shortened, and member-clearance reads 0 for this frame.'];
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
/**
 * The support lever for a purlin that deflects too far on a free-form surface (fs-fix20 second pass, replay of a live pilot). `supports: perimeter` puts a support on every boundary node, which makes ribs and
 * purlins alike supported lines (judge/lib/frame.mjs: a line with a support is level 0), and a line is held only where it meets a line of a lower level, so no purlin rests on a rib and each runs as one
 * span from end to end (11.13 m on the 12 x 8 m pilot, 406 mm against 45 mm). The same frame with `supports: low` is built here and read by the judge's preliminary rows again; the text is returned when the deflection
 * row clears and no other preliminary row scores lower (the pilot read 0.664, then 0.974 and accepted), and otherwise the judge's advice stands. The surface's own supports are not changed: whether the free edges
 * are physically supported is for the engineer, and the text says so.
 */
export async function supportLever(doc: DesignDoc, card: any): Promise<string | null> {
  const row = card.rows.find((r: any) => r.id === 'prelim-purlin-deflection'), surface = doc.surface as any, spec = (doc as DesignDoc & { spec: Spec }).spec;
  if (!['patch', 'formfind'].includes(surface.kind) || !row || row.status !== 'ok' || !(row.score < 1) || (spec.frame as { supports?: string } | undefined)?.supports !== 'perimeter') return null;
  const key = `${doc.spec_hash}:${doc.profile}:supports`;
  if (levers.has(key)) return levers.get(key)!;
  const scoring = surface.kind === 'formfind' ? formfindSeconds(surface.grid[0], surface.grid[1], netOf(surface).controls) : 0;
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
  const angle = Array.isArray(pair) ? jointAngle_deg(doc, pair) : null;
  if (angle !== null && angle < 50) {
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
