import type { FormValues } from './types.ts';
import type { Raster, Skin } from './mesh.ts';
import { straightRidge, rotationFit } from './sections.ts';
/** Skin-area curvature shares and plan-union form measures, in the model frame. */
export function formValues(s: Skin, r: Raster, h: number, revolution: boolean, footprint: number): FormValues {
  let area = 0, single = 0, double = 0, syn = 0, wall = 0;
  for (const p of s.samples) {
    area += p.area;
    const a = Math.abs(p.k1) >= 0.02, b = Math.abs(p.k2) >= 0.02;
    if (a !== b) single += p.area;
    if (a && b) { double += p.area; if (p.k1 * p.k2 > 0) syn += p.area; }
    if (Math.abs(p.normal[2]) <= Math.sin(20 * Math.PI / 180)) wall += p.area;
  }
  const { n, lo, hi, top, dx, dy } = r;
  let ntop = 0, border = 0, dropped = 0;
  const high = hi[2], atop = (k: number) => Number.isFinite(top[k]) && top[k]! >= high - 0.2;
  for (let k = 0; k < top.length; k++) if (atop(k)) {
    ntop++; const x = k % n, y = Math.floor(k / n);
    for (const [sx, sy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const x1 = x + sx!, y1 = y + sy!, inside = x1 >= 0 && y1 >= 0 && x1 < n && y1 < n;
      if (inside && atop(y1 * n + x1)) continue;
      const length = sx ? dy : dx, step = sx ? dx : dy;
      border += length;
      if (!inside) continue;
      const start = Math.min(top[k]!, Math.max(high - 0.2, top[y1 * n + x1]!));
      for (let j = 1; (j - 0.5) * step <= 1; j++) {
        const xx = x + sx! * j, yy = y + sy! * j;
        if (xx < 0 || yy < 0 || xx >= n || yy >= n) break;
        const z = top[yy * n + xx]!;
        if (Number.isFinite(z) && z >= h && start - z >= 0.6) { dropped += length; break; }
      }
    }
  }
  return { single_curved_share: single / area, double_curved_share: double / area, synclastic_share: syn / area, wall_share: wall / area,
    straight_ridge: straightRidge(s.triangles, lo, hi), rotational_fit: revolution ? 1 : rotationFit(s.samples, lo, hi),
    flat_roof_share: Math.min(1, r.flat.reduce((a, b) => a + b, 0) * dx * dy / footprint),
    plan_fill: footprint / ((hi[0] - lo[0]) * (hi[1] - lo[1])), handles: r.handles, courtyard_m2: r.courtyard,
    top_share: ntop * dx * dy / footprint, lantern_drop_share: border ? dropped / border : 0, height_over_sqrt_footprint: high / Math.sqrt(footprint) };
}
export function verdicts(v: FormValues, words: string[]): Record<string, boolean | null> {
  const values: Record<string, boolean> = {
    vault: v.single_curved_share >= 0.9 && v.straight_ridge,
    shell: v.single_curved_share + v.double_curved_share >= 0.8,
    dome: v.rotational_fit >= 0.9 && v.synclastic_share >= 0.6,
    free: v.double_curved_share >= 0.5 && !v.straight_ridge && v.rotational_fit < 0.9,
    box: v.plan_fill >= 0.85 && v.wall_share >= 0.35 && v.flat_roof_share >= 0.25,
    ring: v.handles >= 1 && v.courtyard_m2 >= 1,
    lantern: v.top_share >= 0.03 && v.top_share <= 0.35 && v.lantern_drop_share >= 0.75,
    low: v.height_over_sqrt_footprint <= 0.45, tall: v.height_over_sqrt_footprint >= 0.9,
  };
  return Object.fromEntries(words.map(word => [word, values[word] ?? null]));
}
