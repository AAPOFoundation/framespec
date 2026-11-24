import type { Cage, Vec3 } from './types.ts';
import { add, cross, mul, sub, unit } from './types.ts';
import { edgeKey } from './build.ts';
import type { Adj, Mesh, VertexInfo } from './mesh.ts';
import { adjacency, maskNormal, vertexInfo } from './mesh.ts';
import type { Refined } from './refine.ts';
import { around, limitPoint, refine } from './refine.ts';

/** Parameter distance from an irregular corner inside which the vertex mask answers (contract section 3, placeholder). */
export const CUT = 2 ** -40;
export type Window = Vec3[][];
export type Jet = { p: Vec3; su: Vec3; sv: Vec3; suu: Vec3; suv: Vec3; svv: Vec3 };
export type Eval = Jet & { n: Vec3 | null; corner?: { vertex: number; edges: number; sharp: number } };
type Matrix = [[number, number], [number, number]];

// ---------- regular faces: the 4 x 4 window W[a][b] (a along s, b along t) of the uniform bicubic B-spline
const BEYOND = [[[1, 0], [2, 0]], [[3, 1], [3, 2]], [[2, 3], [1, 3]], [[0, 2], [0, 1]]] as const, CORNER = [[0, 0], [3, 0], [3, 3], [0, 3]] as const;
/** -1 for a face of four smooth-regular vertices; k for a face whose edge k is sharp with sharp-regular ends and two smooth-regular others; else null. */
export function regularSide(mesh: Mesh, adj: Adj, f: number): number | null {
  const cyc = mesh.F[f]!, cls = cyc.map(v => vertexInfo(mesh, adj, v).cls);
  if (cls.every(c => c === 'smooth-regular')) return -1;
  for (let k = 0; k < 4; k++) {
    const e = edgeKey(cyc[k]!, cyc[(k + 1) % 4]!);
    if (cls[k] === 'sharp-regular' && cls[(k + 1) % 4] === 'sharp-regular' && cls[(k + 2) % 4] === 'smooth-regular' && cls[(k + 3) % 4] === 'smooth-regular' && (adj.edges.get(e)!.length === 1 || mesh.crease.has(e))) return k;
  }
  return null;
}
/** Window of a regular face: v0..v3 at W[1][1], W[2][1], W[2][2], W[1][2]; the other twelve from the neighbours, and across a sharp side the row
 *  beyond is the reflection 2 W[on the edge] - W[one row inside]. */
export function windowOf(mesh: Mesh, adj: Adj, f: number, side: number): Window | null {
  const cyc = mesh.F[f]!, W: (Vec3 | null)[][] = [0, 1, 2, 3].map(() => [null, null, null, null]), other = (key: number, not: number) => adj.edges.get(key)!.find(o => o.f !== not);
  W[1]![1] = mesh.P[cyc[0]!]!; W[2]![1] = mesh.P[cyc[1]!]!; W[2]![2] = mesh.P[cyc[2]!]!; W[1]![2] = mesh.P[cyc[3]!]!;
  for (let k = 0; k < 4; k++) {
    if (k === side) continue;
    const a = cyc[k]!, b = cyc[(k + 1) % 4]!, g = other(edgeKey(a, b), f); if (!g) return null;
    const gc = mesh.F[g.f]!, p = gc.indexOf(b), x = gc[(p + 2) % 4]!, y = gc[(p + 3) % 4]!;
    W[BEYOND[k]![0][0]]![BEYOND[k]![0][1]] = mesh.P[x]!; W[BEYOND[k]![1][0]]![BEYOND[k]![1][1]] = mesh.P[y]!;
    if (side >= 0 && k === (side + 1) % 4) continue;   // the corner beyond v[k] lies in the reflected row
    const d = other(edgeKey(a, x), g.f); if (!d) return null;
    const dc = mesh.F[d.f]!; W[CORNER[k]![0]]![CORNER[k]![1]] = mesh.P[dc[(dc.indexOf(a) + 2) % 4]!]!;
  }
  if (side >= 0) for (let i = 0; i < 4; i++) {
    const [out, on, inn] = [[[i, 0], [i, 1], [i, 2]], [[3, i], [2, i], [1, i]], [[i, 3], [i, 2], [i, 1]], [[0, i], [1, i], [2, i]]][side]!;
    W[out![0]!]![out![1]!] = sub(mul(W[on![0]!]![on![1]!]!, 2), W[inn![0]!]![inn![1]!]!);
  }
  return W as Window;
}
const B0 = (s: number) => [(1 - s) ** 3 / 6, (3 * s ** 3 - 6 * s ** 2 + 4) / 6, (-3 * s ** 3 + 3 * s ** 2 + 3 * s + 1) / 6, s ** 3 / 6];
const B1 = (s: number) => [-((1 - s) ** 2) / 2, (3 * s * s - 4 * s) / 2, (-3 * s * s + 2 * s + 1) / 2, s * s / 2];
const B2 = (s: number) => [1 - s, 3 * s - 2, -3 * s + 1, s];
function sum2(W: Window, bs: number[], bt: number[]): Vec3 {
  const out: Vec3 = [0, 0, 0];
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { const k = bs[a]! * bt[b]!, w = W[a]![b]!; out[0] += k * w[0]; out[1] += k * w[1]; out[2] += k * w[2]; }
  return out;
}
export function bspline(W: Window, s: number, t: number): Jet {
  const [a0, a1, a2, b0, b1, b2] = [B0(s), B1(s), B2(s), B0(t), B1(t), B2(t)] as number[][];
  return { p: sum2(W, a0!, b0!), su: sum2(W, a1!, b0!), sv: sum2(W, a0!, b1!), suu: sum2(W, a2!, b0!), suv: sum2(W, a1!, b1!), svv: sum2(W, a0!, b2!) };
}
/** Derivatives with respect to the root face's (s, t) from those of a descendant's (u, v) = M (s, t) + b. */
function carry(d: Jet, M: Matrix): Jet {
  const [[m00, m01], [m10, m11]] = M, two = (x: number, y: number, z: number): Vec3 => add(add(mul(d.suu, x), mul(d.suv, y)), mul(d.svv, z));
  return { p: d.p, su: add(mul(d.su, m00), mul(d.sv, m10)), sv: add(mul(d.su, m01), mul(d.sv, m11)),
    suu: two(m00 * m00, 2 * m00 * m10, m10 * m10), suv: two(m00 * m01, m00 * m11 + m10 * m01, m10 * m11), svv: two(m01 * m01, 2 * m01 * m11, m11 * m11) };
}

// ---------- evaluation by local refinement: refine the face's one-ring once, descend into the child holding (s, t), repeat
const CU = [0, 1, 1, 0], CV = [0, 0, 1, 1];
const CHILD = [(u: number, v: number) => [2 * u, 2 * v], (u: number, v: number) => [2 * v, 2 * (1 - u)], (u: number, v: number) => [2 * (1 - u), 2 * (1 - v)], (u: number, v: number) => [2 * (1 - v), 2 * u]] as const;
const TURN: Matrix[] = [[[2, 0], [0, 2]], [[0, 2], [-2, 0]], [[-2, 0], [0, -2]], [[0, -2], [2, 0]]];
const times = (A: Matrix, B: Matrix): Matrix => [[A[0][0] * B[0][0] + A[0][1] * B[1][0], A[0][0] * B[0][1] + A[0][1] * B[1][1]], [A[1][0] * B[0][0] + A[1][1] * B[1][0], A[1][0] * B[0][1] + A[1][1] * B[1][1]]];
const KEEP = 12;   // nodes deeper than this are rebuilt on each call, so that a probe at 2^-30 cannot grow the cache
class Node {
  mesh: Mesh; adj: Adj; f: number; orig: (number | null)[]; depth: number; W?: Window | null; refined?: Refined; refinedAdj?: Adj; kids: (Node | undefined)[] = [];
  constructor(mesh: Mesh, adj: Adj, f: number, orig: (number | null)[], depth: number) { this.mesh = mesh; this.adj = adj; this.f = f; this.orig = orig; this.depth = depth; }
  window(): Window | null {
    if (this.W === undefined) { const side = regularSide(this.mesh, this.adj, this.f); this.W = side === null ? null : windowOf(this.mesh, this.adj, this.f, side); }
    return this.W;
  }
  kid(q: number): Node {
    const hit = this.kids[q]; if (hit) return hit;
    const r = this.refined ??= refine(this.mesh, this.adj, this.mesh.F[this.f]!), adj = this.refinedAdj ??= adjacency(r.mesh);
    const cf = r.child.get(this.f * 4 + q)!, local = around(r.mesh, adj, r.mesh.F[cf]!), node = new Node(local.mesh, adjacency(local.mesh), local.face(cf), [this.orig[q] ?? null, null, null, null], this.depth + 1);
    if (this.depth < KEEP) this.kids[q] = node;
    return node;
  }
}
const nodeCache = (cage: Cage) => {
  const mesh: Mesh = { P: cage.vertices, F: cage.faces.map(f => f.v), crease: new Set(cage.sharp.map(([a, b]) => edgeKey(a, b))) }, adj = adjacency(mesh), roots = new Map<number, Node>();
  const root = (f: number) => {
    let node = roots.get(f);
    if (!node) { const local = around(mesh, adj, mesh.F[f]!); node = new Node(local.mesh, adjacency(local.mesh), local.face(f), mesh.F[f]!.slice(), 0); roots.set(f, node); }
    return node;
  };
  return { mesh, adj, root };
};
export type Surface = ReturnType<typeof createSurface>;
export function createSurface(cage: Cage) {
  const { mesh, adj, root } = nodeCache(cage), ids = new Map(cage.faces.map((f, i) => [f.id, i]));
  const faceIndex = (id: string) => { const f = ids.get(id); if (f === undefined) throw new Error(`surface.face: no live face ${String(id).slice(0, 40)}; use an id from the cage`); return f; };
  /** The limit surface at (s, t) of face f, with derivatives in the face's own parameters; within CUT of an irregular corner the vertex mask. */
  function evaluate(f: number, s: number, t: number, pointOnly: boolean): Eval | Vec3 {
    let node = root(f), u = s, v = t, M: Matrix = [[1, 0], [0, 1]];
    for (let level = 0; level <= 70; level++) {
      const cyc = node.mesh.F[node.f]!, scale = 2 ** -node.depth;
      for (let c = 0; c < 4; c++) if (Math.max(Math.abs(u - CU[c]!), Math.abs(v - CV[c]!)) * scale <= CUT) {
        const info = vertexInfo(node.mesh, node.adj, cyc[c]!); if (info.cls !== 'irregular') continue;
        if (pointOnly) return limitPoint(node.mesh, node.adj, cyc[c]!);
        const z: Vec3 = [0, 0, 0];
        return { p: limitPoint(node.mesh, node.adj, cyc[c]!), su: z, sv: z, suu: z, suv: z, svv: z, n: maskNormal(node.mesh, node.adj, cyc[c]!), corner: { vertex: node.orig[c] ?? -1, edges: info.n, sharp: info.k } };
      }
      const W = node.window();
      if (W) {
        if (pointOnly) return sum2(W, B0(u), B0(v));
        const d = carry(bspline(W, u, v), M); return { ...d, n: unit(cross(d.su, d.sv)) };
      }
      const q = u > 0.5 ? (v > 0.5 ? 2 : 1) : v > 0.5 ? 3 : 0;
      [u, v] = CHILD[q]!(u, v) as [number, number]; if (!pointOnly) M = times(TURN[q]!, M); node = node.kid(q);
    }
    throw new Error('surface.evaluate: the evaluation did not reach a regular face; use a cage with fewer sharp irregular corners');
  }
  const jet = (f: number, s: number, t: number) => evaluate(f, s, t, false) as Eval;
  // Position-only sampling uses the exact same sum; it needs no derivatives or normal.
  const point = (f: number, s: number, t: number) => evaluate(f, s, t, true) as Vec3;
  /** Exterior normal: at a corner with a sharp edge, where the mask gives none, the one-sided normal a hair inside the face. */
  function normal(f: number, s: number, t: number): Vec3 {
    const e = jet(f, s, t); if (e.n) return e.n;
    const h = 2 ** -30, shifted = jet(f, s + (s < 0.5 ? h : -h), t + (t < 0.5 ? h : -h)); return shifted.n!;
  }
  /** Calls `visit` on each regular leaf of face f (its window) and, at `maxDepth`, on the control quad of what is left: the integration domain. */
  function leaves(f: number, maxDepth: number, visit: (W: Window | null, quad: Vec3[]) => void) {
    const walk = (node: Node) => {
      const W = node.window(); if (W) return visit(W, []);
      if (node.depth >= maxDepth) return visit(null, node.mesh.F[node.f]!.map(v => node.mesh.P[v]!));
      for (let q = 0; q < 4; q++) walk(node.kid(q));
    };
    walk(root(f));
  }
  /** Position, normal, class and edge count at a cage vertex. */
  function vertex(v: number): { info: VertexInfo; p: Vec3; n: Vec3 | null } {
    if (!Number.isInteger(v) || v < 0 || v >= mesh.P.length || !adj.vf[v]!.length) throw new Error(`surface.vertex: vertex ${String(v).slice(0, 12)} is not in a live face; use an index below ${mesh.P.length} that a face uses`);
    const info = vertexInfo(mesh, adj, v), smooth = maskNormal(mesh, adj, v);
    // a boundary vertex has one tangent plane; a vertex with a crease across it has two, and a vertex with three sharp edges none: null
    return { info, p: limitPoint(mesh, adj, v), n: smooth ?? (info.k === 2 && info.boundary ? normal(info.around[0]!.f, CU[info.around[0]!.c]!, CV[info.around[0]!.c]!) : null) };
  }
  return { cage, mesh, adj, faceIndex, point, jet, normal, leaves, vertex };
}
