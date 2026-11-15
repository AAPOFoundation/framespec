import type { Vec3 } from './types.ts';
import { add, cross, mul, unit } from './types.ts';
import { edgeKey } from './build.ts';

/** A quad mesh: points, face cycles and the creased edges (edge keys); boundary edges are found by count. */
export type Mesh = { P: Vec3[]; F: number[][]; crease: Set<number> };
export type EdgeInfo = { w: number; faces: number; sharp: boolean };
export type VertexClass = 'smooth-regular' | 'sharp-regular' | 'irregular';
export type VertexInfo = { v: number; n: number; nf: number; k: number; boundary: boolean; cls: VertexClass; edges: EdgeInfo[]; sharp: number[]; around: { f: number; c: number }[] };
export type Adj = { edges: Map<number, { f: number; k: number }[]>; vf: { f: number; c: number }[][]; info: (VertexInfo | undefined)[] };

export function adjacency(mesh: Mesh): Adj {
  const edges = new Map<number, { f: number; k: number }[]>(), vf: { f: number; c: number }[][] = mesh.P.map(() => []);
  mesh.F.forEach((cyc, f) => cyc.forEach((v, c) => {
    vf[v]!.push({ f, c });
    const key = edgeKey(v, cyc[(c + 1) % 4]!), on = edges.get(key);
    if (on) on.push({ f, k: c }); else edges.set(key, [{ f, k: c }]);
  }));
  return { edges, vf, info: [] };
}

/** Edges, faces and sharp edges at a vertex, and its class (contract section 3): smooth-regular (four edges, four faces, no sharp edge),
 *  sharp-regular (two sharp edges that continue one another: a boundary vertex with three edges and two faces, or a creased vertex with
 *  four edges and two faces each side), otherwise irregular. */
export function vertexInfo(mesh: Mesh, adj: Adj, v: number): VertexInfo {
  const hit = adj.info[v]; if (hit) return hit;
  const around = adj.vf[v]!, near = new Set<number>();
  for (const { f, c } of around) { const cyc = mesh.F[f]!; near.add(cyc[(c + 1) % 4]!); near.add(cyc[(c + 3) % 4]!); }
  const edges = [...near].sort((a, b) => a - b).map(w => { const key = edgeKey(v, w), faces = adj.edges.get(key)!.length; return { w, faces, sharp: faces === 1 || mesh.crease.has(key) }; });
  const sharp = edges.filter(e => e.sharp), n = edges.length, k = sharp.length, nf = around.length, boundary = edges.some(e => e.faces === 1);
  let cls: VertexClass = 'irregular';
  if (k === 0 && n === 4 && nf === 4) cls = 'smooth-regular';
  else if (k === 2 && boundary && n === 3 && nf === 2) cls = 'sharp-regular';
  else if (k === 2 && !boundary && n === 4 && nf === 4) {
    const together = around.some(({ f, c }) => { const cyc = mesh.F[f]!, two = [cyc[(c + 1) % 4]!, cyc[(c + 3) % 4]!]; return two.includes(sharp[0]!.w) && two.includes(sharp[1]!.w); });
    if (!together) cls = 'sharp-regular';
  }
  return (adj.info[v] = { v, n, nf, k, boundary, cls, edges, sharp: sharp.map(e => e.w), around });
}

/** Edge neighbours e_i and face-diagonal vertices f_i around a vertex with a closed fan, counter-clockwise seen from outside. */
export function ring(mesh: Mesh, info: VertexInfo): { e: number[]; d: number[] } | null {
  const byNext = new Map(info.around.map(x => [mesh.F[x.f]![(x.c + 1) % 4]!, x]));
  let cur: { f: number; c: number } | undefined = info.around.reduce((a, b) => (b.f < a.f ? b : a));
  const e: number[] = [], d: number[] = [];
  for (let i = 0; i < info.nf; i++) {
    const cyc = mesh.F[cur.f]!; e.push(cyc[(cur.c + 1) % 4]!); d.push(cyc[(cur.c + 2) % 4]!);
    cur = byNext.get(cyc[(cur.c + 3) % 4]!); if (!cur) return null;
  }
  return { e, d };
}

export const A_n = (n: number) => 1 + Math.cos(2 * Math.PI / n) + Math.cos(Math.PI / n) * Math.sqrt(2 * (9 + Math.cos(2 * Math.PI / n)));
const total = (mesh: Mesh, ids: number[]) => ids.reduce((s, i) => add(s, mesh.P[i]!), [0, 0, 0] as Vec3);
/** Limit position at a cage vertex with fewer than two sharp edges (contract section 3): (n^2 P + 4 sum e_i + sum f_i) / (n (n + 5)). */
export function smoothLimit(mesh: Mesh, info: VertexInfo): Vec3 {
  const r = ring(mesh, info)!, n = info.n;
  return mul(add(add(mul(mesh.P[info.v]!, n * n), mul(total(mesh, r.e), 4)), total(mesh, r.d)), 1 / (n * (n + 5)));
}
/** Limit position with two sharp edges (A + 4 P + B) / 6, with three or more P; a smooth vertex through the mask. */
export function maskPoint(mesh: Mesh, adj: Adj, v: number, dart: (mesh: Mesh, adj: Adj, v: number) => Vec3): Vec3 {
  const info = vertexInfo(mesh, adj, v), P = mesh.P[v]!;
  if (info.k >= 3) return P;
  if (info.k === 2) return mul(add(add(mesh.P[info.sharp[0]!]!, mesh.P[info.sharp[1]!]!), mul(P, 4)), 1 / 6);
  return info.k === 1 ? dart(mesh, adj, v) : smoothLimit(mesh, info);
}
/** Exterior unit normal at a smooth vertex, t1 x t2 of the tangent masks of contract section 3; null where a vertex has a sharp edge. */
export function maskNormal(mesh: Mesh, adj: Adj, v: number): Vec3 | null {
  const info = vertexInfo(mesh, adj, v); if (info.k !== 0) return null;
  const r = ring(mesh, info)!, n = info.n, An = A_n(n), cs = (i: number) => Math.cos(2 * Math.PI * i / n);
  const t1: Vec3 = [0, 0, 0], t2: Vec3 = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const e = mesh.P[r.e[i]!]!, f = mesh.P[r.d[i]!]!;
    for (let q = 0; q < 3; q++) { t1[q] += An * cs(i) * e[q]! + (cs(i) + cs(i + 1)) * f[q]!; t2[q] += An * cs(i - 1) * e[q]! + (cs(i - 1) + cs(i)) * f[q]!; }
  }
  return unit(cross(t1, t2));
}
