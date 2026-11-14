import { fileURLToPath } from 'node:url';
import { buildDoc, registry } from '../../core/src/design.ts';
import type { DesignDoc, Spec } from '../../core/src/model.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { drivers, scoreDesign, scoreSummary } from '../../../judge/lib/score.mjs';
import { definitions } from './tools/index.ts';
import { openDesign, saveDesign } from './store.ts';
import { refuse, translate, validate } from './validate.ts';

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
export const verdict = (passes: boolean) => passes ? 'yes' : 'no';
export function state(doc: DesignDoc) {
  const frame = doc.frame.members.length > 0, panels = doc.panels.items.length > 0;
  const status = !frame && !panels ? 'surface only; not yet scored as a building: run frame_set, then panels_set' :
    !frame ? 'panels only; not yet scored as a building: run frame_set' :
    !panels ? 'frame only; not yet scored as a building: run panels_set' : 'frame and panels present';
  return { status, preliminary: true, ...(doc.measurements ? { measurements: doc.measurements } : {}),
    ...(doc.crown_summary ? { crown_summary: doc.crown_summary } : {}) };
}
export async function structureNote(doc: DesignDoc): Promise<string> {
  const card = await scored(doc);
  const checks = card.rows.filter((r: any) => r.id.startsWith('prelim-') && r.status !== 'n/a').map((r: any) => r.id);
  return (checks.length ? `Preliminary checks run: ${checks.join(', ')}.` : 'No preliminary structural checks apply to this stage.') +
    ' A licensed structural engineer must verify the design.';
}
export function teachingFix(doc: DesignDoc, row: any): string {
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
    worst: summary.worst.map((r: any) => ({ ...r, fix: teachingFix(doc, r) })), ...supportReport(doc, card) };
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
export async function commit(spec: Spec, env: Env) {
  const reg = await registry(), doc = buildDoc(spec, reg), summary = await score(doc);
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
