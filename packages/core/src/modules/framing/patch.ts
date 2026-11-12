import type { Dependencies, Frame, Rules, Surface } from './types.ts';
import { connect, member, pathLength } from './geometry.ts';

/** Refine the centre isoline deterministically; use extrapolated chord length for layout only. */
function isoLength(surface: Surface, dir: 'u' | 'v', deps: Dependencies): number {
  let previous_m = pathLength(deps.surface.isoLine(surface, dir, 0.5, 33));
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
  mass: { rib_kg_m: number; purlin_kg_m: number }, frame: Frame): void {
  const lu_m = isoLength(surface, 'u', deps), lv_m = isoLength(surface, 'v', deps);
  if (!(lu_m > 0) || !(lv_m > 0) || !Number.isFinite(lu_m + lv_m)) {
    throw new Error('framing.patch: centre isolines must have positive finite lengths');
  }
  const nu = Math.max(1, Math.ceil(lu_m / rules.rib_spacing_m)), nv = Math.max(1, Math.ceil(lv_m / rules.purlin_spacing_m));
  frame.rules = { rib_spacing_m: lu_m / nu, purlin_spacing_m: lv_m / nv };
  frame.counts = { ribs: nu + 1, rafters: 0, purlin_lines: nv + 1 };
  frame.notes.push('Patch spacing uses numerically integrated centre isolines; all free paths require engineer approval.');
  const ribs = Array.from({ length: nu + 1 }, (_, i) => {
    const path = deps.surface.isoLine(surface, 'v', i / nu, 2 * nv + 1);
    return member(`rib-${i + 1}`, 'rib', rules.rib_section, mass.rib_kg_m,
      { shape: 'spline', start: path[0]!, end: path[path.length - 1]!, path });
  });
  const purlins = Array.from({ length: nv + 1 }, (_, j) => {
    const path = deps.surface.isoLine(surface, 'u', j / nv, 2 * nu + 1);
    return member(`purlin-${j + 1}`, 'purlin', rules.purlin_section, mass.purlin_kg_m,
      { shape: 'spline', start: path[0]!, end: path[path.length - 1]!, path });
  });
  frame.members.push(...ribs, ...purlins);
  for (const m of frame.members) frame.supports.push({ at: m.start }, { at: m.end });
  // Every crossing is already an exact sample of both paths, including every boundary path end.
  ribs.forEach((rib, i) => purlins.forEach((purlin, j) => connect(frame, rib, purlin, deps.surface.point(surface, i / nu, j / nv))));
}
