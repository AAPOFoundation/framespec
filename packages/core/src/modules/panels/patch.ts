import type { Bays, Corners, Dependencies, Fit, Piece, Surface, UV } from './types.ts';
import { checkCount, divisions, fitCell, intervals } from './divide.ts';
import { along, flatPattern, gridPattern } from './geometry.ts';
import { developed } from './ruled.ts';

export function patchPanels(s: Extract<Surface, { kind: 'patch' }>, bays: Bays, fit: Fit, deps: Dependencies): Piece[] {
  const api = deps.surface;
  // 128 chords on each centre iso-line establish the same even parameter cells in both directions.
  const nu = bays?.u_bays ?? (bays ? Math.max(1, Math.ceil(along(api.isoLine(s, 'u', 0.5, 129)) / bays.rib_spacing_m - 1e-9)) : 1);
  const nv = bays?.v_bays ?? (bays ? Math.max(1, Math.ceil(along(api.isoLine(s, 'v', 0.5, 129)) / bays.purlin_spacing_m - 1e-9)) : 1);
  checkCount(nu * nv);
  const make = (uv: UV): Piece => {
    const [u0, v0, u1, v1] = uv, at = (u: number, v: number) => api.point(s, u, v);
    const sample: [number, number][] = [[u0, v0], [u1, v0], [u1, v1], [u0, v1], [(u0 + u1) / 2, (v0 + v1) / 2]];
    if (sample.every(([u, v]) => api.curvature(s, u, v).class === 'flat')) {
      const corners: Corners = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], p = flatPattern(corners);
      return { kind: 'flat', corners, uv, developed: developed(p, fit.joint_m), area_m2: p.area_m2 };
    }
    const grid = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) =>
      at(u0 + (u1 - u0) * i / 4, v0 + (v1 - v0) * j / 4)));
    const p = gridPattern(grid);
    return { kind: 'double', grid, uv, developed: developed(p, fit.joint_m), area_m2: p.area_m2 };
  };
  const pieces: Piece[] = [];
  for (const [u0, u1] of intervals(divisions(nu))) for (const [v0, v1] of intervals(divisions(nv))) {
    const cell = fitCell([u0, v0, u1, v1], fit, make);
    checkCount(pieces.length + cell.length);
    pieces.push(...cell);
  }
  return pieces;
}
