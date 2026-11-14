import type { Point3 } from '../../model.ts';
import type { Dependencies, Frame, Rules, Surface } from './types.ts';
import { count, guard } from './stock.ts';
import { connect, distance, member, pathLength } from './geometry.ts';

/** Refine the centre isoline deterministically; use extrapolated chord length for layout only. */
function isoLength(surface: Surface, dir: 'u' | 'v', deps: Dependencies, tolerance_m: number): number {
  const path = deps.surface.isoLine(surface, dir, 0.5, 33);
  if (path.every(p => distance(p, path[0]!) <= tolerance_m)) return 0;
  let previous_m = pathLength(path);
  let length_m = previous_m;
  for (let divisions = 64; divisions <= 4096; divisions *= 2) {
    const chords_m = pathLength(deps.surface.isoLine(surface, dir, 0.5, divisions + 1));
    const estimate_m = chords_m + (chords_m - previous_m) / 3;
    if (Math.abs(estimate_m - length_m) <= 1e-9 * Math.max(1, estimate_m)) return estimate_m;
    previous_m = chords_m;
    length_m = estimate_m;
  }
  return length_m;
}

export function patch(surface: Extract<Surface, { kind: 'patch' }>, rules: Rules, deps: Dependencies,
  mass: { rib_kg_m: number; purlin_kg_m: number }, frame: Frame, stock_m: number): void {
  // Ignore only coordinate-scale roundoff at a pole, including translated weighted nets.
  const control = surface.control.map(row => row.map(p => p.slice(0, 3) as Point3));
  let scale_m = 0;
  for (const row of control) for (const p of row) scale_m = Math.max(scale_m, ...p.map(Math.abs));
  const tolerance_m = 32 * Number.EPSILON * scale_m;
  const layoutLength = (dir: 'u' | 'v') => {
    const centre_m = isoLength(surface, dir, deps, tolerance_m);
    if (centre_m > 0) return centre_m;
    // A valid patch may have collapsed centre isolines. Its control polygons still span both directions.
    const paths = dir === 'v' ? control : control[0]!.map((_, j) => control.map(row => row[j]!));
    frame.notes.push(`Collapsed ${dir} centre isoline: layout uses the longest ${dir} control polygon.`);
    return Math.max(...paths.map(pathLength));
  };
  const lu_m = layoutLength('u'), lv_m = layoutLength('v');
  const nu = count(lu_m / rules.rib_spacing_m), nv = count(lv_m / rules.purlin_spacing_m);
  guard(nu + nv + 2);
  // Stock pieces and sampled crossings are budgeted before any member/path grid is allocated.
  guard((nu + 1) * count(lv_m / stock_m) + (nv + 1) * count(lu_m / stock_m));
  const work = (nu + 1) * (4 * nv + 1) + (nv + 1) * (4 * nu + 1);
  if (work > 200_000) throw new Error(`framing.rib_spacing_m: patch work estimate ${work} exceeds budget 200000 samples; increase spacings or reduce the surface; coordinates are metres`);
  const u = deps.curve.equalCuts(deps.surface.isoLine(surface, 'u', 0.5, 1025), nu);
  const v = deps.curve.equalCuts(deps.surface.isoLine(surface, 'v', 0.5, 1025), nv);
  Object.assign(frame.layout, { u_bays: nu, v_bays: nv, u_stations: u, v_stations: v });
  frame.rules = { rib_spacing_m: lu_m / nu, purlin_spacing_m: lv_m / nv };
  frame.notes.push('Patch spacing uses numerically integrated centre isolines unless a control polygon fallback is noted; all free paths require engineer approval.');
  let skipped = 0;
  const make = (id: string, role: 'rib' | 'purlin', path: Point3[]) => {
    if (path.every(p => distance(p, path[0]!) <= tolerance_m)) { skipped++; return null; }
    return member(id, role, role === 'rib' ? rules.rib_section : rules.purlin_section,
      role === 'rib' ? mass.rib_kg_m : mass.purlin_kg_m,
      { shape: 'spline', start: path[0]!, end: path[path.length - 1]!, path });
  };
  const ribs = Array.from({ length: nu + 1 }, (_, i) => {
    const path = v.flatMap((t, j) => j ? [1, 2, 3, 4].map(k => v[j - 1]! + (t - v[j - 1]!) * k / 4) : [t]).map(t => deps.surface.point(surface, u[i]!, t));
    return make(`rib-${i + 1}`, 'rib', path);
  });
  const purlins = Array.from({ length: nv + 1 }, (_, j) => {
    const path = u.flatMap((t, i) => i ? [1, 2, 3, 4].map(k => u[i - 1]! + (t - u[i - 1]!) * k / 4) : [t]).map(t => deps.surface.point(surface, t, v[j]!));
    return make(`purlin-${j + 1}`, 'purlin', path);
  });
  frame.members.push(...ribs.filter(m => m !== null), ...purlins.filter(m => m !== null));
  frame.counts = { ribs: ribs.filter(m => m !== null).length, rafters: 0, purlin_lines: purlins.filter(m => m !== null).length };
  if (skipped) frame.notes.push(`Skipped ${skipped} zero-length members on collapsed patch isolines.`);
  const ends = frame.members.flatMap(m => [m.start, m.end]);
  const perimeter = [...deps.surface.isoLine(surface, 'u', 0, 257), ...deps.surface.isoLine(surface, 'u', 1, 257),
    ...deps.surface.isoLine(surface, 'v', 0, 257), ...deps.surface.isoLine(surface, 'v', 1, 257)];
  const low_m = Math.min(...perimeter.map(p => p[2]), ...ends.map(p => p[2]));
  const supported = new Set<string>();
  for (const at of ends) if (rules.supports === 'perimeter' || at[2] <= low_m + 0.05 + 1e-9) {
    const key = JSON.stringify(at);
    if (!supported.has(key)) { supported.add(key); frame.supports.push({ at }); }
  }
  frame.notes.push(`Patch supports: ${rules.supports ?? 'low'}; low selects member ends within 0.05 m of the sampled lowest perimeter height.`);
  // Every crossing is already an exact sample of both paths, including every boundary path end.
  ribs.forEach((rib, i) => purlins.forEach((purlin, j) => {
    if (rib && purlin) connect(frame, rib, purlin, deps.surface.point(surface, u[i]!, v[j]!));
  }));
}
