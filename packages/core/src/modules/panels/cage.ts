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
/** The share of the surface tolerance a cell may use. */
const SHARE = 0.9, FLAT_M = 1e-9, clamp = (x: number) => Math.min(1, Math.max(0, x));

function cell(surface: unknown, deps: CageDeps, face: string, uv: UV) {
  const [a, b, c, d] = uv, at = (u: number, v: number) => deps.point(surface, face, [clamp(u), clamp(v)]);
  const corners: Corners = [at(a, b), at(c, b), at(c, d), at(a, d)];
  const grid = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => (i === 0 && j === 0 ? corners[0] : i === 4 && j === 0 ? corners[1] : i === 4 && j === 4 ? corners[2] :
    i === 0 && j === 4 ? corners[3] : at(a + (c - a) * i / 4, b + (d - b) * j / 4))));
  return { corners, grid, at, normal: (u: number, v: number) => deps.normal(surface, face, [clamp(u), clamp(v)]) };
}
/** The distance of `x` from the straight line through `a` and `b` (the distance from `a` when they coincide). */
function offLine(x: Point3, a: Point3, b: Point3): number {
  const d = b.map((c, i) => c - a[i]!), w = x.map((c, i) => c - a[i]!), size = Math.hypot(...d);
  if (size === 0) return Math.hypot(...w);
  const cross = [d[1]! * w[2]! - d[2]! * w[1]!, d[2]! * w[0]! - d[0]! * w[2]!, d[0]! * w[1]! - d[1]! * w[0]!];
  return Math.hypot(...cross) / size;
}
/**
 * True when every grid point lies on the plane of three corners and the corners' normal, and each of the four sides runs straight between its corners: a flat panel (a cell of a plane, as in a creased roof).
 * fs-fix22: a cell of a plane whose side lies along a crease is not flat when the crease bows in the plane (the limit curve of a creased edge rounds the corners it passes, up to 0.5 m at a base corner of an
 * extrusion): its straight side would stand off the crease by the bow (7.6 to 50 mm on the four creased documents of fs-cage-ops, `divergence`, and the cell test skipped it, `panel-surface-deviation`).
 * Such a cell is a grid panel whose sides follow the crease, so the cell test reads it and its neighbour shares its border nodes.
 */
function planar(grid: Point3[][]): boolean {
  const [p, q, r] = [grid[0]![0]!, grid[4]![0]!, grid[0]![4]!], u = q.map((x, i) => x - p[i]!), v = r.map((x, i) => x - p[i]!);
  const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], size = Math.hypot(...n);
  if (!(size > 0 && grid.flat().every(x => Math.abs(x.reduce((sum, c, i) => sum + (c - p[i]!) * n[i]! / size, 0)) <= FLAT_M))) return false;
  const sides: [Point3, Point3, Point3[]][] = [[grid[0]![0]!, grid[4]![0]!, grid.map(row => row[0]!)], [grid[4]![0]!, grid[4]![4]!, grid[4]!], [grid[0]![4]!, grid[4]![4]!, grid.map(row => row[4]!)], [grid[0]![0]!, grid[0]![4]!, grid[0]!]];
  return sides.every(([a, b, line]) => line.every(x => offLine(x, a, b) <= FLAT_M));
}

/**
 * fs-fix26 (review s18 finding 2): the judge reads a panel's bilinear samples against the skin by closest point, and `gridDeviation` reads the normal component at the sample's parameter
 * point. The two agree to 0.1 mm for a sample that lies over its own cell, and differ for one that stands off sideways past the edge of its face: the jamb side of a cell beside an opening
 * bows in the face plane, a normal component reads 0.6 mm of it and the judge 11.4 mm (rem324 P130). `standOff` reads those samples (the edge midpoints and bilinear centres of the grid,
 * the judge's own at its two-division reading) by the distance to the nearest point of the face and, when that point lies on the face's border, of the faces that share a vertex with it.
 * A sample within `limit` of the point at its own parameters is within `limit` of the skin, so only the rest are searched; every design whose samples all pass is read as before.
 */
const STEP = 1e-5, EDGE = 1e-9, dist = (a: Point3, b: Point3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
type Near = { d: number; border: boolean };
/** The nearest point of one face to `p` by projected Gauss-Newton from `from` (parameters on the face), and whether it lies on the face's border. */
function nearOnFace(p: Point3, point: (u: number, v: number) => Point3, from: [number, number]): Near {
  let [u, v] = from, q = point(u, v), d = dist(p, q);
  for (let k = 0; k < 40; k++) {
    const [u0, u1, v0, v1] = [Math.max(0, u - STEP), Math.min(1, u + STEP), Math.max(0, v - STEP), Math.min(1, v + STEP)], a = point(u0, v), b = point(u1, v), c = point(u, v0), e = point(u, v1);
    const su = a.map((x, i) => (b[i]! - x) / (u1 - u0)), sv = c.map((x, i) => (e[i]! - x) / (v1 - v0)), r = p.map((x, i) => x - q[i]!);
    const [uu, uv, vv] = [su.reduce((s, x) => s + x * x, 0), su.reduce((s, x, i) => s + x * sv[i]!, 0), sv.reduce((s, x) => s + x * x, 0)];
    const [ru, rv] = [su.reduce((s, x, i) => s + x * r[i]!, 0), sv.reduce((s, x, i) => s + x * r[i]!, 0)], det = uu * vv - uv * uv;
    if (!(det > 1e-18 * (uu + vv) * (uu + vv))) break;
    let [du, dv] = [(vv * ru - uv * rv) / det, (uu * rv - uv * ru) / det];
    // A parameter held on the border by a step that points out of the face is fixed there, and the other is solved alone: the nearest point of a border is not the border end of the full step.
    const [holdU, holdV] = [(u <= 0 && du < 0) || (u >= 1 && du > 0), (v <= 0 && dv < 0) || (v >= 1 && dv > 0)];
    if (holdU && holdV) break;
    if (holdU) { du = 0; dv = rv / vv; } else if (holdV) { dv = 0; du = ru / uu; }
    let w = 1, moved = false;
    for (let h = 0; h < 8; h++, w /= 2) {
      const [nu, nv] = [Math.min(1, Math.max(0, u + w * du)), Math.min(1, Math.max(0, v + w * dv))], nq = point(nu, nv), nd = dist(p, nq);
      if (nd < d - 1e-13) { moved = Math.hypot(nu - u, nv - v) > 1e-11; [u, v, q, d] = [nu, nv, nq, nd]; break; }
    }
    if (!moved) break;
  }
  return { d, border: u < EDGE || v < EDGE || u > 1 - EDGE || v > 1 - EDGE };
}
/** The nearest point of a whole face to `p`: a coarse grid of starts, then the best three refined. */
function nearOnWhole(p: Point3, point: (u: number, v: number) => Point3): number {
  const starts: [number, number, number][] = [];
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) starts.push([dist(p, point(i / 8, j / 8)), i / 8, j / 8]);
  starts.sort((x, y) => x[0] - y[0]);
  return Math.min(...starts.slice(0, 3).map(([, u, v]) => nearOnFace(p, point, [u, v]).d));
}
/**
 * The largest distance from the skin of the edge midpoints and bilinear centres of `grid`. With `limit` the reading stops at the first sample over it (a sample within `limit` of the point at its
 * own parameters is within `limit` of the skin and is not searched), so the figure returned is then the first one over `limit`, or the largest when none is; with no `limit` every sample is searched.
 */
export function standOff(surface: unknown, deps: CageDeps, face: string, grid: Point3[][], uv: UV, limit = -1): number {
  const [a, b, c, d] = uv, n = grid.length - 1, m = grid[0]!.length - 1, own = (u: number, v: number) => deps.point(surface, face, [clamp(u), clamp(v)]);
  const cage = deps.cage(surface), ring = () => { const mine = new Set(cage.faces.find(f => f.id === face)!.v); return cage.faces.filter(f => f.id !== face && f.v.some(x => mine.has(x))); };
  let around: ReturnType<typeof ring> | undefined, worst = 0;
  const read = (x: number, y: number, sample: Point3): number => {
    const u = a + (c - a) * x / n, v = b + (d - b) * y / m, off = dist(sample, own(u, v));
    if (limit >= 0 && off <= limit) return 0;
    const near = nearOnFace(sample, own, [clamp(u), clamp(v)]);
    if (limit >= 0 && near.d <= limit) return near.d;
    if (!near.border) return near.d;
    let least = Math.min(near.d, nearOnWhole(sample, own));
    if (limit >= 0 && least <= limit) return least;
    around ??= ring();
    for (const f of around) least = Math.min(least, nearOnWhole(sample, (s, t) => deps.point(surface, f.id, [clamp(s), clamp(t)])));
    return least;
  };
  const mean = (...ps: Point3[]) => ps[0]!.map((_, k) => ps.reduce((sum, p) => sum + p[k]!, 0) / ps.length) as Point3;
  const look = (x: number, y: number, ...ps: Point3[]) => { worst = Math.max(worst, read(x, y, mean(...ps))); return limit >= 0 && worst > limit; };
  for (let j = 0; j <= m; j++) for (let i = 0; i < n; i++) if (look(i + 0.5, j, grid[i]![j]!, grid[i + 1]![j]!)) return worst;
  for (let i = 0; i <= n; i++) for (let j = 0; j < m; j++) if (look(i, j + 0.5, grid[i]![j]!, grid[i]![j + 1]!)) return worst;
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) if (look(i + 0.5, j + 0.5, grid[i]![j]!, grid[i + 1]![j]!, grid[i + 1]![j + 1]!, grid[i]![j + 1]!)) return worst;
  return worst;
}

/** The cells of one face that cannot stand at (na, nb): off the surface by more than the tolerance, or too big for the sheet (`fit`, in either orientation). */
export function cageCheck(surface: unknown, deps: CageDeps, f: number, na: number, nb: number, tolerance_m: number, fit?: Fit): CellFailure[] {
  const face = deps.cage(surface).faces[f]!.id, out: CellFailure[] = [], bound = fit && [fit.width_m, fit.length_m].sort((x, y) => x - y);
  for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
    const uv: UV = [i / na, j / nb, (i + 1) / na, (j + 1) / nb], { grid, at, normal } = cell(surface, deps, face, uv), pattern = gridPattern(grid), dir = pattern.width_m >= pattern.length_m ? 's' : 't';
    if (!planar(grid) && (gridDeviation(grid, uv, at, normal) > SHARE * tolerance_m || standOff(surface, deps, face, grid, uv, SHARE * tolerance_m) > SHARE * tolerance_m)) out.push({ dir, why: 'tolerance' });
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
