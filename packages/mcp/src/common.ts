import { fileURLToPath } from 'node:url';
import { buildDoc, registry } from '../../core/src/design.ts';
import type { DesignDoc, Spec } from '../../core/src/model.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign, scoreSummary } from '../../../judge/lib/score.mjs';
import { definitions } from './tools/index.ts';
import { openDesign, saveDesign } from './store.ts';
import { refuse, translate, validate } from './validate.ts';

export type Env = { workspace: string; tool: string };
export const root = fileURLToPath(new URL('../../../', import.meta.url));
export const context = (profile: string) => loadContext({ root, profile });
export const score = async (doc: DesignDoc) => scoreSummary(await scoreDesign(doc, context(doc.profile!)));
export const round = (value: number) => Number(value.toFixed(6));
export function handler(tool: string, run: (args: any, env: Env) => Promise<object>) {
  return async (input: any, env: Env): Promise<object> => {
    try {
      validate(tool, input, definitions.find(d => d.name === tool)!.inputSchema);
      const result = await run(structuredClone(input), { workspace: env.workspace, tool });
      if (Buffer.byteLength(JSON.stringify(result)) > 8192) {
        refuse(tool, 'arguments', 'result exceeds 8192 bytes', 'use design_describe with limit 1, or catalog_find with a family filter');
      }
      return result;
    } catch (error) { return translate(tool, error); }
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
    ...(doc.surface.kind === 'extrude' ? { length_m: doc.surface.length_m } : {}) };
}
