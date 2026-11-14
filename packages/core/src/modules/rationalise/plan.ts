import type { CatalogApi, Grid, Item, Mould, Point3, Pose, Process, Report, Rigid, SurfaceApi, Unformable } from './types.ts';
import { acosDeg, cross, dot, len, mul, sub, unit, unplace, gridFit, isSquare } from './linalg.ts';
import { envelopeRatio, flatness, gridNormal, strainOf } from './measure.ts';
import type { Envelope } from './measure.ts';
import { greedyCover } from './cover.ts';
import { limitsOf } from './limits.ts';
import type { Limits } from './limits.ts';
import { mouldShape, project } from './mould.ts';

const MARGIN = 0.1, round9 = (x: number) => Number(x.toFixed(9));
export type Schedule = { sheet: string; joint_m: number; items: Item[]; moulds?: Mould[] } & Record<string, unknown>;
type Figures = { off: number; wall: number; strain: number };
type Choice = { process: Process; ratio: number; why: string };
/** How far a panel is from being formable by one process (1 or less forms it), and the figure that governs. */
function ratioOf(process: Process, f: Figures, g: Grid, L: Limits, tol_m: number): Choice {
  const env = L.envelope[process] as Envelope, box = envelopeRatio(g, env), boxWhy = `box ${box.toFixed(2)} times the ${process} envelope`;
  const parts: [number, string][] = process === 'flat' ? [[f.off / tol_m, `${(f.off * 1000).toFixed(1)} mm off flat against ${tol_m * 1000} mm`]]
    : [[f.strain / L.strain[process]!, `strain ${f.strain.toFixed(4)} against ${L.strain[process]}`],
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
const nodeProject = (g: Grid) => (x: Point3) => {
  let best = { d: Infinity, p: g[0]![0]!, i: 0, j: 0 };
  g.forEach((row, i) => row.forEach((p, j) => { const d = len(sub(p, x)); if (d < best.d) best = { d, p, i, j }; }));
  return { p: best.p, n: gridNormal(g, best.i, best.j) };
};
const borderOf = (g: Grid): Point3[][] => { const n = g.length - 1; return [g[0]!, g.map(r => r[n]!), [...g[n]!].reverse(), g.map(r => r[0]!).reverse()]; };

export type Deps = { surface: SurfaceApi; catalog: CatalogApi };
/** Classify every double panel, put the moulded ones on moulds by greedy set cover and measure what the placed moulds make. */
export function rationalise(deps: Deps, input: { surface: unknown; schedule: Schedule; profile: { id: string } & Record<string, unknown> }): { schedule: Schedule; report: Report | null } {
  const { schedule, profile } = input, L = limitsOf(profile.id), tol_m = deps.catalog.limit('cladding.surface_tolerance_m', profile);
  const doubles = schedule.items.filter(p => p.kind === 'double' && isSquare(p.grid));
  if (!doubles.length || !(L.processes.includes('moulded') || L.processes.includes('cold-bent'))) return { schedule, report: null };
  const surface = deps.surface.normalise(input.surface), at = (u: number, v: number) => deps.surface.point(surface, u, v);
  const order = (['flat', 'cold-bent', ...(L.processes.includes('robotic') ? ['robotic'] : []), 'moulded'] as Process[]).filter(p => L.processes.includes(p));
  // 1. The first offered process that forms the panel; otherwise the closest one, so the record states what would be made.
  const chosen = new Map<string, Choice>(), formable = new Set<string>();
  for (const p of doubles) {
    const g = p.grid!, fl = flatness(g), figures = { off: fl.off, wall: fl.wall, strain: strainOf(g) };
    const all = order.map(process => ratioOf(process, figures, g, L, tol_m)), ok = all.find(c => c.ratio <= 1);
    chosen.set(p.id, ok ?? all.reduce((a, b) => (b.ratio <= a.ratio ? b : a)));
    if (ok) formable.add(p.id);
  }
  // 2. Moulds: greedy weighted set cover over the moulded panels, ties by panel id.
  const onMould = doubles.filter(p => chosen.get(p.id)!.process === 'moulded'), byId = new Map(schedule.items.map(p => [p.id, p]));
  const picks = onMould.length ? greedyCover(onMould.map(p => ({ id: p.id, grid: p.grid! })), L.mould_fit_m) : [];
  const moulds: Mould[] = [], poses = new Map<string, { mould: string; pose: Pose }>(), placed = new Map<string, { control: Point3[][]; pose: Rigid }>(), family = new Map<string, number>();
  picks.forEach((pick, k) => {
    const lead = byId.get(pick.id)!, id = `M${k + 1}`, frame = frameOf(lead.grid!), [u0, v0, u1, v1] = lead.uv!, du = (u1 - u0) * MARGIN, dv = (v1 - v0) * MARGIN;
    const rect: [number, number, number, number] = [Math.max(0, u0 - du), Math.max(0, v0 - dv), Math.min(1, u1 + du), Math.min(1, v1 + dv)];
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
    if (!c || p.kind !== 'double') return p;
    const on = poses.get(p.id);
    return { ...p, process: c.process, mould: on?.mould ?? null, ...(on ? { pose: on.pose } : {}) };
  });
  // 4. What the placed moulds make: the worst fit, kink and divergence, and the panels no offered process forms.
  const fab = new Map<string, (x: Point3) => { p: Point3; n: Point3 }>(), counts: Partial<Record<Process, number>> = {};
  let worstFit = 0;
  for (const p of doubles) {
    const c = chosen.get(p.id)!, on = placed.get(p.id);
    counts[c.process] = (counts[c.process] ?? 0) + 1;
    if (!on) { fab.set(p.id, nodeProject(p.grid!)); continue; }
    fab.set(p.id, x => project(on.control, on.pose, x));
    for (const row of p.grid!) for (const x of row) worstFit = Math.max(worstFit, project(on.control, on.pose, x).d);
  }
  const edges: { id: string; line: Point3[] }[] = doubles.flatMap(p => borderOf(p.grid!).map(line => ({ id: p.id, line })));
  let kink = 0, gap = 0;
  const near = (a: Point3, b: Point3) => len(sub(a, b)) <= 1e-3;
  for (let a = 0; a < edges.length; a++) for (let b = a + 1; b < edges.length; b++) {
    const A = edges[a]!, B = edges[b]!;
    if (A.id === B.id) continue;
    const [s, e, s2, e2] = [A.line[0]!, A.line.at(-1)!, B.line[0]!, B.line.at(-1)!];
    if (!((near(s, s2) && near(e, e2)) || (near(s, e2) && near(e, s2)))) continue;
    for (const x of A.line) { const pa = fab.get(A.id)!(x), pb = fab.get(B.id)!(x); gap = Math.max(gap, len(sub(pa.p, pb.p))); kink = Math.max(kink, acosDeg(pa.n, pb.n)); }
  }
  const unformable: Unformable[] = [];
  for (const p of doubles) {
    const c = chosen.get(p.id)!, on = poses.get(p.id), size = on ? family.get(on.mould) ?? 0 : 0, lacksFamily = c.process === 'moulded' && size < L.min_family;
    if (formable.has(p.id) && !lacksFamily) continue;
    const others = onMould.filter(q => q.id !== p.id).map(q => gridFit(p.grid!, q.grid!).max), nearest = others.length ? Math.min(...others) : Infinity;
    const nearTxt = Number.isFinite(nearest) ? `${(nearest * 1000).toFixed(1)} mm` : 'no other moulded panel';
    const figure = lacksFamily ? `${formable.has(p.id) ? `strain ${strainOf(p.grid!).toFixed(4)} is within the moulded limit` : c.why}, but its mould forms ${size} panel and ${profile.id} needs a family of ${L.min_family}; ` +
      `the nearest other panel fits at ${nearTxt} against ${L.mould_fit_m * 1000} mm` : c.why;
    unformable.push({ panel: p.id, process: c.process, figure, remedy: remedyOf(L) });
  }
  const report: Report = { double_panels: doubles.length, moulds: moulds.length, processes: counts, worst_fit_mm: moulds.length ? Number((worstFit * 1000).toFixed(3)) : null,
    worst_kink_deg: edges.length ? Number(kink.toFixed(3)) : null, worst_divergence_mm: edges.length ? Number((gap * 1000).toFixed(3)) : null, unformable };
  return { schedule: { ...schedule, items, moulds }, report };
}
const remedyOf = (L: Limits) => 'smaller panels (panels_set max_width_m, max_length_m), a looser mould fit (a placeholder the owner has not set)' +
  (L.processes.includes('robotic') ? '' : ', or design_new profile robotic-forming');
