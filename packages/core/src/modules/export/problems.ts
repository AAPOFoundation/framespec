import type { DesignDoc } from '../../model.ts';
import { designChecks } from '../../../../../judge/lib/score.mjs';
import { runCheck } from '../../../../../judge/lib/api.mjs';

export type ProblemCard = { total: number; bar?: number; accepted?: boolean; rows: { id: string; status: string; evidence: Record<string, unknown> }[] };
export type Problems = Record<string, number>;
// Preserve the actual score decision through the existing preview call, without
// a new tool parameter or a duplicated acceptance threshold in the renderer.
const decisions = new WeakMap<Problems, { bar: number; accepted: boolean }>();
export const problemDecision = (problems: Problems) => decisions.get(problems);
const checks = [['panel-support', 'unsupported', 1], ['panel-min-size', 'slivers', 2],
  ['panel-surface-deviation', 'over', 4]] as const;

/** Attribute the existing checks' counts, without implementing their geometry or limits again.
 * Uniform batches terminate immediately. Mixed batches are bisected; a final census must agree
 * with the complete scorecard (including its crown-cap exception) before any colour is exported.
 */
export async function problemPanels(doc: DesignDoc, context: unknown, card: ProblemCard): Promise<Problems> {
  const out: Problems = {}, available = await designChecks();
  // A form-found surface scores as its fitted patch (judge/lib/score.mjs scoreDesign makes the same
  // conversion before every check except the formfind-* rows), so each panel subset is re-run on it.
  const fitted: DesignDoc = (doc.surface as { kind: string }).kind === 'formfind'
    ? { ...doc, surface: { kind: 'patch', control: (doc.surface as unknown as { control: unknown }).control } } as unknown as DesignDoc : doc;
  if (typeof card.bar === 'number' && typeof card.accepted === 'boolean') decisions.set(out, { bar: card.bar, accepted: card.accepted });
  for (const [id, field, bit] of checks) {
    const whole = card.rows.find(row => row.id === id), expected = whole?.evidence?.[field];
    if (!doc.panels.items.length || whole?.status === 'n/a') continue;
    if (typeof expected !== 'number') throw new Error(`export.preview: ${id} has no panel census; run design_score`);
    if (expected === 0) continue;
    const check = available.find((row: { id: string }) => row.id === id);
    const marked: string[] = [];
    async function visit(items: DesignDoc['panels']['items'], count?: number): Promise<void> {
      if (count === undefined) {
        const row = await runCheck(check, { ...fitted, panels: { ...doc.panels, items } }, context);
        if (row.status === 'n/a') count = 0;
        else if (row.status === 'ok' && typeof row.evidence[field] === 'number') count = row.evidence[field];
        else throw new Error(`export.preview: ${id} could not identify panels; run design_score`);
      }
      if (count === 0) return;
      if (count === items.length) { for (const panel of items) marked.push(panel.id); return; }
      if (items.length < 2) throw new Error(`export.preview: ${id} panel census disagrees with score`);
      const mid = Math.floor(items.length / 2);
      await visit(items.slice(0, mid));
      await visit(items.slice(mid));
    }
    await visit(doc.panels.items, expected);
    if (marked.length !== expected) throw new Error(`export.preview: ${id} panel census disagrees with score`);
    for (const id of marked) out[id] = (out[id] ?? 0) | bit;
  }
  return out;
}
