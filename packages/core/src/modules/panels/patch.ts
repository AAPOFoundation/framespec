import type { Bays, Corners, Dependencies, Fit, Piece, Point3, Surface, UV } from './types.ts';
import { checkCount, fitCell, intervals, JointConsumed } from './divide.ts';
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

/** Which of a forming grid's samples `deviation` reads: each cell's two triangle centroids and the midpoint of their shared diagonal; its four edge midpoints; its bilinear centre. */
export type Samples = { triangles?: boolean; edges?: boolean; centre?: boolean };
/**
 * How far a forming grid stands off the surface at the samples asked for, as the normal component of the sample's departure at its parameter midpoint: that measures the skin
 * approximation, not tangential motion caused by nonuniform parameters, and agrees with the judge's closest-point distance to 0.1 mm (fix18.test.ts).
 */
export function deviation(grid: Point3[][], uv: UV, at: (u: number, v: number) => Point3, normal: (u: number, v: number) => Point3, samples: Samples): number {
  const [a, b, c, d] = uv, n = grid.length - 1, m = grid[0]!.length - 1;
  const mean = (...ps: Point3[]) => ps[0]!.map((_, k) => ps.reduce((sum, p) => sum + p[k]!, 0) / ps.length) as Point3;
  let error_m = 0;
  // `x` and `y` count cells along u and v from the panel's first corner; the sample is read at the parameter point they name.
  const read = (x: number, y: number, sample: Point3) => {
    const u = a + (c - a) * x / n, v = b + (d - b) * y / m;
    error_m = Math.max(error_m, Math.abs(dot(sub(sample, at(u, v)), normal(u, v))));
  };
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const a0 = grid[i]![j]!, b0 = grid[i + 1]![j]!, c0 = grid[i + 1]![j + 1]!, d0 = grid[i]![j + 1]!;
    if (samples.triangles) {
      read(i + 0.5, j + 0.5, mean(a0, c0));
      read(i + 2 / 3, j + 1 / 3, mean(a0, b0, c0));
      read(i + 1 / 3, j + 2 / 3, mean(a0, c0, d0));
    }
    if (samples.centre) read(i + 0.5, j + 0.5, mean(a0, b0, c0, d0));
  }
  // Each edge of the grid once: the midpoints of the edges along u (a row j of the grid) and along v (a column i).
  if (samples.edges) {
    for (let j = 0; j <= m; j++) for (let i = 0; i < n; i++) read(i + 0.5, j, mean(grid[i]![j]!, grid[i + 1]![j]!));
    for (let i = 0; i <= n; i++) for (let j = 0; j < m; j++) read(i, j + 0.5, mean(grid[i]![j]!, grid[i]![j + 1]!));
  }
  return error_m;
}
/**
 * The figure a double-curved panel of the layout is held to (fs-fix18, review s14 finding 2): what the judge's `panel-surface-deviation` reads of it (every cell of the grid as a
 * bilinear sheet, at its edge midpoints and its centre; its corners lie on the surface) and the triangle samples the forming grid has always been held to. Before, a cell's edge
 * midpoints were read only in a bay laid again along v, so a panel that sags along its edges passed.
 */
export const gridDeviation = (grid: Point3[][], uv: UV, at: (u: number, v: number) => Point3, normal: (u: number, v: number) => Point3): number =>
  deviation(grid, uv, at, normal, { triangles: true, edges: true, centre: true });

/**
 * A patch cell that splitting cannot bring within the surface tolerance. A double-curved cell is halved along u only, so a residual that comes
 * from the cell's extent along v never shrinks: the strips narrow until the joint consumes them or twelve splits are spent. A cell that is not
 * double-curved is halved along whichever direction its best cylinder fit calls for, u or v. `what` names the cell, the splits it was given
 * along each direction and the figures; module.ts adds a remedy it has re-run.
 */
export class TolerancePanel extends Error {
  what: string;
  constructor(what: string) { super(`panels.max_width_m: ${what}`); this.what = what; }
}
const depthLimit = 12, mm = (m: number, digits = 1) => Number((m * 1000).toFixed(digits)), figure = (m: number) => Number((m * 1000).toPrecision(6));
/** A bay laid again along v whose panels have a corner off every frame line: no retried layout is returned, the refusal it would replace stands (module.ts layout). */
export class Unsupported extends Error {}
/** What a call that may lay a bay again along v hands patchPanels: it records the refusal that bay first ended in, and the index of each panel of a bay laid again. */
export type Retry = { refusal?: TolerancePanel; retried: number[] };
/**
 * `retry` (fs-fix17, owner delegation of 16 Nov 2026): when given, a bay cell that today ends the call in a refusal is laid again with its double-curved cells halved along their
 * longer side, v as well as u. The refusal the first bay ended in (the one a call without `retry` throws) is kept in `retry.refusal`, and the index of each panel of a bay laid again
 * is pushed to `retry.retried`. The second layout is kept only when every panel of such a bay is carried: all four corners on a rib station or a purlin station of the bays (the
 * judge's `panel-support` reads the same), else this throws `Unsupported`. A bay that builds with the halving along u alone is laid exactly as before, so no layout that builds today changes.
 * fs-fix18: a double-curved panel that stands, in any bay, is held to what the judge reads of it (`deviation`: edge midpoints and bilinear centres), so a bay whose panels sag along their
 * edges is split whether or not it was laid again; a bay whose panels all read within the tolerance is laid as it was.
 */
export function patchPanels(s: Extract<Surface, { kind: 'patch' }>, bays: Bays, fit: Fit, deps: Dependencies, tolerance_m: number, retry?: Retry): Piece[] {
  const api = deps.surface, at = (u: number, v: number) => api.point(s, u, v);
  const upath = api.isoLine(s, 'u', 0.5, 1025), vpath = api.isoLine(s, 'v', 0.5, 1025);
  const nu = bays?.u_bays ?? Math.max(1, Math.ceil(along(upath) / (bays?.rib_spacing_m ?? fit.width_m + fit.joint_m) - 1e-9));
  const nv = bays?.v_bays ?? Math.max(1, Math.ceil(along(vpath) / (bays?.purlin_spacing_m ?? fit.length_m + fit.joint_m) - 1e-9));
  checkCount(nu * nv);
  const uc = bays?.u_stations ?? deps.curve.equalCuts(upath, nu), vc = bays?.v_stations ?? deps.curve.equalCuts(vpath, nv);
  const cuts = (uv: UV, n: number, m: number): [number[], number[]] => {
    const path = (dir: number) => Array.from({ length: 129 }, (_, i) => dir === 0 ?
      at(uv[0] + (uv[2] - uv[0]) * i / 128, (uv[1] + uv[3]) / 2) :
      at((uv[0] + uv[2]) / 2, uv[1] + (uv[3] - uv[1]) * i / 128));
    return [n === 1 ? [uv[0], uv[2]] : deps.curve.equalCuts(path(0), n).map(t => uv[0] + t * (uv[2] - uv[0])),
      m === 1 ? [uv[1], uv[3]] : deps.curve.equalCuts(path(1), m).map(t => uv[1] + t * (uv[3] - uv[1]))];
  };
  // One candidate panel over a parameter rectangle. `state` records what the cell learns: a split it needs, and the direction its width runs.
  type State = { split?: 'u' | 'v'; widthAlongU: boolean; error_m?: number; limit_m?: number; prior?: { error_m: number; limit_m: number } };
  // The candidate nearest to failing its test: the largest error against the limit it is held to.
  const note = (state: State, error_m: number, limit_m: number) => { if (state.error_m === undefined || error_m / limit_m > state.error_m / state.limit_m!) { state.error_m = error_m; state.limit_m = limit_m; } };
  // True while one bay is being laid again with the halving along v allowed (`retry`): a double-curved cell then splits along its longer side.
  let alongV = false;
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
      if (fitted) note(state, fitted.error_m, tolerance_m / 2);
      state.split = fitted === acrossV ? 'v' : 'u';
      // A temporary size bound is used only to select subdivision; it is never returned.
    } else {
      // A forming grid represents triangles, not the exact spline between samples. Check each triangle's centroid and shared diagonal against the surface;
      // refining the cell retains the required 5x5 grid and reduces chord error. A bay laid again along v (fs-fix17) is also held to its cell edges' midpoints
      // here, for every candidate; a panel that stands is held to them in `cell` below, whatever layout it is in (fs-fix18).
      const error_m = deviation(grid, uv, at, (u, v) => api.normal(s, u, v), { triangles: true, edges: alongV });
      note(state, error_m, tolerance_m);
      const p = gridPattern(grid);
      if (error_m > tolerance_m) state.split = alongV && p.length_m > p.width_m ? 'v' : 'u';
      return { kind: 'double', grid, uv, developed: developed(p, fit.joint_m), area_m2: p.area_m2 };
    }
    const p = gridPattern(grid);
    return { kind: 'double', grid, uv, developed: developed(p, fit.joint_m), area_m2: p.area_m2 };
  };
  const pieces: Piece[] = [];
  // A panel is carried when each of its four corners lies on a rib station (its u) or a purlin station (its v); a corner inside the bay lies on neither.
  const on = (x: number, stations: number[]) => stations.some(t => Math.abs(t - x) < 1e-9);
  const carried = (p: Piece) => { const uv = (p as { uv?: UV }).uv; return !!uv && [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]].every(([x, y]) => on(x!, uc) || on(y!, vc)); };
  type Bay = { iu: number; nu: number; iv: number; nv: number; uv: UV };
  type Along = { u: number; v: number };
  /** `cause` is what stopped the splitting: the joint consuming the strip, or the twelve splits allowed being spent. */
  const refuse = (uv: UV, along: Along, state: State, bay: Bay, cause: 'joint' | 'splits'): never => {
    const size = (r: UV) => [distance(at(r[0], r[1]), at(r[2], r[1])), distance(at(r[0], r[1]), at(r[0], r[3]))] as const;
    // The figure that forced the split: the worse, against its own limit, of this cell's candidates and the cell it was halved from.
    const own = state.error_m === undefined ? undefined : { error_m: state.error_m, limit_m: state.limit_m! }, prior = state.prior;
    const worst = own && (!prior || own.error_m / own.limit_m >= prior.error_m / prior.limit_m) ? own : prior ?? { error_m: 0, limit_m: tolerance_m };
    const [bu, bv] = size(bay.uv), narrow = Math.min(...size(uv));
    // The splits the cell was actually given, along each direction (a double-curved cell is split along u alone, so its v extent stays whole).
    const halved = along.u && along.v ? `${along.u} times along u and ${along.v} along v` : along.v ? `${along.v} times along v, never along u` : `${along.u} times along u, never along v`;
    // A joint figure only where the joint is what consumed the strip; otherwise the splits ran out first.
    const why = cause === 'joint' && fit.joint_m > 0 ? `the ${mm(narrow)} mm strip is under the ${mm(fit.joint_m)} mm joint` : `the ${mm(narrow)} mm strip is where the ${depthLimit} halvings allowed end`;
    throw new TolerancePanel(`cell u ${bay.iu + 1} of ${bay.nu}, v ${bay.iv + 1} of ${bay.nv} (${Number(bu.toFixed(2))} x ${Number(bv.toFixed(2))} m): halved ${halved}, it leaves ` +
      `${figure(worst.error_m)} mm off the surface against ${figure(worst.limit_m)} mm; ${why}`);
  };
  function cell(uv: UV, bay: Bay, along: Along = { u: 0, v: 0 }, prior?: State['prior']): void {
    const [u0, v0, u1, v1] = uv, state: State = { widthAlongU: true, prior }, depth = along.u + along.v;
    let fitted: Piece[];
    try { fitted = fitCell(uv, fit, uv => make(uv, state), () => state.widthAlongU, cuts); }
    catch (error) { if (error instanceof JointConsumed && (depth > 0 || state.split)) refuse(uv, along, state, bay, 'joint'); throw error; }
    // The panels that stand are held to `gridDeviation`, what the judge reads of them (fs-fix18, review s14 finding 2): their edge midpoints and bilinear centres, in every bay
    // and not only in one laid again along v. The candidates that were tried and dropped for their size are not, so a layout whose panels all meet the tolerance is laid as before.
    if (!state.split) {
      let worst = 0;
      for (const piece of fitted) if (piece.kind === 'double') {
        const error_m = gridDeviation(piece.grid, piece.uv, at, (u, v) => api.normal(s, u, v));
        if (error_m > tolerance_m && error_m > worst) {
          worst = error_m; note(state, error_m, tolerance_m);
          const p = gridPattern(piece.grid); state.split = alongV && p.length_m > p.width_m ? 'v' : 'u';
        }
      }
    }
    const split = state.split;
    if (split) {
      if (depth >= depthLimit) refuse(uv, along, state, bay, 'splits');
      const stations = cuts(uv, split !== 'v' ? 2 : 1, split !== 'u' ? 2 : 1), next = { error_m: state.error_m ?? 0, limit_m: state.limit_m ?? tolerance_m };
      if (split === 'u') { const a = { u: along.u + 1, v: along.v }; cell([u0, v0, stations[0][1]!, v1], bay, a, next); cell([stations[0][1]!, v0, u1, v1], bay, a, next); }
      else { const a = { u: along.u, v: along.v + 1 }; cell([u0, v0, u1, stations[1][1]!], bay, a, next); cell([u0, stations[1][1]!, u1, v1], bay, a, next); }
      return;
    }
    // A bay laid again along v stops at its first panel that is not carried: its layout is refused whatever the rest of the bay holds (module.ts layout).
    if (alongV && !fitted.every(carried)) throw new Unsupported('a retried panel has a corner off the frame lines');
    checkCount(pieces.length + fitted.length); pieces.push(...fitted);
  }
  // Each cell is laid on its own, with one strip count per cell. A neighbouring cell with a different count leaves a T-junction, which the judge
  // measures stretch by stretch; every cell edge is a shared bay station, so no interior border length faces no neighbour.
  const us = intervals(uc), vs = intervals(vc);
  us.forEach(([u0, u1], iu) => vs.forEach(([v0, v1], iv) => {
    const bay: Bay = { iu, nu: us.length, iv, nv: vs.length, uv: [u0, v0, u1, v1] }, kept = pieces.length;
    try { cell([u0, v0, u1, v1], bay); } catch (refusal) {
      if (!retry || !(refusal instanceof TolerancePanel)) throw refusal;
      // This bay ends the call in a refusal: lay it again, halving along v as well. Whatever that layout meets (module.ts layout) decides which refusal stands: the first, kept here.
      retry.refusal ??= refusal;
      pieces.length = kept; alongV = true;
      try { cell([u0, v0, u1, v1], bay); } finally { alongV = false; }
      for (let i = kept; i < pieces.length; i++) retry.retried.push(i);
    }
  }));
  return pieces;
}
