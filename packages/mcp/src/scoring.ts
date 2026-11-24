import type { DesignDoc } from '../../core/src/model.ts';
import { wholeFrameSeconds } from '../../core/src/budget.ts';
import { scoreDesign, retainedScore, wholeFrameWork, CONNECTED_CROSSINGS, designChecks } from '../../../judge/lib/score.mjs';
import { aggregate, runCheck } from '../../../judge/lib/api.mjs';
import { context } from './context.ts';

// A candidate card is always the original beam reading. Retaining it adds only
// the gated solve; repeated profiles and teaching screens reuse the design checks.
const cards = new Map<string, Promise<any>>();
function cached(key: string, build: () => Promise<any>) {
  if (!cards.has(key)) {
    const pending = build(); cards.set(key, pending);
    pending.catch(() => { if (cards.get(key) === pending) cards.delete(key); });
    while (cards.size > 64) cards.delete(cards.keys().next().value!);
  }
  return cards.get(key)!;
}
export const candidateScore = (doc: DesignDoc, profile = doc.profile!) =>
  cached(`${doc.spec_hash}:${profile}:beam`, () => scoreDesign(doc, context(profile), { reading: 'beam' }));
/** Cage section/support remedies keep the skin and every supporting line. Only their frame rows need another reading. */
export function samePanelInputs(a: DesignDoc, b: DesignDoc) {
  const inputs = (d: DesignDoc) => [d.profile, d.surface, d.panels,
    d.frame.members.map(({ section: _section, mass_kg: _mass, ...geometry }) => geometry)];
  return a.surface.kind === 'cage' && b.surface.kind === 'cage' && JSON.stringify(inputs(a)) === JSON.stringify(inputs(b));
}
export const remedyScore = (doc: DesignDoc, source: DesignDoc, beam: any) => {
  if (!samePanelInputs(doc, source)) return candidateScore(doc);
  return cached(`${doc.spec_hash}:${doc.profile}:beam`, async () => {
    const ctx = context(doc.profile!), rows = [];
    for (const check of await designChecks()) {
      const held = check.id.startsWith('panel-') && beam.rows.find((row: any) => row.id === check.id);
      rows.push(held ? structuredClone(held) : await runCheck(check, doc, ctx));
    }
    return { profile: ctx.profile.id, ...aggregate(rows, ctx.thresholds.suites.design, null, [], ctx.profile.not_critical ?? []), rows };
  });
};
export const scored = (doc: DesignDoc, profile = doc.profile!) =>
  cached(`${doc.spec_hash}:${profile}:retained`, async () => retainedScore(doc, context(profile), await candidateScore(doc, profile)));
export const solveSeconds = (doc: DesignDoc) => wholeFrameSeconds(wholeFrameWork(doc, context(doc.profile!)));
export const unscoredProfiles = (doc: DesignDoc, profiles: string[]) =>
  profiles.filter(id => !cards.has(`${doc.spec_hash}:${id}:retained`)).length;
/** Evidence travels in the exported document, outside compact tool replies. */
export function exportReadings(doc: DesignDoc, card: any) {
  const rows = card.rows.filter((row: any) => row.id.startsWith('prelim-purlin-') && row.status === 'ok');
  if (!rows.some((row: any) => row.evidence.reading === 'whole-frame')) return doc;
  return { ...doc,
    reading: { ...Object.fromEntries(rows.map((row: any) => [row.id, row.evidence.reading])),
      ...(rows.some((row: any) => row.evidence.reading === 'whole-frame') ? { assumption: CONNECTED_CROSSINGS } : {}) },
    whole_frame_maximum_ratio: Object.fromEntries(rows.map((row: any) => [row.id, row.evidence.whole_frame_maximum_ratio])),
  };
}
