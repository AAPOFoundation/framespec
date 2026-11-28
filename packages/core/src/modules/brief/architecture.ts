import type { Brief, BriefMeasured, DesignDoc } from '../../model.ts';
import { planError } from '../../brief-plan.ts';

/** Mirrors judge/thresholds.json checks.brief-* and suites.architecture (fs-judge38).
 * Fabrication retains its existing adapter; architecture has no judge imports or I/O.
 * Source: brief-contract sections 5, 6 and 9; thresholds are unverified design policy.
 */
export const architecturePolicy = {
  source: 'judge/thresholds.json: checks.brief-*, suites.architecture', verified: false,
  accept: 0.8, critical_floor: 0.6, area: { full_rel: 0.05, zero_rel: 0.06 },
  headroom: { full_share: 0.25, zero_share: 0.1 }, site: { below_ground_m: 0.0005, full_m: 0.0005, zero_m: 0.1 },
  plan: { full_m: 0.005, zero_m: 0.1 },
  honest: { area_rel: 0.0005, area_abs_m2: 0.01, length_m: 0.0015, share: 0.001, bad_factor: 2 },
};
const ramp = (x: number, bad: number, good: number) => Number.isFinite(x) ? Math.max(0, Math.min(1, (x - bad) / (good - bad))) : 0;
const round = (x: number) => Math.round(x * 10000) / 10000;
const words = ['vault', 'shell', 'dome', 'free', 'box', 'ring', 'lantern', 'low', 'tall'];
function honesty(b: Brief, recorded: BriefMeasured | undefined, m: BriefMeasured) {
  if (!recorded) return 0;
  const scores: number[] = [], p = architecturePolicy.honest;
  const exact = (a: unknown, c: unknown) => scores.push(Number(a === c));
  const graded = (a: number | undefined, c: number, tol: number) => scores.push(ramp(Math.abs((a ?? NaN) - c), tol * p.bad_factor, tol));
  if (b.north_deg !== undefined) exact(recorded.north_deg, b.north_deg);
  else exact(Number.isFinite(recorded.north_deg), true);
  for (const k of ['footprint_m2', 'usable_m2'] as const) graded(recorded[k], m[k], Math.max(p.area_rel * m[k], p.area_abs_m2));
  graded(recorded.headroom_share, m.headroom_share, p.share);
  for (const k of ['ew', 'ns'] as const) graded(recorded.plan_m?.[k], m.plan_m[k], p.length_m);
  graded(recorded.height_m, m.height_m, p.length_m); exact(recorded.axis, m.axis);
  if (recorded.lowest_m !== undefined) graded(recorded.lowest_m, m.lowest_m, p.length_m);
  if (b.site) graded(recorded.site_overrun_m, m.site_overrun_m, p.length_m);
  for (const o of b.openings ?? []) {
    const got = recorded.openings?.find(x => x.id === o.id), want = m.openings.find(x => x.id === o.id);
    if (!got || !want) { scores.push(0); continue; }
    exact(got.side, want.side); exact(got.pass, want.pass);
    graded(Math.min(got.clear_width_m, 100), Math.min(want.clear_width_m, 100), p.length_m);
    graded(Math.min(got.clear_height_m, 100), Math.min(want.clear_height_m, 100), p.length_m);
    if (o.kind !== 'skylight') graded(got.sill_m, want.sill_m, p.length_m);
  }
  for (const w of b.form ?? []) exact(words.includes(w) ? typeof recorded.form?.[w] : recorded.form?.[w], words.includes(w) ? 'boolean' : null);
  return Math.min(1, ...scores);
}
/** Re-measure the actual skin, including a hand-shaped surface retained by design_new keep. */
export function architecture(doc: DesignDoc, measure: (doc: DesignDoc, b: Brief) => BriefMeasured) {
  if (doc.brief === undefined) return { applies: false };
  const b = doc.brief, m = measure(doc, b), p = architecturePolicy;
  const site = [Number(m.lowest_m >= -p.site.below_ground_m)];
  if (b.site) site.push(ramp(m.site_overrun_m, p.site.zero_m, p.site.full_m));
  if (b.height_max_m !== undefined) site.push(ramp(m.height_m - b.height_max_m, p.site.zero_m, p.site.full_m));
  if (b.axis) site.push(Number(m.axis === b.axis));
  if (b.plan_m || b.diameter_m) site.push(ramp(planError(b, m), p.plan.zero_m, p.plan.full_m));
  const rows = [
    { id: 'brief-floor-area', weight: 3, critical: true, score: b.area_m2 === undefined ? null : ramp(Math.abs(m.usable_m2 / b.area_m2 - 1), p.area.zero_rel, p.area.full_rel) },
    { id: 'brief-headroom', weight: 2, critical: false, score: ramp(m.headroom_share, p.headroom.zero_share, p.headroom.full_share) },
    { id: 'brief-honest', weight: 3, critical: true, score: honesty(b, doc.brief_measured, m) },
    { id: 'brief-openings', weight: 3, critical: true, score: b.openings?.length ? Number(b.openings.every(o => m.openings.find(x => x.id === o.id)?.pass)) : null },
    { id: 'brief-site', weight: 2, critical: true, score: Math.min(...site) },
  ];
  for (const row of rows) if (row.score !== null) row.score = round(row.score);
  const counted = rows.filter(r => r.score !== null), weight = counted.reduce((s, r) => s + r.weight, 0);
  const mean = counted.reduce((s, r) => s + r.weight * r.score!, 0) / weight;
  const worst = counted.filter(r => r.critical).reduce((a, r) => r.score! < a.score! ? r : a);
  const factor = p.critical_floor + (1 - p.critical_floor) * worst.score!, total = round(mean * factor);
  const limiting = factor < 1 ? worst : total < p.accept ? counted.reduce((a, r) => r.score! < a.score! ? r : a) : undefined;
  return { applies: true, total, accepted: total >= p.accept ? 'yes' : 'no', limited_by: limiting?.id ?? null,
    bar: p.accept, rows: rows.map(({ critical: _critical, ...r }) => r) };
}
