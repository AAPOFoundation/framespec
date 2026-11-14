import type { Bays, Corners, Dependencies, Fit, Piece, Point3, Surface, UV } from './types.ts';
import { checkCount, conform, fitCell, intervals } from './divide.ts';
import { along, distance, flatPattern, gridPattern } from './geometry.ts';
import { developed } from './ruled.ts';

const sub = (a: Point3, b: Point3): Point3 => a.map((x, i) => x - b[i]!) as Point3;
const dot = (a: Point3, b: Point3) => a.reduce((n, x, i) => n + x * b[i]!, 0);
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// The existing cylinder representation needs parallel straight rulings. Fit a circle
// through the curved edge's ends and midpoint, then verify the entire sampled cell.
function cylinder(corners: Corners, mid: Point3, grid: Point3[][], uv: UV, fit: Fit): { piece: Piece; error_m: number } | null {
  const a = sub(corners[1], corners[0]), b = sub(mid, corners[0]), n = cross(a, b), n2 = dot(n, n);
  if (n2 < 1e-24) return null;
  const bn = cross(b, n), na = cross(n, a);
  const centre = corners[0].map((x, i) => x + (dot(a, a) * bn[i]! + dot(b, b) * na[i]!) / (2 * n2)) as Point3;
  let radius_m = distance(centre, corners[0]);
  const axis = n.map(x => x / Math.sqrt(n2)) as Point3;
  const ruling = sub(corners[3], corners[0]), length_m = Math.abs(dot(ruling, axis));
  let error_m = Math.hypot(...cross(ruling, axis));
  for (const row of grid) for (const p of row) {
    const d = sub(p, centre), axial = dot(d, axis);
    error_m = Math.max(error_m, Math.abs(Math.sqrt(Math.max(0, dot(d, d) - axial * axial)) - radius_m));
  }
  // The sampled surface midpoint selects the circle, but generally is not at
  // half its arc length. Bisect the two radius vectors to record that midpoint.
  const chord_mid = corners[0].map((x, i) => (x + corners[1][i]!) / 2) as Point3;
  const bisector = sub(chord_mid, centre), size = Math.hypot(...bisector);
  const direction = size > 1e-12 ? bisector.map(x => x / size) : sub(mid, centre).map(x => x / radius_m);
  // R - sqrt(R²-h²) loses the sagitta of a nearly flat sheet. Rationalise it,
  // and add the small sagitta to the chord rather than subtracting a large centre.
  const h2 = dot(a, a) / 4, sagitta = h2 / (radius_m + Math.sqrt(Math.max(0, radius_m ** 2 - h2)));
  const arc_mid = chord_mid.map((x, i) => x + sagitta * direction[i]!) as Point3;
  // Site-coordinate rounding changes a very shallow circle's radius appreciably.
  // The claim must describe the three recorded points, not the pre-rounded fit.
  radius_m = distance(corners[0], corners[1]) * distance(corners[0], arc_mid) * distance(corners[1], arc_mid) /
    (2 * Math.hypot(...cross(a, sub(arc_mid, corners[0]))));
  const width_m = 2 * radius_m * Math.asin(Math.min(1, distance(corners[0], corners[1]) / (2 * radius_m)));
  return { piece: { kind: 'cylinder', radius_m, corners, arc_mid, uv,
    developed: developed({ width_m, length_m, area_m2: width_m * length_m }, fit.joint_m), area_m2: width_m * length_m }, error_m };
}

const distinctCount = (xs: number[]): number => [...xs].sort((a, b) => a - b).filter((x, i, all) => i === 0 || x - all[i - 1]! > 1e-9).length;

export function patchPanels(s: Extract<Surface, { kind: 'patch' }>, bays: Bays, fit: Fit, deps: Dependencies, tolerance_m: number): Piece[] {
  const api = deps.surface, at = (u: number, v: number) => api.point(s, u, v);
  const upath = api.isoLine(s, 'u', 0.5, 1025), vpath = api.isoLine(s, 'v', 0.5, 1025);
  const nu = bays?.u_bays ?? Math.max(1, Math.ceil(along(upath) / (bays?.rib_spacing_m ?? fit.width_m + fit.joint_m) - 1e-9));
  const nv = bays?.v_bays ?? Math.max(1, Math.ceil(along(vpath) / (bays?.purlin_spacing_m ?? fit.length_m + fit.joint_m) - 1e-9));
  checkCount(nu * nv);
  const uc = bays?.u_stations ?? deps.curve.equalCuts(upath, nu), vc = bays?.v_stations ?? deps.curve.equalCuts(vpath, nv);
  const cuts = (uv: UV, n: number, m: number): [number[], number[]] => {
    const path = (dir: number) => Array.from({ length: 129 }, (_, i) => dir === 0 ?
      at(uv[0] + (uv[2] - uv[0]) * i / 128, 0.5) :
      at(0.5, uv[1] + (uv[3] - uv[1]) * i / 128));
    return [n === 1 ? [uv[0], uv[2]] : deps.curve.equalCuts(path(0), n).map(t => uv[0] + t * (uv[2] - uv[0])),
      m === 1 ? [uv[1], uv[3]] : deps.curve.equalCuts(path(1), m).map(t => uv[1] + t * (uv[3] - uv[1]))];
  };
  // One candidate panel over a parameter rectangle. `state` records what the cell learns: a split it needs, and the direction its width runs.
  type State = { split?: 'u' | 'v'; widthAlongU: boolean };
  const make = (uv: UV, state: State): Piece => {
    const [a, b, c, d] = uv, corners: Corners = [at(a, b), at(c, b), at(c, d), at(a, d)];
    const classes = [0, 0.5, 1].flatMap(i => [0, 0.5, 1].map(j => api.curvature(s, a + (c - a) * i, b + (d - b) * j).class));
    if (classes.every(k => k === 'flat')) {
      const p = flatPattern(corners);
      return { kind: 'flat', corners, uv, developed: developed(p, fit.joint_m), area_m2: p.area_m2 };
    }
    const grid = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => at(a + (c - a) * i / 4, b + (d - b) * j / 4)));
    if (!classes.includes('double')) {
      const acrossU = cylinder(corners, grid[2]![0]!, grid, uv, fit);
      const acrossV = cylinder([corners[0], corners[3], corners[2], corners[1]], grid[0]![2]!, grid, uv, fit);
      const fitted = acrossU && (!acrossV || acrossU.error_m <= acrossV.error_m) ? acrossU : acrossV;
      if (fitted && fitted.error_m <= tolerance_m / 2) { state.widthAlongU = fitted === acrossU; return fitted.piece; }
      state.split = fitted === acrossV ? 'v' : 'u';
      // A temporary size bound is used only to select subdivision; it is never returned.
    } else {
      // A forming grid represents triangles, not the exact spline between samples.
      // Check each triangle's centroid and shared diagonal against the surface;
      // refining the cell retains the required 5x5 grid and reduces chord error.
      let error_m = 0;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const a0 = grid[i]![j]!, b0 = grid[i + 1]![j]!, c0 = grid[i + 1]![j + 1]!, d0 = grid[i]![j + 1]!;
        for (const [x, y, sample] of [
          [0.5, 0.5, a0.map((v, k) => (v + c0[k]!) / 2)],
          [2 / 3, 1 / 3, a0.map((v, k) => (v + b0[k]! + c0[k]!) / 3)],
          [1 / 3, 2 / 3, a0.map((v, k) => (v + c0[k]! + d0[k]!) / 3)],
        ] as [number, number, Point3][]) {
          const u = a + (c - a) * (i + x) / 4, v = b + (d - b) * (j + y) / 4;
          // Normal departure measures the skin approximation; tangential motion
          // caused by nonuniform parameters is not a surface deviation.
          error_m = Math.max(error_m, Math.abs(dot(sub(sample, at(u, v)), api.normal(s, u, v))));
        }
      }
      if (error_m > tolerance_m) state.split = 'u';
    }
    const p = gridPattern(grid);
    return { kind: 'double', grid, uv, developed: developed(p, fit.joint_m), area_m2: p.area_m2 };
  };
  const pieces: Piece[] = [];
  function cell(uv: UV, depth = 0): void {
    const [u0, v0, u1, v1] = uv, state: State = { widthAlongU: true };
    const fitted = fitCell(uv, fit, uv => make(uv, state), () => state.widthAlongU, cuts), split = state.split;
    if (split) {
      if (depth >= 12) throw new Error('panels.surface: patch has no panel fit within tolerance; use a ruled surface or smaller panel bounds');
      const stations = cuts(uv, split !== 'v' ? 2 : 1, split !== 'u' ? 2 : 1);
      if (split === 'u') { cell([u0, v0, stations[0][1]!, v1], depth + 1); cell([stations[0][1]!, v0, u1, v1], depth + 1); }
      else { cell([u0, v0, u1, stations[1][1]!], depth + 1); cell([u0, stations[1][1]!, u1, v1], depth + 1); }
      return;
    }
    checkCount(pieces.length + fitted.length); pieces.push(...fitted);
  }
  // Each cell is laid on its own, and the layout is then made conforming (no panel ends part way along another's border) in two ways:
  // by cutting through every panel a neighbour's end point falls inside, or by first bringing every cell of a bay column (or row) to the
  // most strips any of them needs, cut at the same parameters; the layout with fewer panels is kept.
  const cells = intervals(uc).flatMap(([u0, u1], c) => intervals(vc).map(([v0, v1], r) => {
    const start = pieces.length; cell([u0, v0, u1, v1]);
    const mine = pieces.splice(start), strips = (k: number) => distinctCount(mine.map(p => (p as { uv: UV }).uv[k]!));
    return { c, r, uv: [u0, v0, u1, v1] as UV, mine, nu: strips(0), nv: strips(1) };
  }));
  const colN = new Map<number, number>(), rowM = new Map<number, number>();
  for (const e of cells) { colN.set(e.c, Math.max(colN.get(e.c) ?? 1, e.nu)); rowM.set(e.r, Math.max(rowM.get(e.r) ?? 1, e.nv)); }
  const fits = (p: Piece) => p.developed.width_m <= fit.width_m * (1 + 1e-9) && p.developed.length_m <= fit.length_m * (1 + 1e-9) && p.developed.width_m > 0 && p.developed.length_m > 0 && p.area_m2 > 0;
  const own: Piece[] = [], even: Piece[] = [];
  for (const e of cells) {
    own.push(...e.mine);
    const nu = colN.get(e.c)!, nv = rowM.get(e.r)!;
    if (e.nu < nu || e.nv < nv) {
      const [su, sv] = cuts(e.uv, nu, nv), state: State = { widthAlongU: true }, again: Piece[] = [];
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) again.push(make([su[i]!, sv[j]!, su[i + 1]!, sv[j + 1]!], state));
      if (!state.split && again.every(fits)) { even.push(...again); continue; }
    }
    even.push(...e.mine);
  }
  const remake = (uv: UV) => make(uv, { widthAlongU: true }), attempt = (list: Piece[]) => { try { return conform(list, remake); } catch (error) { return error as Error; } };
  const cut = attempt(own), levelled = even.every((p, i) => p === own[i]) ? cut : attempt(even);
  if (cut instanceof Error && levelled instanceof Error) throw cut;
  if (cut instanceof Error) return levelled as Piece[];
  return levelled instanceof Error || cut.length <= levelled.length ? cut : levelled;
}
