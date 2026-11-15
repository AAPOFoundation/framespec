import type { Vec3 } from './types.ts';
import { add, mean, mul } from './types.ts';
import { edgeEnds, edgeKey } from './build.ts';
import type { Adj, Mesh } from './mesh.ts';
import { adjacency, maskPoint, vertexInfo } from './mesh.ts';

export type Refined = { mesh: Mesh; vp: Map<number, number>; child: Map<number, number> };

/** One Catmull-Clark step with the contract's sharp rules (section 3), made only around the vertices in `done`: the points those vertices need
 *  and the children at their corners (child of face f at cycle position c is `child.get(f * 4 + c)`, with the cycle [vertex point, edge point,
 *  face point, edge point]). Every face around a done vertex must be in the mesh. */
export function refine(mesh: Mesh, adj: Adj, done: number[]): Refined {
  const live = new Set(done), P: Vec3[] = [], F: number[][] = [], fp = new Map<number, number>(), ep = new Map<number, number>(), vp = new Map<number, number>(), child = new Map<number, number>();
  const need = [...new Set(done.flatMap(v => adj.vf[v]!.map(x => x.f)))].sort((a, b) => a - b);
  for (const f of need) { fp.set(f, P.length); P.push(mean(mesh.F[f]!.map(v => mesh.P[v]!))); }
  for (const f of need) mesh.F[f]!.forEach((a, c) => {
    const b = mesh.F[f]![(c + 1) % 4]!, key = edgeKey(a, b);
    if (ep.has(key) || (!live.has(a) && !live.has(b))) return;
    const on = adj.edges.get(key)!, A = mesh.P[a]!, B = mesh.P[b]!;
    ep.set(key, P.length);
    P.push(on.length === 1 || mesh.crease.has(key) ? mul(add(A, B), 0.5) : mul(add(add(A, B), add(P[fp.get(on[0]!.f)!]!, P[fp.get(on[1]!.f)!]!)), 0.25));
  });
  for (const v of [...live].sort((a, b) => a - b)) {
    const info = vertexInfo(mesh, adj, v); if (!info.nf) continue;
    const p = mesh.P[v]!, n = info.n, Q = mean(info.around.map(x => P[fp.get(x.f)!]!)), M = mean(info.edges.map(e => mul(add(p, mesh.P[e.w]!), 0.5)));
    vp.set(v, P.length);
    P.push(info.k <= 1 ? mul(add(add(Q, mul(M, 2)), mul(p, n - 3)), 1 / n) : info.k === 2 ? mul(add(add(mesh.P[info.sharp[0]!]!, mesh.P[info.sharp[1]!]!), mul(p, 6)), 1 / 8) : p);
  }
  for (const f of need) { const cyc = mesh.F[f]!;
    for (let c = 0; c < 4; c++) {
      const v = cyc[c]!; if (!live.has(v)) continue;
      child.set(f * 4 + c, F.length); F.push([vp.get(v)!, ep.get(edgeKey(v, cyc[(c + 1) % 4]!))!, fp.get(f)!, ep.get(edgeKey(cyc[(c + 3) % 4]!, v))!]);
    }
  }
  const crease = new Set<number>();
  for (const key of mesh.crease) { const e = ep.get(key); if (e !== undefined) for (const end of edgeEnds(key)) if (vp.has(end)) crease.add(edgeKey(vp.get(end)!, e)); }
  return { mesh: { P, F, crease }, vp, child };
}

/** The faces around some vertices, renumbered: the neighbourhood a local step needs. `at(v)` is a vertex's new index, `face(f)` a face's. */
export function around(mesh: Mesh, adj: Adj, verts: number[]) {
  const faces = [...new Set(verts.flatMap(v => adj.vf[v]!.map(x => x.f)))].sort((a, b) => a - b), map = new Map<number, number>(), P: Vec3[] = [], where = new Map<number, number>();
  const id = (v: number) => { let i = map.get(v); if (i === undefined) { i = P.length; map.set(v, i); P.push(mesh.P[v]!); } return i; };
  const F = faces.map((f, i) => { where.set(f, i); return mesh.F[f]!.map(id); }), crease = new Set<number>();
  for (const key of mesh.crease) { const [a, b] = edgeEnds(key); if (map.has(a) && map.has(b)) crease.add(edgeKey(map.get(a)!, map.get(b)!)); }
  return { mesh: { P, F, crease } as Mesh, at: (v: number) => map.get(v)!, face: (f: number) => where.get(f)! };
}

/** The limit of a vertex with one sharp edge, which the contract gives no mask for: its own ring refined until the position settles. */
function dartLimit(mesh: Mesh, adj: Adj, v: number): Vec3 {
  let local = around(mesh, adj, [v]), m = local.mesh, a = adjacency(m), at = local.at(v);
  for (let i = 0; i < 40; i++) {
    const r = refine(m, a, [at]); at = r.vp.get(at)!; m = r.mesh; a = adjacency(m);
  }
  return m.P[at]!;
}
/** Limit position of any vertex: the masks of contract section 3. */
export const limitPoint = (mesh: Mesh, adj: Adj, v: number): Vec3 => maskPoint(mesh, adj, v, dartLimit);
