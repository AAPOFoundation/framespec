import type { Brief, BriefMeasured } from './model.ts';

/** Two-sided plan error; a dome's meridian gap may shorten its minimum hull width. */
export function planError(b: Pick<Brief, 'plan_m' | 'diameter_m'>, m: Pick<BriefMeasured, 'plan_m' | 'footprint_widths_m'>): number {
  if (b.plan_m) {
    const asked = [...b.plan_m].sort((a, c) => a - c), built = [m.plan_m.ew, m.plan_m.ns].sort((a, c) => a - c);
    return Math.max(...asked.map((v, i) => Math.abs(v - built[i]!)));
  }
  if (b.diameter_m) {
    const widths = m.footprint_widths_m;
    return widths ? Math.max(Math.abs(widths.max_m - b.diameter_m), b.diameter_m * (1 + Math.cos(Math.PI / 12)) / 2 - widths.min_m) : Infinity;
  }
  return 0;
}
