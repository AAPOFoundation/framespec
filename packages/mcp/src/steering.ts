import { buildDoc, registry } from '../../core/src/design.ts';
import type { Brief, BriefMeasured, DesignDoc, Spec } from '../../core/src/model.ts';
import { candidateScore } from './scoring.ts';
import type { briefBudget } from './common.ts';
import { headroom } from '../../core/src/brief-defaults.ts';

const dims = (o: any) => [o.side, o.clear_width_m, o.clear_height_m, o.sill_m];
/** Public steering measures. Detailed form/proportion diagnostics remain in the exported record. */
export function measures(b: Brief, m: BriefMeasured) {
  return { area_m2: m.usable_m2, headroom_m: headroom(b), footprint_m2: m.footprint_m2, headroom_share: m.headroom_share,
    plan_m: [m.plan_m.ew, m.plan_m.ns], height_m: m.height_m, north_deg: m.north_deg, axis: m.axis, site_overrun_m: m.site_overrun_m,
    ...Object.fromEntries((b.openings ?? []).map(o => [o.id, dims(m.openings.find(x => x.id === o.id) ?? {})])) };
}
export function changes(before: DesignDoc | undefined, after: DesignDoc) {
  if (!before?.brief || !before.brief_measured) return {};
  const a = measures(before.brief, before.brief_measured), b = measures(after.brief!, after.brief_measured!);
  const sizingChanged = (before.brief.plan_m || before.brief.diameter_m || after.brief?.plan_m || after.brief?.diameter_m) &&
    JSON.stringify([before.brief.area_m2, before.brief.plan_m, before.brief.diameter_m]) !==
    JSON.stringify([after.brief?.area_m2, after.brief?.plan_m, after.brief?.diameter_m]);
  return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k =>
    k === 'plan_m' && sizingChanged || JSON.stringify((a as any)[k]) !== JSON.stringify((b as any)[k]))
    .map(k => [k === 'plan_m' && sizingChanged ? 'plan' : k, [(a as any)[k] ?? null, (b as any)[k] ?? null]]));
}
export function fields(api: any, b: Brief, m: BriefMeasured) {
  const report = api.report(b, m);
  for (const [field, row] of Object.entries(report) as [string, any][]) {
    if (row.unscored !== undefined) continue;
    if (field === 'headroom_m') row.measured = [headroom(b), m.headroom_share];
    if (field.startsWith('form.')) row.measured = m.form[field.slice(5)];
    if (field.startsWith('openings.')) row.measured = dims(m.openings.find(o => o.id === field.slice(9)) ?? {});
    if (field.startsWith('site.')) row.measured = [m.plan_m.ew, m.plan_m.ns, m.site_overrun_m];
    // The current plan is already stated in built.plan_m; keep the field verdict without repeating it.
    if ((field === 'plan_m' || field === 'diameter_m') && row.met) delete row.measured;
    if (!row.met) {
      row.asked = field.startsWith('openings.') ? b.openings?.find(o => o.id === field.slice(9)) :
        field.startsWith('form.') ? true : field.startsWith('site.') ? b.site : (b as any)[field];
      row.built = row.measured; delete row.measured;
    }
  }
  return report;
}
/** Return a call only when its limiting row improves on a built, rescored candidate. */
export async function suggestion(doc: DesignDoc & { spec: Spec }, architecture: any, budget?: ReturnType<typeof briefBudget>) {
  const reg = await registry(), api = reg.get('brief').api!, card = await candidateScore(doc), arch = architecture.accepted === 'no';
  const limiting = arch ? architecture.limited_by ?? architecture.rows.find((r: any) => r.score !== null && r.score < 1)?.id : card.limited_by;
  if (!limiting) return null;
  if (arch) {
    if (budget && !budget.reserve(doc)) return undefined;
    try {
      const plan = api.plan(doc.brief), made = buildDoc({ ...doc.spec, surface: plan.surface, north_deg: plan.north_deg }, reg);
      const next = api.score(made), before = architecture.rows.find((r: any) => r.id === limiting)?.score;
      if (next.total > architecture.total && next.rows.find((r: any) => r.id === limiting)?.score > before)
        return { tool: 'brief_set', arguments: { design: doc.id, brief: {} } };
    } catch { /* No truthful one-call improvement found. */ }
    return null;
  }
  if (!doc.spec.frame) return null;
  const current = card.rows.find((r: any) => r.id === limiting)?.score ?? 0, frame = doc.spec.frame;
  const candidates = [0.8, 0.6].map(scale => ({ ...frame, rib_spacing_m: Math.max(0.3, frame.rib_spacing_m * scale),
    purlin_spacing_m: Math.max(0.3, frame.purlin_spacing_m * scale) }));
  let best = current, result = null;
  for (const frame of candidates) try {
    if (budget && !budget.reserve(doc, Math.min(frame.rib_spacing_m / doc.spec.frame.rib_spacing_m,
      frame.purlin_spacing_m / doc.spec.frame.purlin_spacing_m))) return undefined;
    const made = buildDoc({ ...doc.spec, frame }, reg), score = await candidateScore(made), row = score.rows.find((r: any) => r.id === limiting);
    if (row?.score > best && score.total > card.total) {
      best = row.score; result = { tool: 'frame_set', arguments: { design: doc.id, ...frame } };
    }
  } catch { /* A candidate outside the build budget is not a suggestion. */ }
  return result;
}
