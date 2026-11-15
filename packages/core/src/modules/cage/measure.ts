import type { Built, Vec3 } from './types.ts';
import { cross, dot, len, sub } from './types.ts';
import { edgeEnds } from './build.ts';
import { vertexInfo } from './mesh.ts';
import type { Eval, Surface } from './surface.ts';
import { bspline } from './surface.ts';

/** A sample is flat when its smaller principal curvature magnitude is at most this; the lattice and the other sampling choices are declared in `sampling`. */
export const FLAT_PER_M = 1e-9;
/** Class of an irregular vertex in the measurements, by its number of sharp edges: smooth (0), dart (1), crease (2), corner (3 or more); cage.vertex answers with the three vertex class names. */
export const CLASS = ['smooth', 'dart', 'crease', 'corner'] as const;
const SAMPLING = 'Radii: 5x5 lattice (i/4, j/4) per face, irregular vertices left out; min radius = 1/largest principal curvature magnitude; ' +
  'a sample is flat when its smaller magnitude is under 1e-9 /m, and any flat sample makes max_radius_m null. ' +
  'bounds_m: 7x7 lattice and local search. area, volume: 5x5 Gauss on regular pieces, depth 6 at irregular corners. Irregular radii: 2^-m along each face diagonal, m = 2..6, smallest over faces; tightest four by smallest radius.';
const r6 = (x: number) => Math.round(x * 1e6) / 1e6, sig = (x: number) => Number(x.toPrecision(6));
const GAUSS: [number, number][] = [[-0.906179845938664, 0.2369268850561891], [-0.5384693101056831, 0.4786286704993665], [0, 0.5688888888888889], [0.5384693101056831, 0.4786286704993665], [0.906179845938664, 0.2369268850561891]];
const DEPTH = 6;   // area and volume: refinement depth at an irregular corner before the remainder is taken as its control quad
const CU = [0, 1, 1, 0], CV = [0, 0, 1, 1];

/** Principal curvatures with an exterior normal; the second fundamental form is n . d2S, so a sphere seen from outside has both negative. */
export function principal(d: Eval) {
  const n = d.n!, E = dot(d.su, d.su), F = dot(d.su, d.sv), G = dot(d.sv, d.sv), L = dot(d.suu, n), M = dot(d.suv, n), N = dot(d.svv, n), w = E * G - F * F;
  const K = (L * N - M * M) / w, H = (E * N - 2 * F * M + G * L) / (2 * w), r = Math.sqrt(Math.max(0, H * H - K));
  return { gauss_per_m2: K, k1_per_m: H - r, k2_per_m: H + r };
}
export const kmax = (c: { k1_per_m: number; k2_per_m: number }) => Math.max(Math.abs(c.k1_per_m), Math.abs(c.k2_per_m));
const box = (pts: Vec3[]): [Vec3, Vec3] => [[0, 1, 2].map(a => Math.min(...pts.map(p => p[a]!))) as Vec3, [0, 1, 2].map(a => Math.max(...pts.map(p => p[a]!))) as Vec3];
const round3 = (b: [Vec3, Vec3]) => b.map(p => p.map(r6)) as [Vec3, Vec3];

/** Vertices, edges, faces, boundary loops (vertex sets) and handles from V - E + F = 2 - 2 handles - openings. */
export function topology(S: Surface) {
  const { mesh, adj } = S, V = adj.vf.filter(x => x.length).length, E = adj.edges.size, F = mesh.F.length, boundary: { f: number; k: number }[] = [], link = new Map<number, number[]>();
  for (const [key, on] of adj.edges) if (on.length === 1) {
    boundary.push(on[0]!);
    const [a, b] = edgeEnds(key); link.set(a, [...(link.get(a) ?? []), b]); link.set(b, [...(link.get(b) ?? []), a]);
  }
  const seen = new Set<number>(), loops: number[][] = [];
  for (const v of [...link.keys()].sort((a, b) => a - b)) {
    if (seen.has(v)) continue;
    const loop: number[] = [], stack = [v];
    while (stack.length) { const x = stack.pop()!; if (seen.has(x)) continue; seen.add(x); loop.push(x); stack.push(...link.get(x)!); }
    loops.push(loop);
  }
  return { V, E, F, loops, boundary, openings: loops.length, handles: (2 - loops.length - (V - E + F)) / 2, closed: loops.length === 0 };
}

/** Extreme coordinates of the limit surface: a lattice, then a pattern search from the best samples (the limit surface lies inside its cage's box). */
function extremes(S: Surface, n: number): number[] {
  const dirs: [number, number][] = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]], best: { f: number; s: number; t: number; x: number }[][] = dirs.map(() => []);
  S.cage.faces.forEach((_, f) => { for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    const p = S.jet(f, i / n, j / n).p;
    dirs.forEach(([a, sign], d) => {
      const list = best[d]!, x = sign * p[a]!;
      if (list.length < 3 || x > list.at(-1)!.x) { list.push({ f, s: i / n, t: j / n, x }); list.sort((u, v) => v.x - u.x); if (list.length > 3) list.pop(); }
    });
  } });
  return dirs.map(([a, sign], d) => {
    let top = -Infinity;
    for (const c of best[d]!) {
      let { s, t, x } = c, step = 1 / (2 * n);
      for (let it = 0; it < 120 && step > 1e-9; it++) {
        let moved = false;
        for (const [ds, dt] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
          const s2 = Math.min(1, Math.max(0, s + ds * step)), t2 = Math.min(1, Math.max(0, t + dt * step)), y = sign * S.jet(c.f, s2, t2).p[a]!;
          if (y > x) { x = y; s = s2; t = t2; moved = true; }
        }
        if (!moved) step /= 2;
      }
      top = Math.max(top, x);
    }
    return sign * top;
  });
}
/** Area and enclosed volume by 5 x 5 Gauss quadrature on the regular pieces of every face (exact for the integrand S . (Su x Sv) of a bicubic piece). */
function integrals(S: Surface) {
  let area = 0, volume = 0;
  S.cage.faces.forEach((_, f) => S.leaves(f, DEPTH, (W, quad) => {
    if (W) { for (const [x, wx] of GAUSS) for (const [y, wy] of GAUSS) { const d = bspline(W, (x + 1) / 2, (y + 1) / 2), c = cross(d.su, d.sv); area += wx * wy / 4 * len(c); volume += wx * wy / 4 * dot(d.p, c) / 3; } return; }
    const [a, b, c, e] = quad as [Vec3, Vec3, Vec3, Vec3];
    area += (len(cross(sub(b, a), sub(c, a))) + len(cross(sub(c, a), sub(e, a)))) / 2; volume += (dot(a, cross(b, c)) + dot(a, cross(c, e))) / 6;
  }));
  return { area, volume };
}

export type Measurements = Record<string, any>;
/** The full measurements of contract section 5. */
export function measure(S: Surface, built: Built): Measurements {
  const { cage } = S, top = topology(S), cageBox = box([...new Set(cage.faces.flatMap(f => f.v))].map(v => cage.vertices[v]!));
  const ext = extremes(S, 6), { area, volume } = integrals(S);
  let highest = 0, lowest = Infinity, flat = 0, at: { face: string; at: [number, number] } | null = null, counted = 0;
  const seen = new Set<string>();   // a lattice point on an edge or at a vertex belongs to every face there and counts once
  cage.faces.forEach((face, f) => { for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
    const e = S.jet(f, i / 4, j / 4); if (e.corner) continue;
    const place = e.p.map(x => Math.round(x * 1e7)).join(','); if (seen.has(place)) continue; seen.add(place);
    const c = principal(e), k = kmax(c), small = Math.min(Math.abs(c.k1_per_m), Math.abs(c.k2_per_m)); counted++;
    if (small <= FLAT_PER_M) { flat++; lowest = 0; }
    else lowest = Math.min(lowest, small);
    if (k > FLAT_PER_M && k > highest) { highest = k; at = { face: face.id, at: [i / 4, j / 4] }; }
  } });
  const loops = top.loops.map(vs => {
    const mine = new Set(vs), edges = top.boundary.filter(b => mine.has(S.mesh.F[b.f]![b.k]!)), pts: Vec3[] = []; let length = 0;
    for (const { f, k } of edges) {
      let prev: Vec3 | null = null;
      for (let i = 0; i <= 8; i++) {
        const x = i / 8, p = S.jet(f, ...(k === 0 ? [x, 0] : k === 1 ? [1, x] : k === 2 ? [1 - x, 1] : [0, 1 - x]) as [number, number]).p;
        pts.push(p); if (prev) length += len(sub(p, prev)); prev = p;
      }
    }
    return { edges: edges.length, length_m: r6(length), bounds_m: round3(box(pts)) };
  });
  const irregular: { v: number; n: number; low: number; entry: Record<string, unknown> }[] = [], byEdges: Record<string, number> = {};
  S.adj.vf.forEach((entries, v) => {
    if (!entries.length) return;
    const info = vertexInfo(S.mesh, S.adj, v); if (info.cls !== 'irregular') return;
    const radius = [2, 3, 4, 5, 6].map(m => {
      const h = 2 ** -m; let tight = Infinity;
      for (const { f, c } of info.around) { const k = kmax(principal(S.jet(f, CU[c]! ? 1 - h : h, CV[c]! ? 1 - h : h))); if (k > FLAT_PER_M) tight = Math.min(tight, 1 / k); }
      return Number.isFinite(tight) ? sig(tight) : null;
    });
    const finite = radius.filter((x): x is number => x !== null), first = radius[0], last = radius[4];
    const trend = first == null || last == null ? 'steady' : last < first / 2 ? 'tightening' : last > first * 2 ? 'flattening' : 'steady';
    byEdges[info.n] = (byEdges[info.n] ?? 0) + 1;
    irregular.push({ v, n: info.n, low: finite.length ? Math.min(...finite) : Infinity, entry: { vertex: v, edges: info.n, class: CLASS[Math.min(info.k, 3)],
      at_m: S.vertex(v).p, faces: info.around.map(x => cage.faces[x.f]!.id), radius_m: radius, trend } });
  });
  const tightest = [...irregular].sort((a, b) => a.low - b.low || a.v - b.v).slice(0, 4);
  const added = cage.faces.filter(f => f.id.includes('.e')).map(f => f.id);
  return { bounds_m: round3([[ext[1]!, ext[3]!, ext[5]!], [ext[0]!, ext[2]!, ext[4]!]]), cage_bounds_m: cageBox, area_m2: r6(area), volume_m3: top.closed ? r6(volume) : null,
    closed: top.closed, openings: top.openings, handles: top.handles, ...(loops.length ? { opening_loops: loops } : {}),
    faces: { count: cage.faces.length, groups: built.groups, added: added.slice(0, 24), removed: built.primitive_faces + added.length - cage.faces.length },
    min_radius_m: highest > 0 ? sig(1 / highest) : null, min_radius_at: at, max_radius_m: counted > 0 && flat === 0 && Number.isFinite(lowest) ? sig(1 / lowest) : null, flat_samples: flat,
    irregular: { count: irregular.length, by_edges: byEdges, tightest: tightest.map(x => x.entry) }, sampling: SAMPLING };
}
/** The short form every other tool call returns (contract section 5). */
export function shortForm(m: Measurements): Measurements {
  const first = m.irregular.tightest[0], low = first ? Math.min(...(first.radius_m as (number | null)[]).filter((x): x is number => x !== null)) : NaN;
  return { bounds_m: m.bounds_m, area_m2: m.area_m2, min_radius_m: m.min_radius_m, max_radius_m: m.max_radius_m, openings: m.openings, handles: m.handles, closed: m.closed,
    irregular: { count: m.irregular.count, tightest_radius_m: Number.isFinite(low) ? low : null, trend: first?.trend ?? null } };
}
