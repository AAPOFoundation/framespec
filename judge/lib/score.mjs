// score.mjs: score one design document with the design suite. The product's design_score handler, check-run.mjs, ab.mjs
// and the stub table all call these functions, so an agent, the A/B harness and the stage review read the same numbers.
import { join } from 'node:path';
import { JUDGE, aggregate, loadChecks, loadContext, profileIds, runCheck } from './api.mjs';
import { curvatureClass, memberGeom, panelGeom } from './geom.mjs';
import { wholeFrameRows, withWholeFrameCache } from './wholeframe.mjs';
export { wholeFrameWork, withWholeFrameCache, CONNECTED_CROSSINGS } from './wholeframe.mjs';
let cache;
export const designChecks = async () => (cache ??= await loadChecks(join(JUDGE, 'checks', 'design')));
export async function scoreDesign(doc, ctx, { best = null, quarantined = [], reading = 'retained' } = {}) {
  return withWholeFrameCache(async () => {
  const rows = [];
  // A form-found surface retains its inputs for the new checks; established geometry
  // checks see the fitted patch, as required by the shared form-finding contract.
  const fitted = doc.surface?.kind === 'formfind' ? { ...doc, surface: { kind: 'patch', control: doc.surface.control } } : doc;
  for (const check of await designChecks()) rows.push(await runCheck(check, check.id.startsWith('formfind-') ? doc : fitted, ctx));
  const card = { profile: ctx.profile.id, ...aggregate(rows, ctx.thresholds.suites.design, best, quarantined, ctx.profile.not_critical ?? []), rows };
  return reading === 'beam' ? card : retainedScore(fitted, ctx, card, { best, quarantined });
  });
}
/** Apply the retained reading to a beam card without repeating the design checks. */
export function retainedScore(doc, ctx, card, { best = null, quarantined = [] } = {}) {
  return withWholeFrameCache(() => {
    const rows = wholeFrameRows(doc, ctx, card.rows);
    return { ...card, ...aggregate(rows, ctx.thresholds.suites.design, best, quarantined, ctx.profile.not_critical ?? []), rows };
  });
}
// fs-judge38: the architecture suite (checks/architecture/, the brief rows of brief-contract.md section 6) on its own total and bar
// (thresholds.json suites.architecture), never blended into scoreDesign's. A document without a brief has no architecture total:
// the result is { applies: false } and every brief row reads n/a. The rows read the document as it is (a form-found surface
// keeps its kind; lib/brief.mjs reads its fitted control net).
let archCache;
export const architectureChecks = async () => (archCache ??= await loadChecks(join(JUDGE, 'checks', 'architecture')));
export async function scoreArchitecture(doc, ctx, { quarantined = [] } = {}) {
  const rows = []; for (const check of await architectureChecks()) rows.push(await runCheck(check, doc, ctx));
  if (doc?.brief === undefined) return { applies: false, rows };
  return { applies: true, ...aggregate(rows, ctx.thresholds.suites.architecture, null, quarantined), rows };
}
// What drives cost, whatever the profile: distinct members, distinct panels, skin area by curvature class, parts needing approval.
export function drivers(doc, ctx) {
  const safe = f => { try { return f(); } catch { return null; } }, members = doc.frame?.members ?? [], panels = doc.panels?.items ?? [], area = { flat: 0, single: 0, double: 0 };
  const mt = new Set(members.map(m => safe(() => { const g = memberGeom(m); return `${m.section}:${m.shape}:${Math.round(g.length * 1000)}:${Number.isFinite(g.radius) ? Math.round(g.radius * 1000) : 0}`; })));
  const pt = new Set(panels.map(p => safe(() => { const g = panelGeom(p); area[curvatureClass(p)] += g.area; return `${p.kind}:${Math.round(g.box[0] * 1000)}x${Math.round(g.box[1] * 1000)}`; })));
  return { members: members.length, unique_members: mt.size, panels: panels.length, unique_panels: pt.size, skin_m2: Object.fromEntries(Object.entries(area).map(([k, v]) => [k, +v.toFixed(2)])),
    needs_engineer_approval: members.filter(m => m.shape === 'spline' || !ctx.catalog.has(m.section)).length };
}
// The same design against every fabrication profile in the data folder: what is buildable under which, and why not.
export async function scoreProfiles(doc, { data, root, thresholds } = {}) {
  return withWholeFrameCache(async () => {
  const first = loadContext({ data, root, thresholds }), out = {};
  for (const id of profileIds(first.dataDir)) { const r = await scoreDesign(doc, loadContext({ data: first.dataDir, thresholds, profile: id })); out[id] = { total: r.total, accepted: r.accepted, limited_by: r.limited_by }; }
  return { profiles: out, drivers: drivers(doc, first) };
  });
}
// The compact block every edit result carries: the total, the bar and the three lowest weighted checks with their fixes.
export function scoreSummary(result) {
  const worst = result.rows.filter(r => r.weight > 0 && r.status !== 'n/a' && r.score < 1).sort((a, b) => a.score - b.score || b.weight - a.weight).slice(0, 3);
  return { profile: result.profile, total: result.total, bar: result.bar, accepted: result.accepted, limited_by: result.limited_by, worst: worst.map(r => ({ id: r.id, score: r.score, fix: r.fix ?? r.evidence?.error })), preliminary: true };
}
