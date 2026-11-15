import type { CatalogApi, Grid, Item, Mould, Point3, Pose, Process, Report, Rigid, SurfaceApi, Unformable } from './types.ts';
import { cross, dot, mul, sub, unit, unplace, gridFit, isSquare } from './linalg.ts';
import { bendStrain, envelopeRatio, flatness, gridBendStrain, gridLattice, plainPiece, strainOf, surfaceCurvature, surfaceLattice } from './measure.ts';
import type { Curvatures } from './measure.ts';
import { greedyCover } from './cover.ts';
import { limitsOf } from './limits.ts';
import type { Envelope, Limits } from './limits.ts';
import { mouldShape, project } from './mould.ts';

const MARGIN = 0.1, round9 = (x: number) => Number(x.toFixed(9));
export type Schedule = { sheet: string; joint_m: number; items: Item[]; moulds?: Mould[] } & Record<string, unknown>;
type Figures = { off: number; wall: number; membrane: number; bend: number };
type Choice = { process: Process; ratio: number; why: string };
const radius = (strain: number, thickness_m: number) => (strain > 0 ? thickness_m / (2 * strain) : Infinity);
/** How far a panel is from being formable by one process (1 or less forms it), and the figure that governs. */
function ratioOf(process: Process, f: Figures, g: Grid, L: Limits, tol_m: number, thickness_m: number): Choice {
  const env = L.envelope[process] as Envelope, box = envelopeRatio(g, env), boxWhy = `box ${box.toFixed(2)} times the ${process} envelope`;
  const parts: [number, string][] = process === 'flat' ? [[f.off / tol_m, `${(f.off * 1000).toFixed(1)} mm off flat against ${tol_m * 1000} mm`]]
    : process === 'cold-bent'
      // The outer face of a cold-bent sheet carries the strain it is stretched by (membrane, |K| r^2 / 6) plus the strain it is bent by
      // (s kappa_max / 2), both read over the whole panel, border included. Their sum is held to the limit.
      ? [[(f.membrane + f.bend) / L.strain[process]!, `outer-fibre strain ${(f.membrane + f.bend).toFixed(4)} (membrane ${f.membrane.toFixed(4)} + bending ${f.bend.toFixed(4)} ` +
        `at radius ${radius(f.bend, thickness_m).toFixed(2)} m) against ${L.strain[process]}`]]
      : [[f.membrane / L.strain[process]!, `strain ${f.membrane.toFixed(4)} against ${L.strain[process]}`],
        ...(process === 'robotic' ? [[f.wall / L.wall_angle_deg, `wall angle ${f.wall.toFixed(1)} against ${L.wall_angle_deg} degrees`] as [number, string]] : [])];
  parts.push([box, boxWhy]);
  const [ratio, why] = parts.reduce((a, b) => (b[0] > a[0] ? b : a));
  return { process, ratio, why };
}
/** The tangent frame of a grid at its middle point: x along u, z the normal. world = R local + o. */
function frameOf(g: Grid): Rigid {
  const m = (g.length - 1) / 2, o = g[m]![m]!, du = sub(g.at(-1)![m]!, g[0]![m]!), dv = sub(g[m]!.at(-1)!, g[m]![0]!), n = unit(cross(du, dv));
  const e1 = unit(sub(du, mul(n, dot(du, n)))), e2 = cross(n, e1);
  return { R: [0, 1, 2].map(k => [e1[k]!, e2[k]!, n[k]!]), t: o };
}
const poseRows = (p: Rigid): Pose => p.R.map((r, i) => [...r.map(round9), round9(p.t[i]!)]) as Pose;
const rigidOf = (rows: Pose): Rigid => ({ R: rows.map(r => r.slice(0, 3)), t: rows.map(r => r[3]) as Point3 });
export type Deps = { surface: SurfaceApi; catalog: CatalogApi };
type UV = [number, number, number, number];
const isUV = (r: unknown): r is UV => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite);
/** A flat, cylinder or cone piece recorded as flat or cold-bent needs no grid: flat by its corners' distance from their plane, cold-bent by the bending strain s / 2R. */
function ratioPlain(p: Item, process: Process, L: Limits, tol_m: number, thickness_m: number): Choice {
  const q = plainPiece(p as { kind: string; corners: Point3[]; radius_m?: number }), env = L.envelope[process] as Envelope;
  const box = Math.max(envelopeRatio(q.box, env), q.sagitta / env.depth_m);
  const strain = bendStrain(thickness_m, q.radius), parts: [number, string][] = process === 'flat' ? [[q.off / tol_m, `${(q.off * 1000).toFixed(1)} mm off flat against ${tol_m * 1000} mm`]]
    : [[strain / L.strain['cold-bent']!, `bending strain ${strain.toFixed(4)} at radius ${q.radius.toFixed(2)} m against ${L.strain['cold-bent']}`]];
  parts.push([box, `box ${box.toFixed(2)} times the ${process} envelope`]);
  const [ratio, why] = parts.reduce((x, y) => (y[0] > x[0] ? y : x));
  return { process, ratio, why };
}
/**
 * Record how every panel is formed, put the moulded double panels on moulds by greedy set cover and measure what the placed moulds make
 * (judge/RATIONALISE-CONTRACT.md). A double panel carries its grid, sampled from the surface at its uv rectangle; a flat piece is flat and a
 * cylinder or cone cold-bent, each recorded without a grid and judged from its corners.
 */
export function rationalise(deps: Deps, input: { surface: unknown; schedule: Schedule; profile: { id: string } & Record<string, unknown> }): { schedule: Schedule; report: Report | null } {
  const { schedule, profile } = input, L = limitsOf(profile);
  if (!L || !schedule.items.length) return { schedule, report: null };
  const tol_m = deps.catalog.limit('cladding.surface_tolerance_m', profile), thickness_m = (deps.catalog.sheet(schedule.sheet)?.thickness_mm ?? 0) / 1000;
  const surface = deps.surface.normalise(input.surface), at = (u: number, v: number) => deps.surface.point(surface, u, v), onPatch = surface.kind === 'patch';
  const doubles = schedule.items.filter(p => p.kind === 'double' && isSquare(p.grid));
  const order = (['flat', 'cold-bent', ...(L.processes.includes('robotic') ? ['robotic'] : []), 'moulded'] as Process[]).filter(p => L.processes.includes(p));
  // 1. The first offered process that forms the panel; otherwise the closest one, so the record states what would be made.
  const chosen = new Map<string, Choice>(), formable = new Set<string>(), membrane = new Map<string, number>();
  const choose = (id: string, all: Choice[]) => { const ok = all.find(c => c.ratio <= 1); chosen.set(id, ok ?? all.reduce((a, b) => (b.ratio <= a.ratio ? b : a))); if (ok) formable.add(id); };
  for (const p of schedule.items) {
    if (doubles.includes(p)) {
      // Curvature over the whole panel, border included, from the design surface at the panel's uv, with the surface's interior knot lines; the
      // membrane rule reads its reach off the surface's L x L lattice there. The grid fit (interior nodes only) and the grid's own cells serve a
      // panel that has no uv on a patch.
      const g = p.grid!, fl = flatness(g), on = onPatch && isUV(p.uv), steps = 4 * (g.length - 1);
      const knots = (count: number) => Array.from({ length: Math.max(0, count - 4) }, (_, k) => (k + 1) / (count - 3));
      const control = (surface as { control?: unknown[][] }).control;
      const over: Curvatures | null = on ? surfaceCurvature((u, v) => deps.surface.curvature(surface, u, v), p.uv as UV, steps,
        control ? { u: knots(control.length), v: knots(control[0]!.length) } : undefined) : null;
      const figures = { off: fl.off, wall: fl.wall, membrane: strainOf(g, over, on ? surfaceLattice(at, p.uv as UV, g.length) : gridLattice(g)), bend: gridBendStrain(g, thickness_m, over) };
      membrane.set(p.id, figures.membrane);
      choose(p.id, order.map(process => ratioOf(process, figures, g, L, tol_m, thickness_m)));
    } else if (Array.isArray(p.corners) && p.corners.length === 4) {
      const process: Process | undefined = p.kind === 'flat' && L.processes.includes('flat') ? 'flat' : (p.kind === 'cylinder' || p.kind === 'cone') && L.processes.includes('cold-bent') ? 'cold-bent' : undefined;
      if (process) choose(p.id, [ratioPlain(p, process, L, tol_m, thickness_m)]);
    }
  }
  if (!chosen.size) return { schedule, report: null };
  // 2. Moulds: greedy weighted set cover over the moulded double panels, ties by panel id. A panel is compared as the design surface
  // resampled 5 x 5 over its uv rectangle, uniformly in parameter, which is its recorded grid.
  const onMould = doubles.filter(p => chosen.get(p.id)!.process === 'moulded'), byId = new Map(schedule.items.map(p => [p.id, p]));
  const sampled = (p: Item): Grid => (onPatch && isUV(p.uv) ? Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => at(p.uv![0] + (p.uv![2] - p.uv![0]) * i / 4, p.uv![1] + (p.uv![3] - p.uv![1]) * j / 4))) : p.grid!);
  const picks = onMould.length ? greedyCover(onMould.map(p => ({ id: p.id, grid: sampled(p) })), L.mould_fit_m) : [];
  const moulds: Mould[] = [], poses = new Map<string, { mould: string; pose: Pose }>(), placed = new Map<string, { control: Point3[][]; pose: Rigid }>(), family = new Map<string, number>();
  picks.forEach((pick, k) => {
    const lead = byId.get(pick.id)!, id = `M${k + 1}`, frame = frameOf(lead.grid!), [u0, v0, u1, v1] = lead.uv!, du = (u1 - u0) * MARGIN, dv = (v1 - v0) * MARGIN;
    const rect: UV = [Math.max(0, u0 - du), Math.max(0, v0 - dv), Math.min(1, u1 + du), Math.min(1, v1 + dv)];
    const { control } = mouldShape(at, rect, frame, 0.0001);
    moulds.push({ id, shape: { kind: 'patch', control }, tolerance_m: L.mould_fit_m });
    const local = lead.grid!.map(r => r.map(q => unplace(frame, q)));
    for (const pid of pick.panels) {
      const pose = pid === pick.id ? frame : gridFit(local, byId.get(pid)!.grid!).pose!, rows = poseRows(pose);
      poses.set(pid, { mould: id, pose: rows }); placed.set(pid, { control, pose: rigidOf(rows) });
    }
    family.set(id, pick.panels.length);
  });
  // 3. The document fields, exactly as judge/RATIONALISE-CONTRACT.md states them.
  const items = schedule.items.map(p => {
    const c = chosen.get(p.id);
    if (!c) return p;
    const on = poses.get(p.id);
    return { ...p, process: c.process, ...(p.kind === 'double' ? { mould: on?.mould ?? null } : {}), ...(on ? { pose: on.pose } : {}) };
  });
  // 4. What the placed moulds make: the worst fit, and the panels no offered process forms. The seams (kink and divergence between neighbours)
  // are measured by the judge's kink-angle and divergence rows, which pair borders piecewise and project own-grid panels onto their cells;
  // panels_set reports those figures from the score it already computes, so the report cannot disagree with the score.
  const counts: Partial<Record<Process, number>> = {};
  let worstFit = 0;
  for (const p of schedule.items) { const c = chosen.get(p.id); if (c) counts[c.process] = (counts[c.process] ?? 0) + 1; }
  for (const p of doubles) {
    const on = placed.get(p.id);
    if (on) for (const row of p.grid!) for (const x of row) worstFit = Math.max(worstFit, project(on.control, on.pose, x).d);
  }
  const unformable: Unformable[] = [];
  for (const p of schedule.items) {
    const c = chosen.get(p.id);
    if (!c) continue;
    const on = poses.get(p.id), size = on ? family.get(on.mould) ?? 0 : 0, lacksFamily = c.process === 'moulded' && size < L.min_family;
    if (formable.has(p.id) && !lacksFamily) continue;
    if (!doubles.includes(p)) { unformable.push({ panel: p.id, process: c.process, figure: c.why, remedy: remedyPlain(c.process) }); continue; }
    const others = onMould.filter(q => q.id !== p.id).map(q => gridFit(p.grid!, q.grid!).max), nearest = others.length ? Math.min(...others) : Infinity;
    const nearTxt = Number.isFinite(nearest) ? `${(nearest * 1000).toFixed(1)} mm` : 'no other moulded panel';
    const figure = lacksFamily ? `${formable.has(p.id) ? `strain ${membrane.get(p.id)!.toFixed(4)} is within the moulded limit` : c.why}, but its mould forms ${size} panel and ${profile.id} needs a family of ${L.min_family}; ` +
      `the nearest other panel fits at ${nearTxt} against ${L.mould_fit_m * 1000} mm` : c.why;
    unformable.push({ panel: p.id, process: c.process, figure, remedy: remedyOf(L) });
  }
  const report: Report = { panels: chosen.size, double_panels: doubles.length, moulds: moulds.length, processes: counts, worst_fit_mm: moulds.length ? Number((worstFit * 1000).toFixed(3)) : null, unformable };
  return { schedule: { ...schedule, items, moulds }, report };
}
const remedyOf = (L: Limits) => 'smaller panels (panels_set max_width_m, max_length_m), a looser mould fit (a placeholder the owner has not set)' +
  (L.processes.includes('robotic') ? '' : ', or design_new profile robotic-forming');
const remedyPlain = (process: Process) => process === 'flat' ? 'smaller panels (panels_set max_width_m, max_length_m) or a surface flat to the tolerance'
  : 'a thinner sheet (panels_set sheet), a larger radius, or smaller panels (panels_set max_width_m, max_length_m)';
