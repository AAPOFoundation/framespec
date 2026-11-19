import type { FormValues } from './types.ts';
import type { Raster, Skin } from './mesh.ts';
/** Area-weighted curvature and normals. All predicates inspect geometry, never the requested word. */
export function formValues(s: Skin, r: Raster, h: number, revolution: boolean): FormValues {
  let area = 0, single = 0, double = 0, syn = 0, wall = 0, flat = 0;
  for (const p of s.samples) {
    area += p.area;
    const a = Math.abs(p.k1) >= 0.02, b = Math.abs(p.k2) >= 0.02;
    if (a !== b) single += p.area;
    if (a && b) { double += p.area; if (p.k1 * p.k2 > 0) syn += p.area; }
    if (Math.abs(p.normal[2]) <= Math.sin(20 * Math.PI / 180)) wall += p.area;
    if (Math.abs(p.normal[2]) >= Math.cos(10 * Math.PI / 180)) flat += p.projected;
  }
  const { n, lo, hi, bottom, top, dx, dy } = r, alongX = hi[0] - lo[0] > hi[1] - lo[1];
  const ridge: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    let z = -Infinity, lateral = 0;
    for (let j = 0; j < n; j++) { const k = alongX ? j * n + i : i * n + j; if (top[k]! > z) { z = top[k]!; lateral = j; } }
    if (Number.isFinite(z)) ridge.push({ x: lateral * (alongX ? dy : dx), z });
  }
  // A ridge must stay straight at one height over a contiguous 60% of the length.
  let straight = false;
  const count = Math.ceil(n * 0.6);
  for (let i = 0; i + count <= ridge.length && !straight; i++) {
    const group = ridge.slice(i, i + count), zs = group.map(p => p.z), xs = group.map(p => p.x);
    straight = Math.max(...zs) - Math.min(...zs) <= 0.1 && Math.max(...xs) - Math.min(...xs) <= 0.1;
  }
  let ntop = 0, border = 0, dropped = 0;
  const high = hi[2], atop = (k: number) => Number.isFinite(top[k]) && top[k]! >= high - 0.2;
  for (let k = 0; k < top.length; k++) if (atop(k)) {
    ntop++; const x = k % n, y = Math.floor(k / n);
    for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x1 = x + sx!, y1 = y + sy!;
      if (x1 < 0 || y1 < 0 || x1 >= n || y1 >= n || atop(y1 * n + x1)) continue;
      border++;
      const steps = Math.floor(1 / (sx ? dx : dy));
      for (let j = 1; j <= steps; j++) {
        const xx = x + sx! * j, yy = y + sy! * j;
        if (xx < 0 || yy < 0 || xx >= n || yy >= n) break;
        const z = top[yy * n + xx]!;
        if (Number.isFinite(z) && z >= h && top[k]! - z >= 0.6) { dropped++; break; }
      }
    }
  }
  // Rotational comparison about the footprint centre: compare heights at equal radii across angular bins.
  // A native revolve is exact; otherwise use radial bins and each bin's median height.
  const bins = new Map<number, number[]>(), cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2;
  const step = Math.min(dx, dy) / 2;
  for (const p of s.samples) { const k = Math.round(Math.hypot(p.p[0] - cx, p.p[1] - cy) / step); const list = bins.get(k) ?? []; list.push(p.p[2]); bins.set(k, list); }
  const medians = new Map([...bins].map(([k, v]) => [k, v.sort((a, b) => a - b)[Math.floor(v.length / 2)]!]));
  let fitting = 0;
  for (const p of s.samples) if (Math.abs(p.p[2] - medians.get(Math.round(Math.hypot(p.p[0] - cx, p.p[1] - cy) / step))!) <= 0.02) fitting += p.area;
  return { single_curved_share: single / area, double_curved_share: double / area, synclastic_share: syn / area, straight_ridge: straight,
    rotational_fit: revolution ? 1 : fitting / area, wall_share: wall / area, flat_roof_share: Math.min(1, flat / r.footprint),
    plan_fill: r.footprint / ((hi[0] - lo[0]) * (hi[1] - lo[1])), handles: s.handles, courtyard_m2: r.courtyard,
    top_share: ntop * dx * dy / r.footprint, lantern_drop_share: border ? dropped / border : 0, height_over_sqrt_footprint: high / Math.sqrt(r.footprint) };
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
