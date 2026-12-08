import type { DesignDoc, Panel, Point3 } from '../../model.ts';

export const ISF_CELL = {
  id: 'roboforming-class-2026', verified: false,
  source: 'public RoboForming-class ISF envelope reference (unverified placeholder)',
  cell_envelope_m: [3.7, 1.5, 1.27] as const,
  clamping_border_m: 0.127, skirt_run_m: 0.08, max_wall_angle_deg: 60,
  max_sheet_thickness_mm: 6.35, min_final_thickness_ratio: 0.5,
};
const add = (a: Point3, b: Point3): Point3 => a.map((x, i) => x + b[i]!) as Point3;
const sub = (a: Point3, b: Point3): Point3 => a.map((x, i) => x - b[i]!) as Point3;
const scale = (a: Point3, t: number): Point3 => a.map(x => x * t) as Point3;
const dot = (a: Point3, b: Point3): number => a.reduce((s, x, i) => s + x * b[i]!, 0);
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Point3): Point3 => {
  const length = Math.hypot(...a);
  if (!(length > 1e-12)) throw new Error('isf: degenerate surface frame; supply a non-degenerate panel');
  return scale(a, 1 / length);
};
const mix = (a: Point3, b: Point3, t: number): Point3 => add(scale(a, 1 - t), scale(b, t));
const clamp = (x: number) => Math.max(-1, Math.min(1, x));
const lattice = (at: (u: number, v: number) => Point3): Point3[][] =>
  Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => at(i / 4, j / 4)));

/** A circle through three ordered points, preserving major arcs as well as minor arcs. */
function arc(a: Point3, mid: Point3, b: Point3) {
  const ab = sub(b, a), am = sub(mid, a), n = cross(ab, am), n2 = dot(n, n);
  if (n2 < 1e-24) throw new Error('isf: collinear circular arc; provide a curved arc_mid or use a flat panel');
  const centre = add(a, scale(add(scale(cross(am, n), dot(ab, ab)), scale(cross(n, ab), dot(am, am))), 1 / (2 * n2)));
  const x = sub(a, centre), y = scale(unit(cross(unit(n), x)), Math.hypot(...x));
  const angle = (p: Point3) => { const d = sub(p, centre); return (Math.atan2(dot(d, y), dot(d, x)) + 2 * Math.PI) % (2 * Math.PI); };
  let sweep = angle(b);
  if (angle(mid) > sweep) sweep -= 2 * Math.PI;
  return (t: number): Point3 => t === 0 ? a : t === 1 ? b : add(centre, add(scale(x, Math.cos(t * sweep)), scale(y, Math.sin(t * sweep))));
}

function cylinder(panel: Extract<Panel, { kind: 'cylinder' }>): Point3[][] {
  const [a, b, c, d] = panel.corners as [Point3, Point3, Point3, Point3];
  let mid = panel.arc_mid;
  if (!mid) {
    const chord = sub(b, a), half = Math.hypot(...chord) / 2, radius = panel.radius_m;
    if (!(radius > 0) || radius < half - 1e-9) throw new Error('isf: cylinder radius is smaller than half its chord; correct radius_m');
    // Missing arc_mid leaves the bulge side ambiguous. Use the minor arc on +chord cross ruling.
    const sag = half * half / (radius + Math.sqrt(Math.max(0, radius * radius - half * half)));
    mid = add(mix(a, b, 0.5), scale(unit(cross(chord, sub(d, a))), sag));
  }
  const at = arc(a, mid, b);
  return lattice((u, v) => add(at(u), scale(mix(sub(d, a), sub(c, b), u), v)));
}

function cone(panel: Extract<Panel, { kind: 'cone' }>): Point3[][] {
  let [a, b, c, d] = panel.corners as [Point3, Point3, Point3, Point3];
  const reversed = Math.hypot(...sub(b, a)) < Math.hypot(...sub(c, d));
  if (reversed) [a, b, c, d] = [d, c, b, a];
  const { outer_radius_m: outer, inner_radius_m: inner, angle_deg } = panel.sector;
  if (!(outer > inner && inner >= 0 && angle_deg > 0)) throw new Error('isf: invalid cone sector; correct its radii and angle_deg');
  const apex = add(a, scale(sub(d, a), outer / (outer - inner))), ra = sub(a, apex), rb = sub(b, apex);
  const length = Math.hypot(...ra), phi = angle_deg * Math.PI / 180, chord = Math.hypot(...sub(b, a));
  // chord/(slant*developed angle) = sinc(azimuth/2). Repository cone strips are minor arcs.
  const ratio = chord / (length * phi);
  if (!(ratio > 0 && ratio < 1 + 1e-8)) throw new Error('isf: cone corners disagree with sector; correct the conical strip');
  let lo = phi, hi = Math.PI;
  for (let i = 0; i < 64; i++) { const t = (lo + hi) / 2; if (Math.sin(t / 2) / (t / 2) > ratio) lo = t; else hi = t; }
  const sweep = (lo + hi) / 2, sinAlpha = Math.min(1, phi / sweep), cosAlpha = Math.sqrt(1 - sinAlpha * sinAlpha);
  const bisector = unit(add(unit(ra), unit(rb))), transverse = unit(cross(ra, rb));
  const along = Math.min(1, cosAlpha / dot(unit(ra), bisector)), side = Math.sqrt(1 - along * along);
  const axes = [add(scale(bisector, along), scale(transverse, side)), sub(scale(bisector, along), scale(transverse, side))];
  // Two mirror cones fit the same corners/sector; choose the axis most parallel to world Z (repository revolve convention).
  const axis = Math.abs(axes[0]![2]) >= Math.abs(axes[1]![2]) ? axes[0]! : axes[1]!;
  const centre = add(apex, scale(axis, dot(ra, axis))), x = sub(a, centre), y = cross(axis, x);
  const signed = Math.atan2(dot(sub(b, centre), y), dot(sub(b, centre), x));
  const outerAt = (u: number): Point3 => u === 0 ? a : u === 1 ? b : add(centre, add(scale(x, Math.cos(u * signed)), scale(y, Math.sin(u * signed))));
  return lattice((u, v) => {
    const t = reversed ? 1 - v : v;
    return mix(outerAt(u), add(apex, scale(sub(outerAt(u), apex), inner / outer)), t);
  });
}

export function panelGrid(panel: Panel): Point3[][] {
  let grid: Point3[][];
  if (panel.kind === 'double') grid = panel.grid;
  else if (panel.kind === 'cylinder') grid = cylinder(panel);
  else if (panel.kind === 'cone') grid = cone(panel);
  else {
    const [a, b, c, d] = panel.corners as [Point3, Point3, Point3, Point3];
    grid = lattice((u, v) => mix(mix(a, b, u), mix(d, c, u), v));
  }
  if (grid.length !== 5 || grid.some(row => row.length !== 5 || row.some(p => p.length !== 3 || !p.every(Number.isFinite)))) {
    throw new Error(`isf: panel ${panel.id} requires a finite 5x5 point lattice; correct its geometry`);
  }
  return grid;
}

export type FormingFrame = { origin: Point3; uAxis: Point3; vAxis: Point3; nAxis: Point3 };
function triangles(grid: Point3[][]): Point3[] {
  const normals: Point3[] = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const a = grid[i]![j]!, b = grid[i + 1]![j]!, c = grid[i + 1]![j + 1]!, d = grid[i]![j + 1]!;
    normals.push(cross(sub(b, a), sub(c, a)), cross(sub(c, a), sub(d, a)));
  }
  return normals;
}
function forming(grid: Point3[][]): { frame: FormingFrame; grid_m: Point3[][] } {
  const normals = triangles(grid), quads: Point3[] = [];
  for (let i = 0; i < normals.length; i += 2) {
    const n = add(normals[i]!, normals[i + 1]!);
    if (Math.hypot(...n) > 1e-12) quads.push(unit(n));
  }
  // Parameter winding is consistent; never flip individual normals, which would conceal undercuts.
  const nAxis = unit(quads.reduce(add, [0, 0, 0])), points = grid.flat();
  const centre = scale(points.reduce(add, [0, 0, 0]), 1 / 25);
  const seed: Point3 = Math.abs(nAxis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const ex = unit(sub(seed, scale(nAxis, dot(seed, nAxis)))), ey = cross(nAxis, ex);
  const projected = points.map(p => [dot(sub(p, centre), ex), dot(sub(p, centre), ey)]);
  const xx = projected.reduce((s, p) => s + p[0]! ** 2, 0), yy = projected.reduce((s, p) => s + p[1]! ** 2, 0);
  const xy = projected.reduce((s, p) => s + p[0]! * p[1]!, 0), angle = Math.atan2(2 * xy, xx - yy) / 2;
  let uAxis = add(scale(ex, Math.cos(angle)), scale(ey, Math.sin(angle))), vAxis = cross(nAxis, uAxis);
  const bounds = (axis: Point3) => { const values = points.map(p => dot(sub(p, centre), axis)); return [Math.min(...values), Math.max(...values)] as const; };
  let x = bounds(uAxis), y = bounds(vAxis);
  if (y[1] - y[0] > x[1] - x[0]) { uAxis = vAxis; vAxis = cross(nAxis, uAxis); x = bounds(uAxis); y = bounds(vAxis); }
  const z = bounds(nAxis), origin = add(centre, add(scale(uAxis, (x[0] + x[1]) / 2), add(scale(vAxis, (y[0] + y[1]) / 2), scale(nAxis, z[0]))));
  return { frame: { origin, uAxis, vAxis, nAxis }, grid_m: grid.map(row => row.map(p => {
    const q = sub(p, origin); return [dot(q, uAxis), dot(q, vAxis), Math.max(0, dot(q, nAxis))] as Point3;
  })) };
}

/** Clamped cubic Cox-de Boor basis, including the exact right endpoint. */
export function isfBasis(t: number): number[] {
  if (t === 1) return [0, 0, 0, 0, 1];
  const knots = [0, 0, 0, 0, 0.5, 1, 1, 1, 1];
  let values = knots.slice(0, -1).map((k, i) => +(t >= k && t < knots[i + 1]!));
  for (let degree = 1; degree <= 3; degree++) values = values.slice(0, -1).map((_, i) => {
    const a = knots[i + degree]! - knots[i]!, b = knots[i + degree + 1]! - knots[i + 1]!;
    return (a ? (t - knots[i]!) / a * values[i]! : 0) + (b ? (knots[i + degree + 1]! - t) / b * values[i + 1]! : 0);
  });
  return values;
}
function solve(values: Point3[]): Point3[] {
  const a = values.map((p, i) => [...isfBasis(i / 4), ...p]);
  for (let i = 0; i < 5; i++) {
    let pivot = i;
    for (let j = i + 1; j < 5; j++) if (Math.abs(a[j]![i]!) > Math.abs(a[pivot]![i]!)) pivot = j;
    [a[i], a[pivot]] = [a[pivot]!, a[i]!];
    const divisor = a[i]![i]!; a[i] = a[i]!.map(x => x / divisor);
    for (let j = 0; j < 5; j++) if (j !== i) { const factor = a[j]![i]!; a[j] = a[j]!.map((x, k) => x - factor * a[i]![k]!); }
  }
  return a.map(row => row.slice(5) as Point3);
}
function fit(grid: Point3[][]): Point3[][] {
  const alongV = grid.map(row => solve(row.map(p => scale(p, 1000))));
  const columns = Array.from({ length: 5 }, (_, j) => solve(alongV.map(row => row[j]!)));
  return lattice((u, v) => columns[v * 4]![u * 4]!);
}

export type IsfPanel = {
  id: string; type: string; thickness_mm: number; frame: FormingFrame; grid_m: Point3[][]; control_mm: Point3[][];
  max_wall_angle_deg: number; min_thickness_mm: number; forming_depth_m: number; part_bbox_m: Point3; blank_with_skirt_m: [number, number];
  undercut: boolean; thickness_ok: boolean; wall_angle_ok: boolean; thinning_ok: boolean; envelope_ok: boolean; pass: boolean; issues: string[]; fix: string | null;
};
export type IsfSummary = {
  cell: string; pass: boolean; total_panels: number; passed: number; failed: number; unique_types: number;
  worst_wall_angle_deg: number; min_thickness_mm: number; max_depth_m: number; worst_panel: string | null; fix: string | null;
};
function edgeNormals(grid: Point3[][]): Point3[] {
  const normals: Point3[] = [];
  const d1 = (a: Point3, b: Point3, c: Point3): Point3 => add(scale(a, -3), add(scale(b, 4), scale(c, -1)));
  const du = (i: number, j: number) => i === 0 ? d1(grid[0]![j]!, grid[1]![j]!, grid[2]![j]!)
    : i === 4 ? scale(d1(grid[4]![j]!, grid[3]![j]!, grid[2]![j]!), -1) : sub(grid[i + 1]![j]!, grid[i - 1]![j]!);
  const dv = (i: number, j: number) => j === 0 ? d1(grid[i]![0]!, grid[i]![1]!, grid[i]![2]!)
    : j === 4 ? scale(d1(grid[i]![4]!, grid[i]![3]!, grid[i]![2]!), -1) : sub(grid[i]![j + 1]!, grid[i]![j - 1]!);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) if (i === 0 || i === 4 || j === 0 || j === 4) {
    normals.push(cross(du(i, j), dv(i, j)));
  }
  return normals;
}
function analyse(panel: Panel, thickness_mm: number): IsfPanel {
  const { frame, grid_m } = forming(panelGrid(panel));
  let max_wall_angle_deg = 0, undercut = false;
  for (const normal of [...triangles(grid_m), ...edgeNormals(grid_m)]) {
    if (Math.hypot(...normal) <= 1e-12) continue;
    const cosine = clamp(unit(normal)[2]);
    undercut ||= cosine <= 1e-6;
    max_wall_angle_deg = Math.max(max_wall_angle_deg, Math.acos(cosine > 1 - 1e-14 ? 1 : cosine) * 180 / Math.PI);
  }
  const spans = [0, 1, 2].map(k => { const values = grid_m.flat().map(p => p[k]!); return Math.max(...values) - Math.min(...values); }) as Point3;
  const forming_depth_m = spans[2], min_thickness_mm = thickness_mm * Math.cos(Math.min(90, max_wall_angle_deg) * Math.PI / 180);
  const margin = 2 * (ISF_CELL.clamping_border_m + ISF_CELL.skirt_run_m);
  const blank_with_skirt_m: [number, number] = [Math.max(spans[0], spans[1]) + margin, Math.min(spans[0], spans[1]) + margin];
  const thickness_ok = thickness_mm <= ISF_CELL.max_sheet_thickness_mm;
  const wall_angle_ok = !undercut && max_wall_angle_deg <= ISF_CELL.max_wall_angle_deg + 1e-6;
  const thinning_ok = min_thickness_mm / thickness_mm >= ISF_CELL.min_final_thickness_ratio - 1e-6;
  const envelope_ok = [...blank_with_skirt_m, forming_depth_m].every((x, i) => x <= ISF_CELL.cell_envelope_m[i]! + 1e-6);
  const issues: string[] = [], show = (x: number) => Number(x.toFixed(6));
  if (!thickness_ok) issues.push(`sheet thickness ${show(thickness_mm)} mm > limit ${ISF_CELL.max_sheet_thickness_mm} mm; choose thinner stock`);
  if (!wall_angle_ok) issues.push(`max wall angle ${show(max_wall_angle_deg)} deg; limit ${ISF_CELL.max_wall_angle_deg} deg; ` +
    `${undercut ? 'undercut dot <= 0.000001; ' : ''}reduce panels.max_width_m / panels.max_length_m or flatten the surface to remove steep walls and undercuts`);
  if (!thinning_ok) issues.push(`min thickness ${show(min_thickness_mm)} mm; ratio ${show(min_thickness_mm / thickness_mm)} < ` +
    `limit ${ISF_CELL.min_final_thickness_ratio}; reduce panels.max_width_m / panels.max_length_m to reduce max wall angle`);
  if (!envelope_ok) issues.push(`blank with skirt ${blank_with_skirt_m.map(show).join(' x ')} m; depth ${show(forming_depth_m)} m; ` +
    `cell limits ${ISF_CELL.cell_envelope_m.join(' x ')} m; reduce panels.max_width_m / panels.max_length_m or reduce forming depth`);
  return { id: panel.id, type: panel.type, thickness_mm, frame, grid_m, control_mm: fit(grid_m), max_wall_angle_deg, min_thickness_mm,
    forming_depth_m, part_bbox_m: spans, blank_with_skirt_m, undercut, thickness_ok, wall_angle_ok, thinning_ok, envelope_ok,
    pass: thickness_ok && wall_angle_ok && thinning_ok && envelope_ok, issues, fix: issues.length ? issues.join('; ') : null };
}
export function isfAnalysis(doc: DesignDoc, thickness_mm?: number) {
  thickness_mm ??= Number(/-(\d+(?:\.\d+)?)-\d+(?:\.\d+)?x\d+(?:\.\d+)?$/i.exec(doc.panels.sheet)?.[1] ?? 3);
  if (!Number.isFinite(thickness_mm) || thickness_mm <= 0) throw new Error('isf: thickness_mm must be positive and finite; choose valid stock');
  const panels = [...doc.panels.items].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(p => analyse(p, thickness_mm));
  const groups = new Map<string, IsfPanel[]>();
  for (const panel of panels) { if (!groups.has(panel.type)) groups.set(panel.type, []); groups.get(panel.type)!.push(panel); }
  const types = [...groups.keys()].sort().map(type => {
    const rows = groups.get(type)!, issues = [...new Set(rows.flatMap(p => p.issues))];
    return { type, count: rows.length, pass: rows.every(p => p.pass), representative: rows[0]!,
      max_wall_angle_deg: Math.max(...rows.map(p => p.max_wall_angle_deg)), min_thickness_mm: Math.min(...rows.map(p => p.min_thickness_mm)),
      forming_depth_m: Math.max(...rows.map(p => p.forming_depth_m)),
      part_bbox_m: [0, 1, 2].map(i => Math.max(...rows.map(p => p.part_bbox_m[i]!))) as Point3,
      blank_with_skirt_m: [0, 1].map(i => Math.max(...rows.map(p => p.blank_with_skirt_m[i]!))) as [number, number],
      fix: issues.length ? issues.join('; ') : null };
  });
  const severity = (p: IsfPanel) => Math.max(p.thickness_mm / ISF_CELL.max_sheet_thickness_mm, p.max_wall_angle_deg / ISF_CELL.max_wall_angle_deg,
    p.blank_with_skirt_m[0] / ISF_CELL.cell_envelope_m[0], p.blank_with_skirt_m[1] / ISF_CELL.cell_envelope_m[1], p.forming_depth_m / ISF_CELL.cell_envelope_m[2]);
  const worst = [...panels].sort((a, b) => Number(a.pass) - Number(b.pass) || severity(b) - severity(a))[0];
  const passed = panels.filter(p => p.pass).length;
  const summary: IsfSummary = { cell: ISF_CELL.id, pass: passed === panels.length, total_panels: panels.length, passed, failed: panels.length - passed,
    unique_types: types.length, worst_wall_angle_deg: Math.max(0, ...panels.map(p => p.max_wall_angle_deg)),
    min_thickness_mm: panels.length ? Math.min(...panels.map(p => p.min_thickness_mm)) : thickness_mm,
    max_depth_m: Math.max(0, ...panels.map(p => p.forming_depth_m)), worst_panel: worst?.id ?? null, fix: worst?.fix ?? null };
  return { thickness_mm, panels, types, summary };
}
export const isfSummary = (doc: DesignDoc): IsfSummary => isfAnalysis(doc).summary;
