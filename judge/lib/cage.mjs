// cage.mjs: the judge's own kernel for the `cage` surface kind (.agent-work/pkg-fs-mvp/cage-contract.md, sections 1 to 3).
//   buildCage(surface)       the replay of the inputs: box or torus, then extrude entries in list order, then remove, then crease;
//                            ids, vertex order and refusals as the contract's sections 1 and 2 state them
//   meshOf(cage)             live faces as cycles with the creased edges; boundary edges are sharp by rule and found by count
//   refine(mesh, complete)   one Catmull-Clark step with the contract's sharp rules, over the whole mesh or, given a set of
//                            complete vertices, only where those vertices reach (the children at their corners)
//   maskPoint, maskNormal    limit position and exterior normal at a vertex of any refinement
//   windowOf, bspline, comparator   the 4 x 4 window of a regular face, the uniform bicubic on it, and the 10 x 10 clamped net of
//                            the existing patch evaluator that the contract names as the comparator
//   evaluate(cage, face, s, t)   the surface by local refinement: descend into the child holding (s, t) until the face is regular
//                            and read its window, or return the masks within 2^-40 of an irregular corner. This is the stub
//                            product (stub/probe.mjs), not what the rows compare against: the rows read the masks at the
//                            vertices of the judge's whole-cage refinement and the windows of the original faces.
//   vertexLimit(mesh, v)     the limit of one vertex by refining its own ring sixty times, with no mask: the independent route
//                            that confirms the masks (fixtures/measure.cases.json, cage-*)
//   signedVolume, topology   enclosed volume of a closed mesh; vertices, edges, faces, openings (boundary loops) and handles
// Every rule here is the contract's; where the contract was silent or wrong the choice is named beside the code.
import { add, cross, dot, len, mul, sub } from './geom.mjs';
import { fdCurvature, patchPoint } from './patch.mjs';

const BIG = 2097152, key = (a, b) => (a < b ? a * BIG + b : b * BIG + a), ends = k => [Math.floor(k / BIG), k % BIG];
const unit = a => mul(a, 1 / len(a)), mean = list => mul(list.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / list.length);
export const angle = (a, b) => Math.atan2(len(cross(a, b)), dot(a, b));
const refuse = (k, what, fix) => { throw Error(`design_new.surface.${k}: ${what}; ${fix}`); };
const LIMITS = { face_limit: 400, size_m: [0.5, 200], divisions: [1, 12], torus_divisions: [3, 12], extrude: [1, 16], by_m: 50, scale: 4 };

// ---------- replay (sections 1 and 2)
const selectorRe = sel => new RegExp('^' + String(sel).replace(/\*$/, '').replace(/[.*+?^${}()|[\]\\-]/g, '\\$&') + (String(sel).endsWith('*') ? '[^.]*' : '') + '$');
function select(cage, selectors, k) {
  const live = cage.faces.map(f => f.id), out = new Set();
  for (const sel of selectors ?? []) {
    if (typeof sel !== 'string' || !sel) refuse(k, `selector ${JSON.stringify(sel)} is not a face id or a prefix ending in *`, 'name faces by id, as listed in the cage');
    const re = selectorRe(sel), hit = live.filter(id => re.test(id));
    if (!hit.length) { const near = [...live].sort((a, b) => common(b, sel) - common(a, sel) || (a < b ? -1 : 1)).slice(0, 3);
      refuse(k, `selector "${sel.slice(0, 40)}" matches no live face`, `nearest live ids: ${near.join(', ')}`); }
    hit.forEach(id => out.add(id));
  }
  return out;
}
const common = (a, b) => { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; };
const num = (x, lo, hi) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
function box(X, Y, Z, nx, ny, nz) {
  const vertices = [], at = new Map(), L = (i, j, k) => at.get(`${i},${j},${k}`);
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    if (i > 0 && i < nx && j > 0 && j < ny && k > 0 && k < nz) continue;
    at.set(`${i},${j},${k}`, vertices.length); vertices.push([-X / 2 + i * X / nx, -Y / 2 + j * Y / ny, k * Z / nz]);
  }
  const faces = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) faces.push({ id: `bottom-${i}-${j}`, v: [L(i, j, 0), L(i, j + 1, 0), L(i + 1, j + 1, 0), L(i + 1, j, 0)] });
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) faces.push({ id: `top-${i}-${j}`, v: [L(i, j, nz), L(i + 1, j, nz), L(i + 1, j + 1, nz), L(i, j + 1, nz)] });
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) faces.push({ id: `x0-${j}-${k}`, v: [L(0, j, k), L(0, j, k + 1), L(0, j + 1, k + 1), L(0, j + 1, k)] });
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) faces.push({ id: `x1-${j}-${k}`, v: [L(nx, j, k), L(nx, j + 1, k), L(nx, j + 1, k + 1), L(nx, j, k + 1)] });
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) faces.push({ id: `y0-${i}-${k}`, v: [L(i, 0, k), L(i + 1, 0, k), L(i + 1, 0, k + 1), L(i, 0, k + 1)] });
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) faces.push({ id: `y1-${i}-${k}`, v: [L(i, ny, k), L(i, ny, k + 1), L(i + 1, ny, k + 1), L(i + 1, ny, k)] });
  return { vertices, faces };
}
function torus(R, r, na, nb) {
  const vertices = [], faces = [];
  for (let b = 0; b < nb; b++) for (let a = 0; a < na; a++) { const q = 2 * Math.PI * a / na, p = 2 * Math.PI * b / nb;
    vertices.push([(R + r * Math.cos(p)) * Math.cos(q), (R + r * Math.cos(p)) * Math.sin(q), r + r * Math.sin(p)]); }
  const V = (a, b) => (a % na) + na * (b % nb);
  for (let b = 0; b < nb; b++) for (let a = 0; a < na; a++) faces.push({ id: `ring-${a}-${b}`, v: [V(a, b), V(a + 1, b), V(a + 1, b + 1), V(a, b + 1)] });
  return { vertices, faces };
}
const areaVector = (P, v) => mul(cross(sub(P[v[2]], P[v[0]]), sub(P[v[3]], P[v[1]])), 0.5);
// Faces joined by edges into one region (or one body): the count of components of the face graph over shared edges.
function components(faces) {
  const byEdge = new Map(), parent = faces.map((_, i) => i), root = i => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  faces.forEach((f, i) => f.v.forEach((a, c) => { const k = key(a, f.v[(c + 1) % 4]); if (byEdge.has(k)) parent[root(i)] = root(byEdge.get(k)); else byEdge.set(k, i); }));
  return new Set(faces.map((_, i) => root(i))).size;
}
// A vertex whose faces meet only at a point: its incident faces do not form one fan over the edges at that vertex.
function pinched(faces) {
  const at = new Map(); faces.forEach((f, i) => f.v.forEach(v => { if (!at.has(v)) at.set(v, []); at.get(v).push(i); }));
  for (const [v, list] of at) {
    const fans = list.map(i => { const c = faces[i].v.indexOf(v); return [faces[i].v[(c + 1) % 4], faces[i].v[(c + 3) % 4]]; }), parent = list.map((_, i) => i), root = i => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    for (let a = 0; a < fans.length; a++) for (let b = a + 1; b < fans.length; b++) if (fans[a].some(w => fans[b].includes(w))) parent[root(a)] = root(b);
    if (new Set(list.map((_, i) => root(i))).size > 1) return v;
  }
  return null;
}
export function buildCage(surface) {
  const s = surface ?? {}, hasBox = s.box_m !== undefined, hasTorus = s.torus_m !== undefined;
  if (hasBox === hasTorus) refuse(hasBox ? 'torus_m' : 'box_m', hasBox ? 'box_m and torus_m are both given' : 'no primitive is given', 'give exactly one of box_m [X, Y, Z] and torus_m [R, r]');
  const d = s.divisions;
  let cage;
  if (hasBox) {
    if (!Array.isArray(s.box_m) || s.box_m.length !== 3 || !s.box_m.every(x => num(x, ...LIMITS.size_m))) refuse('box_m', 'each size must lie within 0.5 to 200 m', 'give three sizes in metres within those limits');
    if (!Array.isArray(d) || d.length !== 3 || !d.every(n => Number.isInteger(n) && n >= LIMITS.divisions[0] && n <= LIMITS.divisions[1])) refuse('divisions', 'a box takes three whole divisions from 1 to 12', 'give [nx, ny, nz] within 1 to 12');
    cage = box(...s.box_m, ...d);
  } else {
    const t = s.torus_m;
    if (!Array.isArray(t) || t.length !== 2 || !num(t[1], 0.25, 100) || !num(t[0], 0.25, 100) || !(t[1] < t[0])) refuse('torus_m', 'the tube radius r must satisfy 0.25 <= r < R <= 100 m', 'give [R, r] within those limits');
    if (!Array.isArray(d) || d.length !== 2 || !d.every(n => Number.isInteger(n) && n >= LIMITS.torus_divisions[0] && n <= LIMITS.torus_divisions[1])) refuse('divisions', 'a torus takes two whole divisions from 3 to 12', 'give [na, nb] within 3 to 12');
    cage = torus(...t, ...d);
  }
  if (s.extrude !== undefined) {
    if (!Array.isArray(s.extrude) || s.extrude.length < LIMITS.extrude[0] || s.extrude.length > LIMITS.extrude[1]) refuse('extrude', 'extrude takes 1 to 16 entries', 'list at most 16 {faces, by_m, scale} entries');
    s.extrude.forEach((e, n) => extrude(cage, e, n + 1));
  }
  if (s.remove !== undefined) {
    const gone = select(cage, s.remove, 'remove');
    if (gone.size === cage.faces.length) refuse('remove', 'every face would be removed', 'leave at least one face');
    cage.faces = cage.faces.filter(f => !gone.has(f.id));
    const v = pinched(cage.faces); if (v !== null) refuse('remove', `vertex ${v} would join faces only at a point`, 'remove a face next to it as well, or keep one');
    if (components(cage.faces) > 1) refuse('remove', 'the faces left form separate bodies', 'keep a band of faces joining them');
  }
  const sharp = new Set();
  if (s.crease !== undefined) {
    const G = select(cage, s.crease, 'crease'), owner = new Map();
    for (const f of cage.faces) f.v.forEach((a, c) => { const k = key(a, f.v[(c + 1) % 4]); if (!owner.has(k)) owner.set(k, []); owner.get(k).push(G.has(f.id)); });
    for (const [k, inG] of owner) if (inG.length === 2 && inG[0] !== inG[1]) sharp.add(k);
  }
  if (cage.faces.length > LIMITS.face_limit) refuse(s.extrude ? 'extrude' : 'divisions', `the cage would hold ${cage.faces.length} faces`, 'keep it to 400 faces');
  return { vertices: cage.vertices, faces: cage.faces, sharp: [...sharp].map(ends).sort((a, b) => a[0] - b[0] || a[1] - b[1]) };
}
function extrude(cage, e, n) {
  const k = 'extrude';
  if (!e || typeof e !== 'object') refuse(k, `entry ${n} is not an object`, 'give {faces, by_m, scale}');
  if (!num(e.by_m, -LIMITS.by_m, LIMITS.by_m) || e.by_m === 0) refuse(k, `entry ${n}: by_m must be nonzero within -50 to 50 m`, 'give the offset in metres');
  const scale = e.scale ?? 1; if (!num(scale, 0, LIMITS.scale) || scale === 0) refuse(k, `entry ${n}: scale must lie in (0, 4]`, 'give a positive scale, 1 for none');
  const ids = select(cage, e.faces, k), region = cage.faces.filter(f => ids.has(f.id));
  if (region.length === cage.faces.length) refuse(k, `entry ${n} selects the whole cage`, 'extrude part of it');
  if (components(region) > 1) refuse(k, `entry ${n}: the faces are not joined by edges`, 'extrude each joined group as its own entry');
  const P = cage.vertices, sum = region.reduce((acc, f) => add(acc, areaVector(P, f.v)), [0, 0, 0]), total = region.reduce((t, f) => t + len(areaVector(P, f.v)), 0);
  if (!(len(sum) > 1e-9 * total)) refuse(k, `entry ${n}: the face normals cancel`, 'select faces that face one way');
  const N = unit(sum), olds = [...new Set(region.flatMap(f => f.v))].sort((a, b) => a - b), c = mean(olds.map(v => P[v])), to = new Map();
  for (const v of olds) { to.set(v, P.length); P.push(add(add(c, mul(sub(P[v], c), scale)), mul(N, e.by_m))); }
  const inner = new Map(); for (const f of region) f.v.forEach((a, q) => { const kk = key(a, f.v[(q + 1) % 4]); inner.set(kk, (inner.get(kk) ?? 0) + 1); });
  const sides = [];
  for (const f of cage.faces) { if (!ids.has(f.id)) continue; const old = f.v;
    old.forEach((a, q) => { const b = old[(q + 1) % 4]; if (inner.get(key(a, b)) > 1) return; sides.push({ id: `${f.id}.e${n}.${q}`, v: [a, b, to.get(b), to.get(a)] }); });
    f.v = old.map(v => to.get(v)); }
  cage.faces.push(...sides);
}

// ---------- mesh, adjacency, vertex classes
export function meshOf(cage) {
  const crease = new Set((cage.sharp ?? []).map(([a, b]) => key(a, b)));
  return { P: cage.vertices.map(p => [...p]), F: cage.faces.map(f => [...f.v]), ids: cage.faces.map(f => f.id), crease, origin: cage.faces.map((_, f) => ({ face: f, corners: [[0, 0], [1, 0], [1, 1], [0, 1]] })) };
}
export function adjacency(mesh) {
  const edges = new Map(), vf = new Map();
  mesh.F.forEach((cyc, f) => cyc.forEach((v, c) => { if (!vf.has(v)) vf.set(v, []); vf.get(v).push({ f, c }); const k = key(v, cyc[(c + 1) % 4]); if (!edges.has(k)) edges.set(k, []); edges.get(k).push({ f, k: c }); }));
  return { edges, vf };
}
// n edges, nf faces, k sharp edges (creased or with one face) and the class of the contract's section 3.
export function vertexInfo(mesh, adj, v) {
  const around = adj.vf.get(v) ?? [], nbrs = new Set();
  for (const { f, c } of around) { const cyc = mesh.F[f]; nbrs.add(cyc[(c + 1) % 4]); nbrs.add(cyc[(c + 3) % 4]); }
  const edges = [...nbrs].sort((a, b) => a - b).map(w => { const k = key(v, w), faces = adj.edges.get(k).length; return { w, k, faces, sharp: faces === 1 || mesh.crease.has(k) }; });
  const sharp = edges.filter(e => e.sharp), n = edges.length, k = sharp.length, nf = around.length, boundary = edges.some(e => e.faces === 1);
  let cls = 'irregular';
  if (k === 0 && n === 4 && nf === 4) cls = 'smooth-regular';
  else if (k === 2 && boundary && n === 3 && nf === 2) cls = 'sharp-regular';
  else if (k === 2 && !boundary && n === 4 && nf === 4 && !around.some(({ f, c }) => { const cyc = mesh.F[f], two = [cyc[(c + 1) % 4], cyc[(c + 3) % 4]]; return two.includes(sharp[0].w) && two.includes(sharp[1].w); })) cls = 'sharp-regular';
  return { v, n, nf, k, boundary, cls, edges, sharp: sharp.map(e => e.w), around };
}
// Edge neighbours e_i and diagonal vertices f_i, counter-clockwise seen from outside, for a vertex with a closed fan.
function ring(mesh, info) {
  const byNext = new Map(info.around.map(({ f, c }) => [mesh.F[f][(c + 1) % 4], { f, c }])); let cur = info.around.reduce((a, b) => (b.f < a.f ? b : a)), e = [], d = [];
  for (let i = 0; i < info.nf; i++) { const cyc = mesh.F[cur.f]; e.push(cyc[(cur.c + 1) % 4]); d.push(cyc[(cur.c + 2) % 4]); cur = byNext.get(cyc[(cur.c + 3) % 4]); if (!cur) return null; }
  return { e, f: d };
}

// ---------- the rules (section 3); mutants replace these
export const RULES = {
  edge: ({ a, b, faces, sharp }) => (sharp ? mul(add(a, b), 0.5) : mul(add(add(a, b), add(faces[0], faces[1])), 0.25)),
  vertex: ({ P, Q, M, n, k, A, B }) => (k <= 1 ? mul(add(add(Q, mul(M, 2)), mul(P, n - 3)), 1 / n) : k === 2 ? mul(add(add(A, B), mul(P, 6)), 1 / 8) : P),
};
// One step. With `complete` (a set of vertex indices) only the points those vertices need are made and only the children at
// their corners are kept: then every face around a kept child's vertices is present, which is what the local descent needs.
export function refine(mesh, complete = null, rules = RULES) {
  const adj = adjacency(mesh), done = complete ?? new Set(adj.vf.keys()), P = [], F = [], crease = new Set(), origin = mesh.origin ? [] : null, child = new Map();
  const needF = complete ? [...new Set([...done].flatMap(v => (adj.vf.get(v) ?? []).map(x => x.f)))].sort((a, b) => a - b) : mesh.F.map((_, f) => f);
  const fp = new Map(), ep = new Map(), vp = new Map();
  for (const f of needF) { fp.set(f, P.length); P.push(mean(mesh.F[f].map(v => mesh.P[v]))); }
  for (const f of needF) mesh.F[f].forEach((a, c) => { const b = mesh.F[f][(c + 1) % 4], k = key(a, b); if (ep.has(k) || (!done.has(a) && !done.has(b))) return;
    const on = adj.edges.get(k), sharp = on.length === 1 || mesh.crease.has(k);
    ep.set(k, P.length); P.push(rules.edge({ a: mesh.P[a], b: mesh.P[b], faces: on.map(o => P[fp.get(o.f)]), sharp, boundary: on.length === 1 })); });
  for (const v of [...done].sort((a, b) => a - b)) { const info = vertexInfo(mesh, adj, v); if (!info.nf) continue;
    const Q = mean(info.around.map(x => P[fp.get(x.f)])), M = mean(info.edges.map(e => mul(add(mesh.P[v], mesh.P[e.w]), 0.5))), [A, B] = info.sharp.map(w => mesh.P[w]);
    vp.set(v, P.length); P.push(rules.vertex({ P: mesh.P[v], Q, M, n: info.n, k: info.k, A, B, info })); }
  for (const f of needF) { const cyc = mesh.F[f];
    for (let c = 0; c < 4; c++) { const v = cyc[c]; if (!done.has(v)) continue;
      child.set(f * 4 + c, F.length); F.push([vp.get(v), ep.get(key(v, cyc[(c + 1) % 4])), fp.get(f), ep.get(key(cyc[(c + 3) % 4], v))]);
      if (origin) { const o = mesh.origin[f], C = o.corners, h = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        origin.push({ face: o.face, corners: [C[c], h(C[c], C[(c + 1) % 4]), h(h(C[0], C[2]), h(C[1], C[3])), h(C[(c + 3) % 4], C[c])] }); } } }
  for (const [k, e] of ep) if (mesh.crease.has(k)) for (const v of ends(k)) if (vp.has(v)) crease.add(key(vp.get(v), e));
  return { P, F, crease, origin, vp, child, ids: null };
}
// The faces around a set of vertices, renumbered: the neighbourhood a local step needs.
function around(mesh, verts) {
  const adj = adjacency(mesh), faces = [...new Set(verts.flatMap(v => (adj.vf.get(v) ?? []).map(x => x.f)))].sort((a, b) => a - b), map = new Map(), P = [];
  const id = v => { if (!map.has(v)) { map.set(v, P.length); P.push(mesh.P[v]); } return map.get(v); };
  const F = faces.map(f => mesh.F[f].map(id)), crease = new Set();
  for (const k of mesh.crease) { const [a, b] = ends(k); if (map.has(a) && map.has(b)) crease.add(key(map.get(a), map.get(b))); }
  return { mesh: { P, F, crease }, faceOf: f => faces.indexOf(f), vert: v => map.get(v) };
}

// ---------- masks (section 3, "Limit masks at cage vertices")
export const A_n = n => 1 + Math.cos(2 * Math.PI / n) + Math.cos(Math.PI / n) * Math.sqrt(2 * (9 + Math.cos(2 * Math.PI / n)));
export function maskPoint(mesh, v, adj = adjacency(mesh)) {
  const info = vertexInfo(mesh, adj, v), P = mesh.P[v];
  if (info.k >= 3) return P;
  if (info.k === 2) return mul(add(add(mesh.P[info.sharp[0]], mesh.P[info.sharp[1]]), mul(P, 4)), 1 / 6);
  if (info.k === 1) return vertexLimit(mesh, v);   // a dart: the contract gives no mask, and its crease rule never makes one (section 1)
  const r = ring(mesh, info), n = info.n;
  return mul(add(add(mul(P, n * n), mul(r.e.reduce((s, x) => add(s, mesh.P[x]), [0, 0, 0]), 4)), r.f.reduce((s, x) => add(s, mesh.P[x]), [0, 0, 0])), 1 / (n * (n + 5)));
}
export function maskTangents(mesh, v, adj = adjacency(mesh)) {
  const info = vertexInfo(mesh, adj, v); if (info.k !== 0) return null;
  const r = ring(mesh, info), n = info.n, An = A_n(n), cs = i => Math.cos(2 * Math.PI * i / n), t1 = [0, 0, 0], t2 = [0, 0, 0];
  for (let i = 0; i < n; i++) { const e = mesh.P[r.e[i]], f = mesh.P[r.f[i]];
    for (let q = 0; q < 3; q++) { t1[q] += An * cs(i) * e[q] + (cs(i) + cs(i + 1)) * f[q]; t2[q] += An * cs(i - 1) * e[q] + (cs(i - 1) + cs(i)) * f[q]; } }
  return [t1, t2];
}
export function maskNormal(mesh, v, adj = adjacency(mesh)) { const t = maskTangents(mesh, v, adj); return t ? unit(cross(t[0], t[1])) : null; }
// The limit of one vertex with no mask: refine its own ring `levels` times (each step keeps only the children at the vertex).
export function vertexLimit(mesh, v, levels = 60, rules = RULES) {
  let { mesh: m, vert } = around(mesh, [v]), at = vert(v);
  for (let i = 0; i < levels; i++) { const r = refine(m, new Set([at]), rules); at = r.vp.get(at); m = { P: r.P, F: r.F, crease: r.crease }; }
  return m.P[at];
}

// ---------- regular faces and windows
export function faceRegular(mesh, adj, f) {
  const cls = mesh.F[f].map(v => vertexInfo(mesh, adj, v).cls);
  if (cls.every(c => c === 'smooth-regular')) return { side: -1 };
  for (let k = 0; k < 4; k++) { const a = mesh.F[f][k], b = mesh.F[f][(k + 1) % 4], e = key(a, b);
    if (cls[k] === 'sharp-regular' && cls[(k + 1) % 4] === 'sharp-regular' && cls[(k + 2) % 4] === 'smooth-regular' && cls[(k + 3) % 4] === 'smooth-regular' && (adj.edges.get(e).length === 1 || mesh.crease.has(e))) return { side: k }; }
  return null;
}
// W[a][b], a along s and b along t; v0..v3 at W[1][1], W[2][1], W[2][2], W[1][2]. Across edge k the neighbour's cycle reads
// (v[k+1], v[k], x, y): x lies beyond v[k] and y beyond v[k+1]. The corner beyond v[k] is the far vertex of the face that
// shares the edge (v[k], x). On the sharp side the row beyond is 2 W[on the edge] - W[one row inside] (contract section 3).
const BEYOND = [[[1, 0], [2, 0]], [[3, 1], [3, 2]], [[2, 3], [1, 3]], [[0, 2], [0, 1]]], CORNER = [[0, 0], [3, 0], [3, 3], [0, 3]];
export function windowOf(mesh, adj, f, reg = faceRegular(mesh, adj, f), { reflect = true } = {}) {
  if (!reg) return null;
  const cyc = mesh.F[f], W = [0, 1, 2, 3].map(() => [null, null, null, null]), other = (k, not) => adj.edges.get(k).find(o => o.f !== not);
  W[1][1] = mesh.P[cyc[0]]; W[2][1] = mesh.P[cyc[1]]; W[2][2] = mesh.P[cyc[2]]; W[1][2] = mesh.P[cyc[3]];
  for (let k = 0; k < 4; k++) { if (k === reg.side) continue;
    const a = cyc[k], b = cyc[(k + 1) % 4], g = other(key(a, b), f); if (!g) return null;
    const gc = mesh.F[g.f], p = gc.indexOf(b), x = gc[(p + 2) % 4], y = gc[(p + 3) % 4];
    W[BEYOND[k][0][0]][BEYOND[k][0][1]] = mesh.P[x]; W[BEYOND[k][1][0]][BEYOND[k][1][1]] = mesh.P[y];
    if (k === (reg.side + 1) % 4 && reg.side >= 0) continue;   // the corner beyond v[k] lies in the reflected row
    const d = other(key(a, x), g.f); if (!d) return null; const dc = mesh.F[d.f];
    W[CORNER[k][0]][CORNER[k][1]] = mesh.P[dc[(dc.indexOf(a) + 2) % 4]];
  }
  if (reg.side >= 0) { const k = reg.side;
    for (let i = 0; i < 4; i++) { const [out, on, inn] = k === 0 ? [[i, 0], [i, 1], [i, 2]] : k === 1 ? [[3, i], [2, i], [1, i]] : k === 2 ? [[i, 3], [i, 2], [i, 1]] : [[0, i], [1, i], [2, i]];
      W[out[0]][out[1]] = reflect ? sub(mul(W[on[0]][on[1]], 2), W[inn[0]][inn[1]]) : W[on[0]][on[1]]; } }
  return W;
}
const B0 = s => [(1 - s) ** 3 / 6, (3 * s ** 3 - 6 * s ** 2 + 4) / 6, (-3 * s ** 3 + 3 * s ** 2 + 3 * s + 1) / 6, s ** 3 / 6];
const B1 = s => [-((1 - s) ** 2) / 2, (3 * s * s - 4 * s) / 2, (-3 * s * s + 2 * s + 1) / 2, s * s / 2];
const B2 = s => [1 - s, 3 * s - 2, -3 * s + 1, s];
const sum2 = (W, bs, bt) => { const out = [0, 0, 0]; for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { const k = bs[a] * bt[b]; out[0] += k * W[a][b][0]; out[1] += k * W[a][b][1]; out[2] += k * W[a][b][2]; } return out; };
export function bspline(W, s, t) {
  return { p: sum2(W, B0(s), B0(t)), su: sum2(W, B1(s), B0(t)), sv: sum2(W, B0(s), B1(t)), suu: sum2(W, B2(s), B0(t)), suv: sum2(W, B1(s), B1(t)), svv: sum2(W, B0(s), B2(t)) };
}
// The contract's comparator: W at rows and columns 3 to 6 of a 10 x 10 clamped net, read by the existing patch evaluator at
// ((3 + s) / 7, (3 + t) / 7). The other 84 points are arbitrary finite points away from the window.
export function comparator(W, s, t) {
  const control = Array.from({ length: 10 }, (_, i) => Array.from({ length: 10 }, (_, j) => (i >= 3 && i <= 6 && j >= 3 && j <= 6 ? W[i - 3][j - 3] : [i * 1.7 - 40, j * 2.3 + 11, (i * j) % 7 - 50])));
  return patchPoint({ control }, (3 + s) / 7, (3 + t) / 7);
}

// ---------- evaluation by local refinement (the stub product)
const QUAD = (u, v) => (u > 0.5 ? (v > 0.5 ? 2 : 1) : v > 0.5 ? 3 : 0);   // the lower child on a tie
const CHILD = [(u, v) => [2 * u, 2 * v], (u, v) => [2 * v, 2 * (1 - u)], (u, v) => [2 * (1 - u), 2 * (1 - v)], (u, v) => [2 * (1 - v), 2 * u]];
const ROT = [[[1, 0], [0, 1]], [[0, -1], [1, 0]], [[-1, 0], [0, -1]], [[0, 1], [-1, 0]]], CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];
const mat = (A, B) => [[A[0][0] * B[0][0] + A[0][1] * B[1][0], A[0][0] * B[0][1] + A[0][1] * B[1][1]], [A[1][0] * B[0][0] + A[1][1] * B[1][0], A[1][0] * B[0][1] + A[1][1] * B[1][1]]];
export const CUT = 2 ** -40;
// Derivatives with respect to the original face's (s, t): (s, t) = O + J (u, v), so d/d(s,t) = K^T d/d(u,v) with K = J^-1.
function toFace(d, J) {
  const det = J[0][0] * J[1][1] - J[0][1] * J[1][0], K = [[J[1][1] / det, -J[0][1] / det], [-J[1][0] / det, J[0][0] / det]], D1 = [d.su, d.sv], D2 = [[d.suu, d.suv], [d.suv, d.svv]];
  const one = c => add(mul(D1[0], K[0][c]), mul(D1[1], K[1][c])), two = (c, e) => { let o = [0, 0, 0]; for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) o = add(o, mul(D2[a][b], K[a][c] * K[b][e])); return o; };
  return { p: d.p, su: one(0), sv: one(1), suu: two(0, 0), suv: two(0, 1), svv: two(1, 1) };
}
export function principal(d) {
  const nn = cross(d.su, d.sv), n = mul(nn, 1 / len(nn)), E = dot(d.su, d.su), F = dot(d.su, d.sv), G = dot(d.sv, d.sv), L = dot(d.suu, n), M = dot(d.suv, n), N = dot(d.svv, n), w = E * G - F * F;
  const K = (L * N - M * M) / w, H = (E * N - 2 * F * M + G * L) / (2 * w), r = Math.sqrt(Math.max(0, H * H - K));
  return { gauss_per_m2: K, k1_per_m: H - r, k2_per_m: H + r };
}
export function evaluate(mesh0, f0, s, t, { rules = RULES, window = windowOf, cut = CUT, maxLevel = 64 } = {}) {
  let local = around(mesh0, mesh0.F[f0]), mesh = local.mesh, f = local.faceOf(f0), u = s, v = t, O = [0, 0], J = [[1, 0], [0, 1]];
  for (let L = 0; L <= maxLevel; L++) {
    const adj = adjacency(mesh), cyc = mesh.F[f];
    for (let c = 0; c < 4; c++) if (Math.max(Math.abs(u - CORNERS[c][0]), Math.abs(v - CORNERS[c][1])) * 2 ** -L <= cut) {
      const info = vertexInfo(mesh, adj, cyc[c]); if (info.cls !== 'irregular') continue;
      return { p: maskPoint(mesh, cyc[c], adj), n: maskNormal(mesh, cyc[c], adj), irregular: { edges: info.n, sharp: info.k }, mesh, at: cyc[c] };
    }
    const reg = faceRegular(mesh, adj, f);
    if (reg) { const W = window(mesh, adj, f, reg); if (W) { const d = toFace(bspline(W, u, v), J), nn = cross(d.su, d.sv); return { ...d, n: mul(nn, 1 / len(nn)) }; } }
    const r = refine(mesh, new Set(cyc), rules), q = QUAD(u, v), cf = r.child.get(f * 4 + q);
    O = [O[0] + J[0][0] * CORNERS[q][0] + J[0][1] * CORNERS[q][1], O[1] + J[1][0] * CORNERS[q][0] + J[1][1] * CORNERS[q][1]];
    J = mat(J, ROT[q]).map(row => row.map(x => x / 2)); [u, v] = CHILD[q](u, v);
    local = around({ P: r.P, F: r.F, crease: r.crease }, r.F[cf]); mesh = local.mesh; f = local.faceOf(cf);
  }
  throw Error('cage evaluation did not reach a regular face');
}

// ---------- whole-cage refinement, volume, topology
export function refineTo(mesh, levels, rules = RULES) { const out = [mesh]; for (let i = 0; i < levels; i++) out.push({ ...refine(out.at(-1), null, rules) }); return out; }
export function signedVolume(mesh) {
  let V = 0; for (const [a, b, c, d] of mesh.F) { const A = mesh.P[a]; V += dot(A, cross(mesh.P[b], mesh.P[c])) + dot(A, cross(mesh.P[c], mesh.P[d])); }
  return V / 6;
}
// Every edge on two faces that traverse it in opposite senses (closed and oriented); the edges on one face; the edges with a
// fault: on three or more faces, or on two that traverse it the same way.
export function edgeCensus(mesh) {
  const adj = adjacency(mesh); let boundary = 0, bad = 0;
  for (const [, on] of adj.edges) { if (on.length === 1) boundary++; else if (on.length > 2) bad++; else { const [x, y] = on; if (mesh.F[x.f][x.k] === mesh.F[y.f][y.k]) bad++; } }
  return { edges: adj.edges.size, boundary, bad, closed: boundary === 0 && bad === 0 };
}
export function topology(cage) {
  const mesh = meshOf(cage), adj = adjacency(mesh), V = adj.vf.size, E = adj.edges.size, F = mesh.F.length, link = new Map();
  for (const [k, on] of adj.edges) if (on.length === 1) for (const v of ends(k)) link.set(v, [...(link.get(v) ?? []), ...ends(k).filter(w => w !== v)]);
  const seen = new Set(); let openings = 0;
  for (const v of link.keys()) { if (seen.has(v)) continue; openings++; const stack = [v]; while (stack.length) { const x = stack.pop(); if (seen.has(x)) continue; seen.add(x); stack.push(...link.get(x)); } }
  return { V, E, F, openings, handles: (2 - openings - (V - E + F)) / 2, closed: openings === 0 };
}
// Volume of a closed cage: the signed volume of the level-k refinements and Richardson's step at the measured ratio 1/4.
export function volumeOf(cage, levels = 5) {
  const meshes = refineTo(meshOf(cage), levels), V = meshes.map(signedVolume), d = V.slice(1).map((x, i) => x - V[i]);
  return { levels: V, ratios: d.slice(1).map((x, i) => x / d[i]), extrapolated: (4 * V.at(-1) - V.at(-2)) / 3 };
}

// ---------- the stub product's probes (contract section 4), built on the evaluator above
const memo = new Map();
function cached(surface) { const k = JSON.stringify(surface); let c = memo.get(k); if (!c) { if (memo.size > 64) memo.clear(); const cage = buildCage(surface), mesh = meshOf(cage); c = { cage, mesh, adj: adjacency(mesh), ids: new Map(cage.faces.map((f, i) => [f.id, i])) }; memo.set(k, c); } return c; }
const faceIndex = (c, id) => { const f = c.ids.get(id); if (f === undefined) throw Error(`cage.point: no live face ${String(id).slice(0, 40)}`); return f; };
export function cageProbes(opts = {}) {
  const at = (i, extra) => { const c = cached(i.surface), f = faceIndex(c, i.face); return evaluate(c.mesh, f, i.at[0], i.at[1], { ...opts, ...extra }); };
  return {
    'cage.build': i => structuredClone(cached(i.surface).cage),
    'cage.point': i => at(i).p,
    'cage.normal': i => { const e = at(i); if (e.n) return e.n; const c = cached(i.surface), f = faceIndex(c, i.face), h = 2 ** -30, [s, t] = i.at;   // one-sided at a sharp corner
      return evaluate(c.mesh, f, s + (s < 0.5 ? h : -h), t + (t < 0.5 ? h : -h), opts).n; },
    'cage.curvature': i => { const e = at(i); return e.irregular ? { flag: 'irregular', vertex: e.at, edges: e.irregular.edges } : principal(e); },
    'cage.vertex': i => { const c = cached(i.surface), info = vertexInfo(c.mesh, c.adj, i.vertex); return { p: maskPoint(c.mesh, i.vertex, c.adj), n: info.k === 0 ? maskNormal(c.mesh, i.vertex, c.adj) : null, class: info.cls, edges: info.n }; },
    'cage.measure': i => { const c = cached(i.surface), t = topology(c.cage); return { closed: t.closed, openings: t.openings, handles: t.handles, volume_m3: t.closed ? volumeOf(c.cage).extrapolated : null }; },
  };
}

// ---------- reference cages (stage9-plan.md, package 1)
const BOX321 = { kind: 'cage', box_m: [9, 6, 3], divisions: [3, 2, 1] }, BOX331 = { kind: 'cage', box_m: [9, 9, 3], divisions: [3, 3, 1], extrude: [{ faces: ['top-1-1'], by_m: 3, scale: 0.6 }] };
export const REFERENCE_CAGES = {
  'torus-6x4': { kind: 'cage', torus_m: [6, 2], divisions: [6, 4] },
  'box-3-2-1': BOX321,
  'cube-1-1-1': { kind: 'cage', box_m: [4, 4, 4], divisions: [1, 1, 1] },
  'box-3-2-1-open-bottom': { ...BOX321, remove: ['bottom-*'] },
  'box-3-3-2-skylight': { kind: 'cage', box_m: [9, 9, 6], divisions: [3, 3, 2], remove: ['top-1-1'] },
  'box-3-3-1-branch': BOX331,
  'box-3-3-1-branch-creased': { ...BOX331, crease: ['top-*'] },
};
export const CORE_CAGES = ['torus-6x4', 'box-3-2-1', 'cube-1-1-1', 'box-3-2-1-open-bottom', 'box-3-3-2-skylight'];

// ---------- shared by the stage rows (checks/stage/cage-*.mjs)
// The reference cages a row reads, built once per process by the judge's replay: the judge's mesh, its whole-cage refinements
// to `levels`, and the scale of its tolerances (the largest coordinate magnitude, at least 1).
const refMemo = new Map();
export function referenceSet(names = Object.keys(REFERENCE_CAGES)) {
  return names.map(name => { if (!REFERENCE_CAGES[name]) throw Error(`no reference cage ${name}`); let r = refMemo.get(name);
    if (!r) { const surface = REFERENCE_CAGES[name], cage = buildCage(surface), mesh = meshOf(cage), adj = adjacency(mesh);
      r = { name, surface, cage, mesh, adj, scale: Math.max(1, ...cage.vertices.flat().map(Math.abs)), topo: topology(cage) }; refMemo.set(name, r); }
    return r; });
}
// Whole-cage refinements of a reference cage, kept: level k holds the vertex at each dyadic parameter i / 2^k of each face.
export function levelsOf(ref, levels) { if (!ref.levels || ref.levels.length <= levels) ref.levels = refineTo(ref.mesh, levels); return ref.levels; }
// The level-2 vertex at the parameter (i/4, j/4) of each original face, and the same parameters at level 1 (i, j even).
export function latticeOf(ref) {
  if (ref.lattice) return ref.lattice;
  const [, m1, m2] = levelsOf(ref, 2), at = (m, f, i, j) => { let w = null; m.F.forEach((cyc, ff) => { if (m.origin[ff].face === f) cyc.forEach((x, c) => { const o = m.origin[ff].corners[c]; if (o[0] === i / 4 && o[1] === j / 4) w = x; }); }); return w; };
  ref.lattice = ref.mesh.F.flatMap((_, f) => Array.from({ length: 25 }, (_, q) => { const i = q % 5, j = Math.floor(q / 5); return { f, i, j, v2: at(m2, f, i, j), v1: i % 2 || j % 2 ? null : at(m1, f, i, j) }; }));
  return ref.lattice;
}
// A probe call that cannot throw: a refusal or a crash is a wrong answer, not a broken row.
export function ask(probes, name, input) {
  const f = probes[name]; if (typeof f !== 'function') return { ok: false, note: `no probe ${name}` };
  try { return { ok: true, value: f(structuredClone(input)) }; } catch (error) { return { ok: false, note: String(error?.message).slice(0, 80) }; }
}
export const isPoint = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
export const pointDiff = (got, want) => (isPoint(got) ? len(sub(got, want)) : Infinity);
// Per cage, the share of its items within tolerance through a ramp from `bad_share` to 1, so that one wrong face among twenty
// scores low; the row blends the cages with weight on the lowest. Cages with no item to check are left out.
export function rowScore(perCage, params, ramp, blend, mix) {
  const counted = perCage.filter(c => c.items > 0); if (!counted.length) return null;
  const scores = counted.map(c => Math.min(...c.shares.map(s => ramp(s, params.bad_share, 1))));
  return { score: blend(scores, mix), cages: counted.map((c, k) => ({ name: c.name, items: c.items, score: scores[k], first: c.first })) };
}
// The ring of a smooth vertex, for mutants that rewrite a mask; and the mask read after `levels` steps of the vertex's own ring
// (equal to the mask at the vertex itself when the rules and the mask agree: the invariance the contract asks to confirm).
export function ringOf(mesh, adj, v) { return ring(mesh, vertexInfo(mesh, adj, v)); }
export function maskAfter(mesh, v, levels, rules = RULES) {
  let { mesh: m, vert } = around(mesh, [v]), at = vert(v);
  for (let i = 0; i < levels; i++) { const r = refine(m, new Set([at]), rules); at = r.vp.get(at); m = { P: r.P, F: r.F, crease: r.crease }; }
  return maskPoint(m, at);
}
// n/a while the product exports no cage probe (and always on the stub, which stands in for a product that is not there).
export const hasCageProbes = loaded => loaded.source !== 'stub' && Object.keys(loaded.probes).some(k => k.startsWith('cage.'));
export function rowReport(r, what) {
  const low = r.cages.filter(c => c.score < 1), cut = (text, n) => (Buffer.byteLength(text) <= n ? text : text.slice(0, n - 3) + '...');
  return { score: r.score, evidence: { cages: r.cages.length, items: r.cages.reduce((n, c) => n + c.items, 0), below_1: low.slice(0, 4).map(c => `${c.name}=${c.score.toFixed(3)}`), first: low[0]?.first ? cut(String(low[0].first), 140) : null },
    fix: low.length ? cut(`${what} on ${low.slice(0, 3).map(c => c.name).join(', ')} (judge/lib/cage.mjs REFERENCE_CAGES); first: ${low[0].first}`, 240) : '' };
}

// ---------- direct calls for fixtures/measure.cases.json (selftest part 6): each pins a hand-worked figure or a comparison
// between two routes that share no formula (masks against the iterated ring; windows against the ring; the extrapolated
// volume against exact Gauss quadrature of the limit surface, 5 x 5 points being exact on a bicubic piece)
const G5 = [[-0.906179845938664, 0.2369268850561891], [-0.5384693101056831, 0.4786286704993665], [0, 0.5688888888888889], [0.5384693101056831, 0.4786286704993665], [0.906179845938664, 0.2369268850561891]];
const refOf = name => referenceSet([name])[0];
const level2At = ref => { const m2 = levelsOf(ref, 2)[2], at = new Map(); m2.F.forEach((cyc, f) => cyc.forEach((v, c) => at.set(`${m2.origin[f].face}:${m2.origin[f].corners[c]}`, v))); return { m2, a2: adjacency(m2), at }; };
export const CAGE_MEASURES = {
  cageCounts: s => { const c = buildCage(s); return { vertices: c.vertices.length, faces: c.faces.length, sharp: c.sharp.length }; },
  cageFaces: (s, from, to) => buildCage(s).faces.slice(from, to),
  cageVertex: (s, i) => buildCage(s).vertices[i],
  cageSharp: (s, from, to) => buildCage(s).sharp.slice(from, to),
  cageTopology: s => topology(buildCage(s)),
  cageMask: (s, v) => { const m = meshOf(buildCage(s)); return maskPoint(m, v); },
  cageMaskNormal: (s, v) => { const m = meshOf(buildCage(s)); return maskNormal(m, v); },
  cageRingLimit: (s, v) => vertexLimit(meshOf(buildCage(s)), v),
  cageA: n => A_n(n),
  cageMaskInvariance: (name, levels) => { const r = refOf(name); return Math.max(...[...r.adj.vf.keys()].map(v => len(sub(maskAfter(r.mesh, v, levels), maskPoint(r.mesh, v, r.adj))))); },
  cageWindowVsRing: name => { const r = refOf(name), { m2, at } = level2At(r); let d = 0, faces = 0;
    r.mesh.F.forEach((_, f) => { const reg = faceRegular(r.mesh, r.adj, f); if (!reg) return; faces++; const W = windowOf(r.mesh, r.adj, f, reg);
      for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) d = Math.max(d, len(sub(bspline(W, i / 4, j / 4).p, vertexLimit(m2, at.get(`${f}:${i / 4},${j / 4}`), 40)))); });
    return { faces, d }; },
  cageComparator: name => { const r = refOf(name); let d = 0;
    r.mesh.F.forEach((_, f) => { const reg = faceRegular(r.mesh, r.adj, f); if (!reg) return; const W = windowOf(r.mesh, r.adj, f, reg); for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) d = Math.max(d, len(sub(bspline(W, i / 8, j / 8).p, comparator(W, i / 8, j / 8)))); });
    return d; },
  cageEvaluator: name => { const r = refOf(name), { m2, a2, at } = level2At(r); let d = 0;
    r.mesh.F.forEach((_, f) => { for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) d = Math.max(d, len(sub(evaluate(r.mesh, f, i / 4, j / 4).p, maskPoint(m2, at.get(`${f}:${i / 4},${j / 4}`), a2)))); });
    return d; },
  // The window normal at 2^-m along each incident face's diagonal against the mask normal, m = 8, 12, 16, 20: it must fall at
  // every step and end within the contract's 1e-3 (the tangent mask is recalled; this is the evidence that it is the tangent plane).
  cageNormalApproach: (name, v) => { const r = refOf(name), info = vertexInfo(r.mesh, r.adj, v), N = maskNormal(r.mesh, v, r.adj), C = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const a = [8, 12, 16, 20].map(m => Math.max(...info.around.map(({ f, c }) => { const h = 2 ** -m; return angle(evaluate(r.mesh, f, ...C[c].map(x => (x ? 1 - h : h))).n, N); })));
    return { edges: info.n, falls: a.every((x, i) => i === 0 || x < a[i - 1] / 4), within: a[3] <= 1e-3 }; },
  // Principal curvatures from the evaluator's own second derivatives (carried through the rotated, halved parameters of each
  // child) against central differences of its points (lib/patch.mjs fdCurvature, h = 1e-3), with the signs of the convention.
  cageCurvature: (name, face, s, t) => { const r = refOf(name), f = r.cage.faces.findIndex(x => x.id === face), k = principal(evaluate(r.mesh, f, s, t));
    const fd = fdCurvature((u, v) => evaluate(r.mesh, f, u, v).p, s, t), kmax = Math.max(Math.abs(k.k1_per_m), Math.abs(k.k2_per_m));
    return { gauss: Math.abs(k.gauss_per_m2 - fd.gauss_per_m2) <= 1e-4 * Math.abs(fd.gauss_per_m2), kmax: Math.abs(kmax - fd.k_max_per_m) <= 1e-4 * fd.k_max_per_m, k1_negative: k.k1_per_m < 0, k2_negative: k.k2_per_m < 0, gauss_negative: k.gauss_per_m2 < 0 }; },
  // Exact on a cage whose faces are all regular (a torus): Gauss 5 x 5 per face of S . (S_s x S_t) / 3.
  cageVolumeCheck: name => { const r = refOf(name); let V = 0;
    r.mesh.F.forEach((_, f) => { const W = windowOf(r.mesh, r.adj, f); if (!W) throw Error('cageVolumeCheck: a face is not regular');
      for (const [x, wx] of G5) for (const [y, wy] of G5) { const d = bspline(W, (x + 1) / 2, (y + 1) / 2); V += wx * wy / 4 * dot(d.p, cross(d.su, d.sv)) / 3; } });
    const e = volumeOf(r.cage); return { within: Math.abs(e.extrapolated - V) <= 1e-5 * V, ratios: e.ratios.every(q => q > 0.15 && q <= 0.3) }; },
};
