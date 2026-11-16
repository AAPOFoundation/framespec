import type { Corners, Fit, Piece, Point3, UV } from './types.ts';
import { flatPattern, gridPattern } from './geometry.ts';
import { gridDeviation } from './patch.ts';
import { developed } from './ruled.ts';

/**
 * Panels of a `cage` surface (contract: .agent-work/pkg-fs-mvp/cage-contract.md, section 6). Each face is cut into the cells its edge classes give
 * (modules/framing/cage.ts), one panel to a cell with `face` and `uv` in that face's parameters, so every panel edge has a neighbour or lies on an opening.
 * A cell that misses the surface tolerance or the sheet is not halved: that would leave a T-junction against the neighbour and corners off every frame line, so the
 * frame refines the whole edge class instead (`CellFailure`). Single-curved fitting and rationalisation are not applied to cage panels in stage 9.
 */
export type CageDeps = { cage(surface: unknown): { faces: { id: string; v: number[] }[] }; point(surface: unknown, face: string, at: [number, number]): Point3;
  normal(surface: unknown, face: string, at: [number, number]): Point3 };
export type CellFailure = { dir: 's' | 't'; why: 'tolerance' | 'sheet' };
/** The share of the surface tolerance a cell may use: the judge measures closest points, these samples the normal component, which agree to 0.1 mm. */
const SHARE = 0.9, FLAT_M = 1e-9, clamp = (x: number) => Math.min(1, Math.max(0, x));

function cell(surface: unknown, deps: CageDeps, face: string, uv: UV) {
  const [a, b, c, d] = uv, at = (u: number, v: number) => deps.point(surface, face, [clamp(u), clamp(v)]);
  const corners: Corners = [at(a, b), at(c, b), at(c, d), at(a, d)];
  const grid = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => (i === 0 && j === 0 ? corners[0] : i === 4 && j === 0 ? corners[1] : i === 4 && j === 4 ? corners[2] :
    i === 0 && j === 4 ? corners[3] : at(a + (c - a) * i / 4, b + (d - b) * j / 4))));
  return { corners, grid, at, normal: (u: number, v: number) => deps.normal(surface, face, [clamp(u), clamp(v)]) };
}
/** True when every grid point lies on the plane of three corners and the corners' normal: a flat panel (a cell of a plane, as in a creased roof). */
function planar(grid: Point3[][]): boolean {
  const [p, q, r] = [grid[0]![0]!, grid[4]![0]!, grid[0]![4]!], u = q.map((x, i) => x - p[i]!), v = r.map((x, i) => x - p[i]!);
  const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], size = Math.hypot(...n);
  return size > 0 && grid.flat().every(x => Math.abs(x.reduce((sum, c, i) => sum + (c - p[i]!) * n[i]! / size, 0)) <= FLAT_M);
}

/** The cells of one face that cannot stand at (na, nb): off the surface by more than the tolerance, or too big for the sheet (`fit`, in either orientation). */
export function cageCheck(surface: unknown, deps: CageDeps, f: number, na: number, nb: number, tolerance_m: number, fit?: Fit): CellFailure[] {
  const face = deps.cage(surface).faces[f]!.id, out: CellFailure[] = [], bound = fit && [fit.width_m, fit.length_m].sort((x, y) => x - y);
  for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
    const uv: UV = [i / na, j / nb, (i + 1) / na, (j + 1) / nb], { grid, at, normal } = cell(surface, deps, face, uv), pattern = gridPattern(grid), dir = pattern.width_m >= pattern.length_m ? 's' : 't';
    if (!planar(grid) && gridDeviation(grid, uv, at, normal) > SHARE * tolerance_m) out.push({ dir, why: 'tolerance' });
    else if (bound) {
      const size = developed(pattern, fit!.joint_m), [lo, hi] = [size.width_m, size.length_m].sort((x, y) => x - y);
      if (lo > bound[0]! + 1e-9 || hi > bound[1]! + 1e-9) out.push({ dir, why: 'sheet' });
    }
  }
  return out;
}

/** One panel to each cell of each face, faces in cage order and cells with the face's t outermost. */
export function cagePieces(surface: unknown, deps: CageDeps, cells: [number, number][], fit: Fit): Piece[] {
  const faces = deps.cage(surface).faces, pieces: Piece[] = [];
  if (cells.length !== faces.length) throw new Error('panels.sheet: the frame was laid out for another cage; run frame_set again');
  faces.forEach((face, f) => {
    const [na, nb] = cells[f]!;
    for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) {
      const uv: UV = [i / na, j / nb, (i + 1) / na, (j + 1) / nb], { corners, grid } = cell(surface, deps, face.id, uv);
      if (planar(grid)) { const p = flatPattern(corners); pieces.push({ kind: 'flat', corners, uv, face: face.id, developed: developed(p, fit.joint_m), area_m2: p.area_m2 }); continue; }
      const p = gridPattern(grid);
      pieces.push({ kind: 'double', grid, uv, face: face.id, developed: developed(p, fit.joint_m), area_m2: p.area_m2 });
    }
  });
  return pieces;
}
