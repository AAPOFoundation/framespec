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
import { boxIndex } from './spatial.mjs';

const BIG = 2097152, key = (a, b) => (a < b ? a * BIG + b : b * BIG + a), ends = k => [Math.floor(k / BIG), k % BIG];
const unit = a => mul(a, 1 / len(a)), mean = list => mul(list.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / list.length);
export const angle = (a, b) => Math.atan2(len(cross(a, b)), dot(a, b));
const refuse = (k, what, fix) => { throw Error(`design_new.surface.${k}: ${what}; ${fix}`); };
const LIMITS = { face_limit: 400, size_m: [0.5, 200], divisions: [1, 12], torus_divisions: [3, 12], extrude: [1, 16], by_m: 50, scale: 4 };
// Names the contract left open, settled by fs-judge19 (judge/CAGE-CONTRACT-NOTES.md); the product uses these strings exactly.
//   VERTEX_CLASSES   cage.vertex `class` (contract section 3)
//   IRREGULAR_KINDS  `class` of an entry in measurements.irregular.tightest, by the number k of sharp edges at the vertex:
//                    smooth (0, an extraordinary vertex: the contract's own example), dart (1), crease (2), corner (3 or more)
//   faceLimitKey     the refusal key of the 400-face limit: `extrude` when the input extrudes, otherwise `divisions`
export const VERTEX_CLASSES = Object.freeze(['smooth-regular', 'sharp-regular', 'irregular']);
export const IRREGULAR_KINDS = Object.freeze(['smooth', 'dart', 'crease', 'corner']);
export const irregularKind = k => IRREGULAR_KINDS[Math.min(k, 3)];
export const faceLimitKey = surface => (surface?.extrude !== undefined ? 'extrude' : 'divisions');
export const CAGE_LIMITS = Object.freeze({ ...LIMITS });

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
  if (cage.faces.length > LIMITS.face_limit) refuse(faceLimitKey(s), `the cage would hold ${cage.faces.length} faces`, 'keep it to 400 faces');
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
// fs-judge21: `memo` (a Map the caller owns, one per cage document) keeps the descent as a tree keyed by `key` (the face; f0 by
// default) and the quadrant path: each node holds a level's neighbourhood, its adjacency, the classes of its corners, its window
// and its refinement, all pure functions of the node's mesh, so a repeated evaluation near one vertex reads them instead of
// refining the neighbourhood again. Everything that depends on (s, t) (the corner test, u, v, O, J, the bicubic and toFace) is
// still computed on every call in the same order, so a cached evaluation is the uncached one to the bit. A memo belongs to the
// mesh it was first used with: the caller never hands one memo two documents (selftest measure case cage-skin-cache-per-document, sentinel cage-skin-cache-key).
// Replaced rules or windows (the mutants) never use it.
export const EVAL_MEMO_NODES = 20000;
const nodeOf = (mesh, f) => ({ mesh, f, adj: null, info: [], reg: undefined, W: undefined, r: null, kids: [] });
export function evaluate(mesh0, f0, s, t, { rules = RULES, window = windowOf, cut = CUT, maxLevel = 64, memo = null, key = f0 } = {}) {
  const keep = memo !== null && rules === RULES && window === windowOf;
  let node = null;
  if (keep) { if ((memo.nodes ?? 0) >= EVAL_MEMO_NODES) { memo.clear(); memo.nodes = 0; } node = memo.get(key); if (!node) { const local = around(mesh0, mesh0.F[f0]); node = nodeOf(local.mesh, local.faceOf(f0)); memo.set(key, node); memo.nodes = (memo.nodes ?? 0) + 1; } }
  let local = node ? null : around(mesh0, mesh0.F[f0]), mesh = node ? node.mesh : local.mesh, f = node ? node.f : local.faceOf(f0), u = s, v = t, O = [0, 0], J = [[1, 0], [0, 1]];
  for (let L = 0; L <= maxLevel; L++) {
    const adj = node ? (node.adj ??= adjacency(mesh)) : adjacency(mesh), cyc = mesh.F[f];
    for (let c = 0; c < 4; c++) if (Math.max(Math.abs(u - CORNERS[c][0]), Math.abs(v - CORNERS[c][1])) * 2 ** -L <= cut) {
      const info = node ? (node.info[c] ??= vertexInfo(mesh, adj, cyc[c])) : vertexInfo(mesh, adj, cyc[c]); if (info.cls !== 'irregular') continue;
      if (!node) return { p: maskPoint(mesh, cyc[c], adj), n: maskNormal(mesh, cyc[c], adj), irregular: { edges: info.n, sharp: info.k }, mesh, at: cyc[c] };
      const m = (node.mask ??= [])[c] ??= { p: maskPoint(mesh, cyc[c], adj), n: maskNormal(mesh, cyc[c], adj) };
      return { p: [...m.p], n: m.n && [...m.n], irregular: { edges: info.n, sharp: info.k }, mesh, at: cyc[c] };
    }
    const reg = node ? (node.reg === undefined ? (node.reg = faceRegular(mesh, adj, f)) : node.reg) : faceRegular(mesh, adj, f);
    if (reg) { const W = node ? (node.W === undefined ? (node.W = window(mesh, adj, f, reg)) : node.W) : window(mesh, adj, f, reg); if (W) { const d = toFace(bspline(W, u, v), J), nn = cross(d.su, d.sv); return { ...d, n: mul(nn, 1 / len(nn)) }; } }
    const q = QUAD(u, v);
    O = [O[0] + J[0][0] * CORNERS[q][0] + J[0][1] * CORNERS[q][1], O[1] + J[1][0] * CORNERS[q][0] + J[1][1] * CORNERS[q][1]];
    J = mat(J, ROT[q]).map(row => row.map(x => x / 2)); [u, v] = CHILD[q](u, v);
    if (node) { let kid = node.kids[q];
      if (!kid) { const r = (node.r ??= refine(mesh, new Set(cyc), rules)), cf = r.child.get(f * 4 + q), loc = around({ P: r.P, F: r.F, crease: r.crease }, r.F[cf]);
        kid = node.kids[q] = nodeOf(loc.mesh, loc.faceOf(cf)); memo.nodes++; if (node.kids.filter(Boolean).length === 4) node.r = null; }
      node = kid; mesh = node.mesh; f = node.f; continue; }
    const r = refine(mesh, new Set(cyc), rules), cf = r.child.get(f * 4 + q);
    local = around({ P: r.P, F: r.F, crease: r.crease }, r.F[cf]); mesh = local.mesh; f = local.faceOf(cf);
  }
  throw Error('cage evaluation did not reach a regular face');
}

// fs-judge20 (review s14 finding 6): the exterior normal at 2^-m along the diagonal of face f from its corner c, by a route
// that shares no evaluation with `evaluate`: refine the face's neighbourhood m times, keeping the child at that corner, and read
// the tangent masks at the face point made at the last step, which is that parameter's limit point. That point is created inside
// the face, so it is a smooth vertex of four edges and its masks are exact (A_4 = 4 is the bicubic stencil) whatever the corner is.
// approachLimit returns the limit point and normal there; approachNormal the normal alone.
export function approachLimit(mesh0, f0, c0, m) {
  let local = around(mesh0, mesh0.F[f0]), mesh = local.mesh, f = local.faceOf(f0), c = c0;
  for (let L = 1; L <= m; L++) {
    const r = refine(mesh, new Set(mesh.F[f])), cf = r.child.get(f * 4 + c), next = { P: r.P, F: r.F, crease: r.crease };
    if (L === m) { const v = r.F[cf][2], loc = around(next, [v]), w = loc.vert(v); return { p: maskPoint(loc.mesh, w), n: maskNormal(loc.mesh, w) }; }
    local = around(next, r.F[cf]); mesh = local.mesh; f = local.faceOf(cf); c = 0;
  }
  return null;
}
export const approachNormal = (mesh, f, c, m) => approachLimit(mesh, f, c, m)?.n ?? null;
// The subdominant eigenvalue of Catmull-Clark's subdivision matrix at a smooth vertex of n edges, (A_n + 4) / 16 with A_n of the
// tangent mask: 1/2 at n = 4 (the roadmap's ratio), 0.41 at 3, 0.55 at 5, 0.635 at 12 (recalled from the eigen-analysis of the
// scheme, not sourced; fixtures/measure.cases.json cage-raw-ratio-* measure the raw ratios under it).
export const subdominant = n => (A_n(n) + 4) / 16;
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
// The corner of the unit square nearest (s, t), as a cycle position: (0, 0) 0, (1, 0) 1, (1, 1) 2, (0, 1) 3.
export const cornerOf = ([s, t]) => (s > 0.5 ? (t > 0.5 ? 2 : 1) : t > 0.5 ? 3 : 0);
export function cageProbes(opts = {}) {
  const at = (i, extra) => { const c = cached(i.surface), f = faceIndex(c, i.face); return evaluate(c.mesh, f, i.at[0], i.at[1], { ...opts, ...extra }); };
  return {
    'cage.build': i => structuredClone(cached(i.surface).cage),
    'cage.point': i => at(i).p,
    'cage.normal': i => { const e = at(i); if (e.n) return e.n; const c = cached(i.surface), f = faceIndex(c, i.face), h = 2 ** -30, [s, t] = i.at;   // one-sided at a sharp corner
      return evaluate(c.mesh, f, s + (s < 0.5 ? h : -h), t + (t < 0.5 ? h : -h), opts).n; },
    // fs-judge20 (review s14 finding 5): the flagged vertex is the cage vertex at the face corner the evaluation approached,
    // cage.faces[f].v[c] (an irregular vertex of any refinement descends from a cage vertex, which keeps its parameter); e.at
    // indexes evaluate's renumbered local mesh and named the wrong vertex at 185 of the 208 flagged corners.
    'cage.curvature': i => { const e = at(i); if (!e.irregular) return principal(e); const c = cached(i.surface), f = faceIndex(c, i.face);
      return { flag: 'irregular', vertex: c.cage.faces[f].v[cornerOf(i.at)], edges: e.irregular.edges }; },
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
  // fs-judge20 (review s14 finding 6): the open box with its x0 side creased, so that the two bottom corners of that side have
  // three sharp edges (two boundary edges and the x0 | y crease) and the corner rule (P unchanged) is read; no other reference
  // cage has such a vertex, and a product using the crease rule there passed every row.
  'box-3-2-1-open-x0-creased': { ...BOX321, remove: ['bottom-*'], crease: ['x0-*'] },
};
// fs-judge20 (review s14 finding 6): cages built from contract inputs outside the reference set, on which the right stub must
// score 1 on every stage row (selftest part 5c): an L-shaped opening, a torus with one face removed and one cut through, vertices
// of six, seven and twelve edges made by extrusion, an extrusion with a crease, chained extrusions, a checkerboard crease.
// They are read only when named (referenceSet); no package profile names them.
const BOX331P = { kind: 'cage', box_m: [9, 9, 3], divisions: [3, 3, 1] }, AROUND = [['top-0-0'], ['top-1-1'], ['top-1-0'], ['top-0-1']].map(faces => ({ faces, by_m: 1, scale: 0.8 }));
export const CONTRACT_CAGES = {
  'x-L-opening': { ...BOX331P, remove: ['top-1-1', 'top-2-1', 'top-1-2'] },
  'x-torus-hole': { kind: 'cage', torus_m: [6, 2], divisions: [6, 4], remove: ['ring-0-0'] },
  'x-torus-cut': { kind: 'cage', torus_m: [6, 2], divisions: [6, 4], remove: ['ring-0-*'] },
  'x-n6': { ...BOX331P, extrude: [{ faces: ['top-0-0'], by_m: 2 }, { faces: ['top-1-1'], by_m: 2 }] },
  'x-n7': { ...BOX331P, extrude: [{ faces: ['top-0-0'], by_m: 2 }, { faces: ['top-1-1'], by_m: 2 }, { faces: ['top-1-0'], by_m: 1 }] },
  'x-n12': { ...BOX331P, extrude: [...AROUND, ...['top-0-0.e1.1', 'top-0-0.e1.2', 'top-1-1.e2.0', 'top-1-1.e2.3'].map(id => ({ faces: [id], by_m: 0.5, scale: 0.8 }))] },
  'x-box-ext-crease': { kind: 'cage', box_m: [9, 6, 3], divisions: [3, 2, 1], extrude: [{ faces: ['y0-1-0'], by_m: 2, scale: 0.8 }], crease: ['y0-1-0'] },
  'x-chained': { ...BOX331P, extrude: [{ faces: ['top-1-1'], by_m: 2, scale: 0.8 }, { faces: ['top-1-1'], by_m: 2, scale: 0.7 }], crease: ['top-1-1'] },
  'x-checker': { ...BOX331P, crease: ['top-0-0', 'top-2-0', 'top-1-1', 'top-0-2', 'top-2-2'] },
};
export const CORE_CAGES = ['torus-6x4', 'box-3-2-1', 'cube-1-1-1', 'box-3-2-1-open-bottom', 'box-3-3-2-skylight'];

// ---------- shared by the stage rows (checks/stage/cage-*.mjs)
// The reference cages a row reads, built once per process by the judge's replay: the judge's mesh, its whole-cage refinements
// to `levels`, and the scale of its tolerances (the largest coordinate magnitude, at least 1).
const refMemo = new Map();
export function referenceSet(names = Object.keys(REFERENCE_CAGES)) {
  return names.map(name => { const surface0 = REFERENCE_CAGES[name] ?? CONTRACT_CAGES[name]; if (!surface0) throw Error(`no reference cage ${name}`); let r = refMemo.get(name);
    if (!r) { const surface = surface0, cage = buildCage(surface), mesh = meshOf(cage), adj = adjacency(mesh);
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
  // fs-judge20 (review s14 finding 5): the stub's flagged vertex at one face corner, and over every irregular corner of every
  // face of the reference cages the count flagged and the count naming another vertex than cage.faces[f].v[c].
  cageFlagged: (name, face, at) => cageProbes()['cage.curvature']({ surface: REFERENCE_CAGES[name], face, at }),
  cageFlagSweep: () => { const P = cageProbes(); let flagged = 0, wrong = 0;
    for (const s of Object.values(REFERENCE_CAGES)) { const cage = buildCage(s), m = meshOf(cage), a = adjacency(m);
      cage.faces.forEach(f => f.v.forEach((v, c) => { if (vertexInfo(m, a, v).cls !== 'irregular') return; const r = P['cage.curvature']({ surface: s, face: f.id, at: CORNERS[c] }); if (r.flag !== 'irregular') return; flagged++; if (r.vertex !== v) wrong++; })); }
    return { flagged, wrong }; },
  // fs-judge20 (review s14 finding 6): the reference of cage-normal-agreement and cage-convergence's approach points by second
  // routes. Its point at 2^-3 against the mask of the whole-cage level-3 vertex at that parameter; its normal at 2^-m, m = 3 to 8,
  // against the local-refinement evaluator's window normal there (the stub); over every irregular corner of every face.
  cageApproachCheck: name => { const r = refOf(name), L3 = levelsOf(r, 3)[3], a3 = adjacency(L3), at3 = new Map(); let dp = 0, dn = 0, n = 0;
    L3.F.forEach((cyc, f) => cyc.forEach((v, c) => at3.set(`${L3.origin[f].face}:${L3.origin[f].corners[c]}`, v)));
    for (const v of [...r.adj.vf.keys()]) { const info = vertexInfo(r.mesh, r.adj, v); if (info.cls !== 'irregular') continue;
      for (const { f, c } of info.around) { n++; const q = corner01(c, 1 / 8); dp = Math.max(dp, len(sub(approachLimit(r.mesh, f, c, 3).p, maskPoint(L3, at3.get(`${f}:${q}`), a3))));
        for (const m of [3, 4, 5, 6, 7, 8]) dn = Math.max(dn, angle(approachNormal(r.mesh, f, c, m), evaluate(r.mesh, f, ...corner01(c, 2 ** -m)).n)); } }
    return { corners: n, points: dp <= 1e-12 * r.scale, normals: dn <= 1e-10 }; },
  // The raw error ratios of cage-convergence (b) on the right evaluator over the (i/4, j/4) lattice, levels 1 to `levels`: the
  // largest ratio, and whether it lies under the subdominant eigenvalue at the cage's smooth vertex of most edges.
  cageRawRatio: (surface, levels) => { const cage = buildCage(surface), mesh = meshOf(cage), adj = adjacency(mesh), ref = { mesh, adj, cage }, L = refineTo(mesh, levels), lat = latticeOf(ref), err = Array(levels + 1).fill(0);
    let nmax = 0; for (const v of adj.vf.keys()) { const i = vertexInfo(mesh, adj, v); if (i.k === 0) nmax = Math.max(nmax, i.n); }
    for (const x of lat) { const p = evaluate(mesh, x.f, x.i / 4, x.j / 4).p; let v = x.v2; for (let k = 1; k <= levels; k++) { if (k > 2) v = L[k].vp.get(v); if (k === 1 && x.v1 === null) continue; err[k] = Math.max(err[k], len(sub(L[k].P[k === 1 ? x.v1 : v], p))); } }
    const ratio = Math.max(...err.slice(2).map((e, k) => e / err[k + 1])); return { nmax, over_half: ratio > 0.5, under_subdominant: ratio <= subdominant(nmax) }; },
  cageSubdominant: n => subdominant(n),
  // fs-judge19: the document measurements (cageMeasure) by second routes that share no code with it.
  // A field of the measurements of a reference cage, for hand-worked figures (torus bounds from the 4 x 4 mask by hand).
  cageMeasureField: (name, path) => path.split('.').reduce((o, k) => o?.[k], cageMeasure(REFERENCE_CAGES[name])),
  // Area: quads of limit points (masks) of the whole-cage refinement at levels k and k + 1, extrapolated at the ratio 1/4,
  // against the Gauss figure; returns the relative difference.
  cageAreaByMesh: (name, k) => { const r = refOf(name), L = levelsOf(r, k + 1), A = m => { const a2 = adjacency(m), q = new Map(); const at = v => { if (!q.has(v)) q.set(v, maskPoint(m, v, a2)); return q.get(v); };
      return m.F.reduce((s, [a, b, c, d]) => s + 0.5 * (len(cross(sub(at(c), at(a)), sub(at(b), at(a)))) + len(cross(sub(at(d), at(a)), sub(at(c), at(a))))), 0); };
    const x = (4 * A(L[k + 1]) - A(L[k])) / 3; return Math.abs(x / cageMeasure(r.surface).area_m2 - 1); },
  // Bounds: the box of the limit points of every vertex at level k; it must lie inside the measured box, and where each
  // extreme sits on a lattice point by symmetry (the cube, the closed box) the two agree to rounding.
  cageBoundsByMesh: (name, k) => { const r = refOf(name), m = levelsOf(r, k)[k], a = adjacency(m), pts = [...a.vf.keys()].map(v => maskPoint(m, v, a)), B = cageMeasure(r.surface).bounds_m;
    const lo = [0, 1, 2].map(i => Math.min(...pts.map(p => p[i]))), hi = [0, 1, 2].map(i => Math.max(...pts.map(p => p[i])));
    return { inside: lo.every((x, i) => x >= B[0][i] - 1e-12) && hi.every((x, i) => x <= B[1][i] + 1e-12), gap: Math.max(...lo.map((x, i) => x - B[0][i]), ...hi.map((x, i) => B[1][i] - x)) }; },
  // Radii by central differences of evaluated points (lib/patch.mjs fdCurvature): min_radius_m at its recorded place, and the
  // approach radii of the tightest irregular vertex; returns the largest relative difference.
  cageRadiusFd: name => { const r = refOf(name), M = cageMeasure(r.surface), f = r.cage.faces.findIndex(x => x.id === M.min_radius_at.face), S = (u, v) => evaluate(r.mesh, f, u, v).p;
    let d = Math.abs(1 / fdCurvature(S, ...M.min_radius_at.at, 1e-4).k_max_per_m / M.min_radius_m - 1);
    const e = M.irregular.tightest[0]; if (e) { const I = vertexInfo(r.mesh, r.adj, e.vertex);
      STEPS.forEach((m, n) => { const h = 2 ** -m, rad = Math.min(...I.around.map(({ f: g, c }) => 1 / fdCurvature((u, v) => evaluate(r.mesh, g, u, v).p, ...corner01(c, h), h / 64).k_max_per_m)); d = Math.max(d, Math.abs(rad / e.radius_m[n] - 1)); }); }
    return d; },
  // Exact on a cage whose faces are all regular (a torus): Gauss 5 x 5 per face of S . (S_s x S_t) / 3.
  cageVolumeCheck: name => { const r = refOf(name); let V = 0;
    r.mesh.F.forEach((_, f) => { const W = windowOf(r.mesh, r.adj, f); if (!W) throw Error('cageVolumeCheck: a face is not regular');
      for (const [x, wx] of G5) for (const [y, wy] of G5) { const d = bspline(W, (x + 1) / 2, (y + 1) / 2); V += wx * wy / 4 * dot(d.p, cross(d.su, d.sv)) / 3; } });
    const e = volumeOf(r.cage); return { within: Math.abs(e.extrapolated - V) <= 1e-5 * V, ratios: e.ratios.every(q => q > 0.15 && q <= 0.3) }; },
  // fs-judge21: two documents' skins read through their caches, a first, then b, each point (2^-k from every irregular corner of
  // every face, k = 4 to 40 by 6, with the derivatives) against the same skin read with no cache, Object.is on every component.
  // The rows read cageSkin; `shared` is the seeded fault: b read through a's cache, which must not come out the same.
  cageSkinCache: (a, b, { shared = false } = {}) => {
    const memo = new Map(), [KA, KB] = shared ? [skinOf(a, memo), skinOf(b, memo)] : [cageSkin(a), cageSkin(b)], same = (x, y) => x.every((c, i) => Object.is(c, y[i]));
    let compared = 0, differing = 0;
    for (const [K, R] of [[KA, skinOf(a, null)], [KB, skinOf(b, null)]]) K.cage.faces.forEach((face, f) => face.v.forEach((v, c) => {
      if (vertexInfo(K.mesh, K.adj, v).cls !== 'irregular') return;
      for (let k = 4; k <= 40; k += 6) { const [s, t] = corner01(c, 2 ** -k), x = K.pointD(f, s, t), y = R.pointD(f, s, t); compared++; if (!same(x.p, y.p) || !same(x.ss, y.ss) || !same(x.st, y.st)) differing++; } }));
    return { compared, differing }; },
  // fs-judge24 (review s16 finding 5): the closest point of the whole skin (no face named), as member-on-skin and member-clearance read it
  cageClosestWhole: (s, p) => ({ d: cageClosest(s, p).d }),
};

// ---------- the judge's own document measurements (contract section 5), read by the design rows cage-honest and
// cage-curvature-flagged (fs-judge19). Every figure comes from the judge's replay and refinement; nothing is read from the
// document. Level 2 of the whole-cage refinement carries the lattice (i/4, j/4) of every original face as its vertices, and
// every level-2 face that touches no original irregular vertex is regular, so most of the work is read through windows.
//   area_m2     5 x 5 Gauss on every level-2 face of |S_u x S_v| (the area does not depend on the parameters)
//   bounds_m    5 x 5 samples of every level-2 face, then the three best faces for each of the six extremes searched by a
//               shrinking pattern in the face's own parameters, to steps of 1e-9
//   radii       principal curvatures at every level-2 vertex that is not an original irregular vertex, read at a corner of
//               an incident level-2 face (a regular one where there is one); `flat` means a magnitude at most flat_per_m
//   irregular   every live irregular vertex (VERTEX_CLASSES[2]) with its edge count; for each, the radius 1 / max |k| at
//               2^-m along the diagonal of every incident face, m = 2 to 6, the smallest over the faces at each step
export const CAGE_FLAT_PER_M = 1e-9;
const STEPS = [2, 3, 4, 5, 6], TREND = { tightening: 0.5, flattening: 2 };
const corner01 = (c, h) => CORNERS[c].map(x => (x ? 1 - h : h));
const kmax = k => Math.max(Math.abs(k.k1_per_m), Math.abs(k.k2_per_m)), kmin = k => Math.min(Math.abs(k.k1_per_m), Math.abs(k.k2_per_m));
// The evaluator of one face of a refined mesh: its window where it is regular, else local refinement on its own neighbourhood,
// through `memo` (fs-judge21: the document's descent tree, keyed by this face) when one is given.
function faceEval(m, adj, f, memo = null) {
  const reg = faceRegular(m, adj, f), W = reg && windowOf(m, adj, f, reg); if (W) return (u, v) => bspline(W, u, v);
  const local = around(m, m.F[f]), lf = local.faceOf(f), opts = memo ? { memo, key: f } : undefined; return (u, v) => evaluate(local.mesh, lf, u, v, opts);
}
export function trendOf(radii) {
  const a = radii[0], b = radii.at(-1); if (!(a > 0) || !(b > 0)) return 'steady';
  return b < TREND.tightening * a ? 'tightening' : b > TREND.flattening * a ? 'flattening' : 'steady';
}
export const cageInputs = s => Object.fromEntries(['kind', 'box_m', 'torus_m', 'divisions', 'extrude', 'remove', 'crease'].filter(k => s?.[k] !== undefined).map(k => [k, s[k]]));
const measureMemo = new Map();
const measured = surface => { const key = JSON.stringify(cageInputs(surface)); let out = measureMemo.get(key);
  if (!out) { if (measureMemo.size >= 16) measureMemo.clear(); out = measureNow(cageInputs(surface)); measureMemo.set(key, out); } return out; };
// The measurements as a document records them, and every irregular vertex in the form of a `tightest` entry (in vertex order).
export const cageMeasure = surface => structuredClone(measured(surface).doc);
export const cageIrregular = surface => structuredClone(measured(surface).all);
export const tightnessOf = e => Math.min(...e.radius_m.map(r => r ?? Infinity));
function measureNow(surface) {
  const cage = buildCage(surface), mesh = meshOf(cage), adj = adjacency(mesh), topo = topology(cage), live = [...adj.vf.keys()].sort((a, b) => a - b);
  const box = pts => [0, 1, 2].map(i => Math.min(...pts.map(p => p[i]))).concat([0, 1, 2].map(i => Math.max(...pts.map(p => p[i])))), pair = b => [b.slice(0, 3), b.slice(3)];
  const levels = refineTo(mesh, 2), m2 = levels[2], a2 = adjacency(m2), memo = new Map(), evals = m2.F.map((_, f) => faceEval(m2, a2, f, memo));
  let area = 0;
  evals.forEach(ev => { for (const [x, wx] of G5) for (const [y, wy] of G5) { const d = ev((x + 1) / 2, (y + 1) / 2); area += wx * wy / 4 * len(cross(d.su, d.sv)); } });
  // bounds: six objectives (axis, sign); per objective the three best faces by their 5 x 5 samples, then the pattern search
  const lim = [];
  for (let ax = 0; ax < 3; ax++) for (const sg of [-1, 1]) {
    const best = evals.map((ev, f) => { let b = { v: -Infinity, f, u: 0, w: 0 }; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) { const v = sg * ev(i / 4, j / 4).p[ax]; if (v > b.v) b = { v, f, u: i / 4, w: j / 4 }; } return b; })
      .sort((a, b) => b.v - a.v || a.f - b.f).slice(0, 3);
    let top = -Infinity;
    for (const c of best) { const ev = evals[c.f], at = (u, w) => sg * ev(u, w).p[ax]; let { u, w, v } = c, h = 0.125, n = 0;
      while (h > 1e-9 && n++ < 400) { let moved = false;
        for (const [du, dw] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const uu = Math.min(1, Math.max(0, u + du * h)), ww = Math.min(1, Math.max(0, w + dw * h)), x = at(uu, ww); if (x > v) { v = x; u = uu; w = ww; moved = true; } }
        if (!moved) h /= 2; }
      top = Math.max(top, v); }
    lim[sg < 0 ? ax : ax + 3] = sg * top;
  }
  // radii over the (i/4, j/4) lattice, leaving out the original irregular vertices
  const info = new Map(live.map(v => [v, vertexInfo(mesh, adj, v)])), irregular = live.filter(v => info.get(v).cls === 'irregular');
  const skip = new Set(irregular.map(v => levels[2].vp.get(levels[1].vp.get(v)))), at2 = new Map();
  m2.F.forEach((cyc, f) => cyc.forEach((v, c) => { const o = at2.get(v), reg = !!faceRegular(m2, a2, f); if (!o || (reg && !o.reg)) at2.set(v, { f, c, reg }); }));
  let big = 0, small = Infinity, flat = 0, bigAt = null;
  for (const [v, { f, c }] of [...at2].sort((a, b) => a[0] - b[0])) { if (skip.has(v)) continue;
    const k = principal(evals[f](...CORNERS[c])), hi = kmax(k), lo = kmin(k);
    if (hi > big) { big = hi; const o = m2.origin[f]; bigAt = { face: cage.faces[o.face].id, at: o.corners[c] }; }
    small = Math.min(small, lo); if (lo <= CAGE_FLAT_PER_M) flat++; }
  // irregular vertices: approach radii and the four tightest
  const listed = irregular.map(v => { const I = info.get(v);
    const radius_m = STEPS.map(m => { const h = 2 ** -m; let r = Infinity; for (const { f, c } of I.around) { const k = principal(evaluate(mesh, f, ...corner01(c, h))); r = Math.min(r, kmax(k) > CAGE_FLAT_PER_M ? 1 / kmax(k) : Infinity); } return Number.isFinite(r) ? r : null; });
    return { vertex: v, edges: I.n, class: irregularKind(I.k), at_m: maskPoint(mesh, v, adj), faces: [...new Set(I.around.map(x => x.f))].sort((a, b) => a - b).map(f => cage.faces[f].id), radius_m, trend: trendOf(radius_m) }; });
  const by_edges = {};
  for (const e of listed) by_edges[e.edges] = (by_edges[e.edges] ?? 0) + 1;
  const groups = {}; if (surface.box_m) { const [nx, ny, nz] = surface.divisions; Object.assign(groups, { bottom: `${nx}x${ny}`, top: `${nx}x${ny}`, x0: `${ny}x${nz}`, x1: `${ny}x${nz}`, y0: `${nx}x${nz}`, y1: `${nx}x${nz}` }); }
  else groups.ring = `${surface.divisions[0]}x${surface.divisions[1]}`;
  const made = buildCage({ ...surface, remove: undefined }).faces.length;
  return { all: listed, doc: { bounds_m: pair(lim), cage_bounds_m: pair(box(live.map(v => cage.vertices[v]))), area_m2: area, volume_m3: topo.closed ? volumeOf(cage, cage.faces.length > 100 ? 4 : 5).extrapolated : null,
    closed: topo.closed, openings: topo.openings, handles: topo.handles,
    faces: { count: cage.faces.length, groups, added: cage.faces.filter(f => f.id.includes('.')).map(f => f.id).slice(0, 24), removed: made - cage.faces.length },
    min_radius_m: big > CAGE_FLAT_PER_M ? 1 / big : null, min_radius_at: bigAt, max_radius_m: flat ? null : 1 / small, flat_samples: flat,
    irregular: { count: listed.length, by_edges, tightest: [...listed].sort((a, b) => tightnessOf(a) - tightnessOf(b) || a.vertex - b.vertex).slice(0, 4) } } };
}

// ---------- the skin of a cage document (fs-judge20): what the existing design rows ask of a surface
// The skin is the limit surface of the replayed inputs (cage-honest, critical, holds the recorded cage to that replay). A point
// S_f(s, t) is read on the level-2 whole-cage refinement, as cageMeasure reads it: the level-2 face holding (s, t) through its
// window where it is regular, else by local refinement on its own neighbourhood (only the sixteenth of a face at an original
// irregular vertex). Closest points are a pattern search in one face's parameters, from a start, with steps halved to 1e-7
// (`CLOSE_STEP`): the point found is within CLOSE_STEP x the largest tangent |S_s|, |S_t| of the face of a local minimum, which is
// under 2e-5 m on faces of the 200 m limit and about 1e-6 m on the fixtures, a tenth of the 0.5 mm record limit and the 5 mm
// and 0.2 m tolerances it serves many times over (contract section 6 asks for a tenth).
export const CLOSE_STEP = 1e-7;
const skinMemo = new Map();
export function cageSkin(surface) {
  const key = JSON.stringify(cageInputs(surface)); let K = skinMemo.get(key); if (K) return K;
  if (skinMemo.size >= 8) skinMemo.clear();
  K = skinOf(surface); skinMemo.set(key, K); return K;
}
// One document's skin, not kept: `memo` is the document's own descent tree (fs-judge21), made here for each document; null
// evaluates without one (the reference the selftest compares the cached skin with), and a memo passed in is the seeded fault.
export function skinOf(surface, memo = new Map()) {
  const cage = buildCage(cageInputs(surface)), mesh = meshOf(cage), adj = adjacency(mesh), m2 = refineTo(mesh, 2)[2], a2 = adjacency(m2), sub2 = new Map(), evs = new Map();
  m2.F.forEach((_, q) => { const o = m2.origin[q], C = o.corners, lo = [Math.min(...C.map(c => c[0])), Math.min(...C.map(c => c[1]))]; sub2.set(`${o.face}:${Math.round(lo[0] * 4)}:${Math.round(lo[1] * 4)}`, q); });
  // a level-2 face at an original irregular vertex is read by local refinement, which is slow: its values are kept by parameter
  const evalOf = q => { if (!evs.has(q)) { const reg = faceRegular(m2, a2, q), ev = faceEval(m2, a2, q, memo), seen = new Map();
      evs.set(q, reg ? ev : (u, v) => { const k = u + ',' + v; let r = seen.get(k); if (!r) { if (seen.size > 20000) seen.clear(); r = ev(u, v); seen.set(k, r); } return r; }); }
    return evs.get(q); };
  const point = (f, s, t) => { const i = Math.min(3, Math.max(0, Math.floor(s * 4))), j = Math.min(3, Math.max(0, Math.floor(t * 4))), q = sub2.get(`${f}:${i}:${j}`), C = m2.origin[q].corners;
    const e1 = [C[1][0] - C[0][0], C[1][1] - C[0][1]], e3 = [C[3][0] - C[0][0], C[3][1] - C[0][1]], d = [s - C[0][0], t - C[0][1]];
    const u = (d[0] * e1[0] + d[1] * e1[1]) * 16, v = (d[0] * e3[0] + d[1] * e3[1]) * 16, r = evalOf(q)(Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v)));
    // with derivatives in the face's own (s, t): u = 16 e1 . (s, t) + const, v = 16 e3 . (s, t) + const
    if (withD && !r.su) return { p: r.p, ss: [0, 0, 0], st: [0, 0, 0] };   // at an irregular corner the masks give no derivatives: the pattern search takes over
    return withD ? { p: r.p, ss: add(mul(r.su, 16 * e1[0]), mul(r.sv, 16 * e3[0])), st: add(mul(r.su, 16 * e1[1]), mul(r.sv, 16 * e3[1])) } : r.p; };
  let withD = false; const pointD = (f, s, t) => { withD = true; try { return point(f, s, t); } finally { withD = false; } };
  return { cage, mesh, adj, ids: new Map(cage.faces.map((f, i) => [f.id, i])), point, pointD, samples: new Map() };
}
const clampRect = (r, s, t) => [Math.min(r[2], Math.max(r[0], s)), Math.min(r[3], Math.max(r[1], t))];
// Gauss-Newton on |S - p|^2 in the face's parameters, clamped to the rectangle, from the start; then the pattern search below
// from where it ends (with a step of ten times the last Newton step), which settles a clamped or slow case and gives the bound.
function search(K, f, p, start, rect, step, grow = false) {
  let [s, t] = clampRect(rect, ...start), last = step;
  for (let n = 0; n < 12; n++) { const r = K.pointD(f, s, t), e = sub(p, r.p), a = dot(r.ss, r.ss), b = dot(r.ss, r.st), c = dot(r.st, r.st), det = a * c - b * b; if (!(det > 0)) break;
    const gs = dot(r.ss, e), gt = dot(r.st, e), ds = (c * gs - b * gt) / det, dt = (a * gt - b * gs) / det, [x, y] = clampRect(rect, s + ds, t + dt);
    last = Math.max(Math.abs(x - s), Math.abs(y - t)); s = x; t = y; if (last < CLOSE_STEP) break; }
  return pattern(K, f, p, [s, t], rect, Math.min(step, Math.max(10 * last, 8 * CLOSE_STEP)), grow);
}
// fs-judge21: in the search over the whole skin (`grow`, cageClosest with no face), a search that keeps moving the same way at the
// same step for RUN_DOUBLES sweeps doubles its step. That run is a crawl along the edge of a face the Gauss-Newton start was clamped
// on, at about 8e-7 a sweep, near an irregular vertex whose edges differ in length: the closest point lies on the next face, the
// projected Newton step along the edge falls under CLOSE_STEP before reaching the edge's own minimum, and the search ran to its
// 2000-sweep cap (528 of 5148 searches on the closed 6 x 4 x 3 box, none of them the nearest face). A search that makes no such
// run takes the same path as before; the face-limited search (panel deviation) is unchanged.
export const RUN_DOUBLES = 16;
function pattern(K, f, p, start, rect, step, grow = false) {
  let [s, t] = clampRect(rect, ...start), d = len(sub(K.point(f, s, t), p)), h = step, run = 0, way = -1;
  for (let n = 0; n < 2000 && h > CLOSE_STEP; n++) { let moved = -1;
    [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b], k) => { const [x, y] = clampRect(rect, s + a * h, t + b * h), e = len(sub(K.point(f, x, y), p)); if (e < d) { d = e; s = x; t = y; moved = k; } });
    if (moved < 0) { h /= 2; run = 0; way = -1; } else if (grow) { run = moved === way ? run + 1 : 1; way = moved; if (run >= RUN_DOUBLES) { h *= 2; run = 0; } } }
  return { d, f, s, t };
}
// The closest point of the skin to p: within face `face` (an index) and its parameter rectangle `rect` [s0, t0, s1, t1] when
// given, from `hint`; otherwise over every face, from the nearest of each face's 9 x 9 samples.
// fs-judge24 (review s16 finding 5): over the whole skin the three faces with the nearest samples are searched first, and then
// every other face whose samples could still hold a nearer point: a face is skipped only when its nearest sample is farther than
// the best distance found plus the face's sample reach (`sampleReach`), so the face that holds the closest point is always
// searched. Searching three faces alone read points lying on the side-opening box's flat panels P55, P178 and P297 50 to 56 mm
// off, on a neighbouring face, where every face searched reads 0.00 mm.
export function cageClosest(surface, p, { face = null, rect = [0, 0, 1, 1], hint = null } = {}) {
  const K = cageSkin(surface);
  if (face !== null && hint) return search(K, face, p, hint, rect, Math.max(rect[2] - rect[0], rect[3] - rect[1]) / 8);
  const faces = face === null ? K.cage.faces.map((_, i) => i) : [face], starts = [];
  for (const f of faces) { const S = samplesOf(K, f);
    let b = null; for (const x of S) { if (x.s < rect[0] || x.s > rect[2] || x.t < rect[1] || x.t > rect[3]) continue; const d = len(sub(x.p, p)); if (!b || d < b.d) b = { d, f, s: x.s, t: x.t }; }
    if (b) starts.push(b); else starts.push({ d: Infinity, f, s: (rect[0] + rect[2]) / 2, t: (rect[1] + rect[3]) / 2 }); }
  starts.sort((a, b) => a.d - b.d);
  let best = starts.slice(0, 3).map(b => search(K, b.f, p, [b.s, b.t], rect, 1 / 16, face === null)).reduce((a, b) => (b.d < a.d ? b : a));
  if (face === null) for (const b of starts.slice(3)) { if (b.d - sampleReach(K, b.f) >= best.d) continue;
    const r = search(K, b.f, p, [b.s, b.t], rect, 1 / 16, true); if (r.d < best.d) best = r; }
  return best;
}
// A face's 9 x 9 samples (kept on the skin), and its sample reach: the largest sum of a sample cell's longest s chord and longest
// t chord. A point of the face lies within half a cell in s and in t of a corner sample, so within about half that sum of it
// along the skin; the factor two over that covers the bend of the skin between samples (a cell's arc is longer than its chord
// by under 5 % for a cell turning less than 60 degrees) and an uneven parameter speed within the cell (all of an edge's arc on
// one side of its middle).
function samplesOf(K, f) {
  if (!K.samples.has(f)) K.samples.set(f, Array.from({ length: 81 }, (_, q) => { const s = (q % 9) / 8, t = Math.floor(q / 9) / 8; return { s, t, p: K.point(f, s, t) }; }));
  return K.samples.get(f);
}
const reachMemo = new WeakMap();
export function sampleReach(K, f) {
  let R = reachMemo.get(K); if (!R) reachMemo.set(K, R = new Map()); if (R.has(f)) return R.get(f);
  const S = samplesOf(K, f), at = (i, j) => S[j * 9 + i].p; let reach = 0;
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const ds = Math.max(len(sub(at(i + 1, j), at(i, j))), len(sub(at(i + 1, j + 1), at(i, j + 1)))), dt = Math.max(len(sub(at(i, j + 1), at(i, j))), len(sub(at(i + 1, j + 1), at(i + 1, j))));
    reach = Math.max(reach, ds + dt); }
  R.set(f, reach); return reach;
}
// The skin's edges: every boundary edge of the cage as the polyline of its limit points (eight steps), grouped by boundary loop,
// the loops ordered by their lowest point (the first holds the lowest boundary point, contract section 6 `perimeter`).
export function cageEdgeLoops(surface) {
  const K = cageSkin(surface), loops = new Map(), parent = new Map(), root = v => (parent.get(v) === v ? v : (parent.set(v, root(parent.get(v))), parent.get(v)));
  const edges = [...K.adj.edges].filter(([, on]) => on.length === 1).map(([k, on]) => ({ ends: ends(k), f: on[0].f, e: on[0].k }));
  for (const { ends: [a, b] } of edges) { for (const v of [a, b]) if (!parent.has(v)) parent.set(v, v); parent.set(root(a), root(b)); }
  for (const x of edges) { const r = root(x.ends[0]), A = CORNERS[x.e], B = CORNERS[(x.e + 1) % 4];
    const line = Array.from({ length: 9 }, (_, q) => K.point(x.f, A[0] + (B[0] - A[0]) * q / 8, A[1] + (B[1] - A[1]) * q / 8)); if (!loops.has(r)) loops.set(r, []); loops.get(r).push(line); }
  return [...loops.values()].sort((a, b) => Math.min(...a.flat().map(p => p[2])) - Math.min(...b.flat().map(p => p[2])));
}
// fs-judge31 (review s19 finding 2): the cage's declared creases inside the skin (an edge of two or more faces in the crease set),
// as limit polylines of 9 points each, as cageEdgeLoops gives the boundary: the folds the surface itself defines.
export function cageCreaseLines(surface) {
  const K = cageSkin(surface), out = [];
  for (const [k, on] of K.adj.edges) { if (on.length < 2 || !K.mesh.crease.has(k)) continue; const { f, k: e } = on[0], A = CORNERS[e], B = CORNERS[(e + 1) % 4];
    out.push(Array.from({ length: 9 }, (_, q) => K.point(f, A[0] + (B[0] - A[0]) * q / 8, A[1] + (B[1] - A[1]) * q / 8))); }
  return out;
}
// The live face index of a panel's `face` and its checked `uv` rectangle, or a thrown reason.
export function panelFace(surface, panel) {
  const K = cageSkin(surface), f = K.ids.get(panel?.face); if (f === undefined) throw Error(`panel ${panel?.id}: on a cage a panel needs face, a live face id`);
  const uv = panel.uv; if (!Array.isArray(uv) || uv.length !== 4 || !uv.every(Number.isFinite) || uv[0] < 0 || uv[1] < 0 || uv[2] > 1 || uv[3] > 1 || uv[0] >= uv[2] || uv[1] >= uv[3]) throw Error(`panel ${panel?.id}: invalid uv rectangle`);
  return { K, f, uv };
}

// Self-crossing of the skin (contract section 8, surface-simple on a cage): the triangles of the level-3 limit mesh (each quad of
// the whole-cage level-3 refinement at the limit points of its vertices, split on a diagonal) that share no mesh vertex must not
// meet: an edge of one through the other, by Moller and Trumbore's test. Coplanar touching is not read; a body folded onto itself
// with reversed winding is read from the recorded cage's own orientation instead (edgeCensus: an edge two faces traverse the
// same way, or one on three or more faces), which is the contract's "a closed body is not itself a fold".
function segTri(p, q, t) {
  const e = sub(t[1], t[0]), f = sub(t[2], t[0]), d = sub(q, p), h = cross(d, f), det = dot(e, h); if (Math.abs(det) <= 1e-12 * len(e) * len(f) * len(d)) return false;
  const s = sub(p, t[0]), u = dot(s, h) / det, k = cross(s, e), v = dot(d, k) / det, a = dot(f, k) / det;
  return u >= 0 && v >= 0 && u + v <= 1 && a >= 0 && a <= 1;
}
export function cageCrossing(surface, level = 3) {
  const K = cageSkin(surface), m = refineTo(K.mesh, level)[level], a = adjacency(m), L = new Map(), at = v => { if (!L.has(v)) L.set(v, maskPoint(m, v, a)); return L.get(v); };
  const tris = []; for (const [p, q, r, w] of m.F) for (const ids of [[p, q, r], [p, r, w]]) { const t = ids.map(at); tris.push({ ids, t, lo: [0, 1, 2].map(k => Math.min(...t.map(x => x[k]))), hi: [0, 1, 2].map(k => Math.max(...t.map(x => x[k]))) }); }
  const ext = Math.max(...tris.map(x => Math.max(x.hi[0] - x.lo[0], x.hi[1] - x.lo[1], x.hi[2] - x.lo[2])));
  const index = boxIndex(tris, Math.max(ext, 1e-6)); let crossings = 0, where = null;
  tris.forEach((A, i) => { for (const j of index(A)) { if (j <= i) continue; const B = tris[j]; if (A.ids.some(x => B.ids.includes(x))) continue;
    if ([0, 1, 2].some(k => A.lo[k] > B.hi[k] || B.lo[k] > A.hi[k])) continue;
    if ([[0, 1], [1, 2], [2, 0]].some(([x, y]) => segTri(A.t[x], A.t[y], B.t) || segTri(B.t[x], B.t[y], A.t))) { crossings++; where ??= A.t[0].map(x => +x.toFixed(3)); } } });
  let folded = 0; try { const rec = surface.cage; if (rec?.faces?.length) folded = edgeCensus(meshOf(rec)).bad; } catch { folded = 1; }
  return { crossings, net_crossings: folded, net_back: 0, at: where };
}
// Whether side k of a panel (0: t = t0, 1: s = s1, 2: t = t1, 3: s = s0, the sides between its corners k and k + 1) lies on a
// boundary edge of the cage: the side is at the face's own edge k (uv at 0 or 1 there) and that edge of the face has one face.
export function onBoundarySide(surface, panel, k) {
  let pf; try { pf = panelFace(surface, panel); } catch { return false; }
  const { K, f, uv } = pf, at = [uv[1] <= 1e-9, uv[2] >= 1 - 1e-9, uv[3] >= 1 - 1e-9, uv[0] <= 1e-9][k]; if (!at) return false;
  const cyc = K.mesh.F[f]; return K.adj.edges.get(key(cyc[k], cyc[(k + 1) % 4]))?.length === 1;
}

// ---------- seams between cage panels (fs-judge22, review s15 finding 2b)
// lib/rationalise.mjs surfaceEdges pairs the borders of panels on a patch by its parameters; this is the same pairing on a cage.
// Each panel side lies on a line of its face (k = 0: t = t0, 1: s = s1, 2: t = t1, 3: s = s0, as onBoundarySide). A side at the
// face's own edge lies on a cage edge (a, b) and is placed on that edge by mu, from its smaller vertex to its larger (lam runs
// along the face's edge k from cyc[k] to cyc[k + 1]: s, t, 1 - s, 1 - t for k = 0 to 3); two sides on one cage edge from two
// faces face each other. A side inside its face faces another on the same line (within 1e-9) from the other side, as on a patch.
// Where intervals overlap (more than 1e-9) the covered stretch is one pair; a side's stretch that no other covers is `open`
// with its length, unless the side lies on a boundary edge of the cage (its edge has one face). Each pair carries `stretch(s)`,
// s in [0, 1]: the limit surface along the stretch on the first panel's face, with `cage.a.grid(s)` and `cage.b.grid(s)` the
// grid coordinates (i + u, j + v) of each panel at that point of the stretch (its uv rectangle cut into n - 1 equal steps,
// which is how a panel's grid records its face), and `cage.a.chord` / `cage.b.chord`, the chord angle of a cell (degrees, the
// largest angle between the skin's normals at its four lattice corners) for kink-angle's allowance. Points: as surfaceEdges,
// m - 1 = ceil((n - 1) l / L) steps; lengths are the skin polyline at 16 equal steps.
const SIDES = r => [[1, r[1], r[0], r[2], 1], [0, r[2], r[1], r[3], -1], [1, r[3], r[0], r[2], -1], [0, r[0], r[1], r[3], 1]];
// The skin's unit normal at (s, t) of face f by forward differences inside the face (step 1e-5 of the parameter); at an irregular
// corner, where the masks give no derivative, this is the normal just inside it.
export function cageNormal(K, f, s, t, h = 1e-5) {
  const a = Math.min(s, 1 - h), b = Math.min(t, 1 - h), p = K.point(f, a, b), n = cross(sub(K.point(f, a + h, b), p), sub(K.point(f, a, b + h), p)), l = len(n);
  return l > 0 ? mul(n, 1 / l) : [0, 0, 0];
}
export function cageEdges(d, panels) {
  const K = cageSkin(d.surface), eps = 1e-9, edges = [];
  panels.forEach((p, k) => { let pf; try { pf = panelFace(d.surface, p); } catch { return; } const { f, uv: r } = pf, n = Array.isArray(p.grid) && p.grid.length >= 2 ? p.grid.length : 2;
    for (const [axis, at, from, to, side] of SIDES(r)) {
      const fe = at <= eps ? (axis === 1 ? 0 : 3) : at >= 1 - eps ? (axis === 1 ? 2 : 1) : -1, e = { k, p, f, r, n, axis, at, side, cover: [], uvOf: c => (axis === 0 ? [at, c] : [c, at]) };
      if (fe >= 0) { const cyc = K.mesh.F[f], a = cyc[fe], b = cyc[(fe + 1) % 4], flip = a > b, lam = c => (fe < 2 ? c : 1 - c);
        Object.assign(e, { line: `e${Math.min(a, b)}-${Math.max(a, b)}`, toMu: c => (flip ? 1 - lam(c) : lam(c)), fromMu: m => { const l = flip ? 1 - m : m; return fe < 2 ? l : 1 - l; }, boundary: K.adj.edges.get(key(a, b))?.length === 1, sharp: K.mesh.crease.has(key(a, b)) }); }
      else Object.assign(e, { line: `f${f}:${axis}`, toMu: c => c, fromMu: m => m, boundary: false });
      const m0 = e.toMu(from), m1 = e.toMu(to); e.from = Math.min(m0, m1); e.to = Math.max(m0, m1); edges.push(e); } });
  const uvAt = (e, m) => e.uvOf(e.fromMu(m)), pt = (e, m) => K.point(e.f, ...uvAt(e, m));
  const length = (e, m0, m1) => { let l = 0, q = pt(e, m0); for (let i = 1; i <= 16; i++) { const x = pt(e, m0 + (m1 - m0) * i / 16); l += len(sub(x, q)); q = x; } return l; };
  const gridOf = (e, m) => { const [u, v] = uvAt(e, m); return [(u - e.r[0]) / (e.r[2] - e.r[0]) * (e.n - 1), (v - e.r[1]) / (e.r[3] - e.r[1]) * (e.n - 1)]; };
  const chordOf = e => { const memo = new Map(), at = (i, j) => [e.r[0] + (e.r[2] - e.r[0]) * i / (e.n - 1), e.r[1] + (e.r[3] - e.r[1]) * j / (e.n - 1)];
    return ([i, j]) => { const k = i + ',' + j; if (!memo.has(k)) { const ns = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => cageNormal(K, e.f, ...at(a, b))); let c = 0;
      for (let x = 0; x < 4; x++) for (let y = x + 1; y < 4; y++) c = Math.max(c, angle(ns[x], ns[y]) * 180 / Math.PI); memo.set(k, c); } return memo.get(k); }; };
  const byLine = new Map(); edges.forEach((e, i) => { if (!byLine.has(e.line)) byLine.set(e.line, []); byLine.get(e.line).push(i); });
  const pairs = [];
  for (const list of byLine.values()) for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
    const A = edges[list[x]], B = edges[list[y]]; if (A.k === B.k) continue;
    if (A.line[0] === 'e' ? A.f === B.f : A.side === B.side || Math.abs(A.at - B.at) > eps) continue;
    let s0 = Math.max(A.from, B.from), s1 = Math.min(A.to, B.to); if (s1 - s0 <= eps) continue;
    if (Math.abs(s0 - A.from) <= eps) s0 = A.from; if (Math.abs(s1 - A.to) <= eps) s1 = A.to;
    A.cover.push([s0, s1]); B.cover.push([s0, s1]);
    A.L ??= length(A, A.from, A.to); const l = s0 === A.from && s1 === A.to ? A.L : length(A, s0, s1), m = Math.max(1, Math.ceil((A.n - 1) * l / A.L - 1e-9)) + 1;
    const mu = s => s0 + (s1 - s0) * s, fold = A.sharp ? { fold: s => [cageNormal(K, A.f, ...uvAt(A, mu(s))), cageNormal(K, B.f, ...uvAt(B, mu(s)))] } : {};
    const stretch = Object.assign(s => pt(A, mu(s)), { cage: { a: { grid: s => gridOf(A, mu(s)), chord: chordOf(A) }, b: { grid: s => gridOf(B, mu(s)), chord: chordOf(B) }, ...fold } });
    pairs.push({ a: A.p, b: B.p, points: Array.from({ length: m }, (_, i) => stretch(m > 1 ? i / (m - 1) : 0)), length_m: l, interval: [s0, s1], stretch, line: A.line, ...(A.sharp ? { sharp: true } : {}) }); }
  const open = [];
  for (const e of edges) { if (e.boundary) continue;
    let s = e.from; for (const [c0, c1] of e.cover.sort((x, y) => x[0] - y[0])) { if (c0 - s > eps) open.push({ panel: e.p, interval: [s, c0], length_m: length(e, s, c0) }); s = Math.max(s, c1); }
    if (e.to - s > eps) open.push({ panel: e.p, interval: [s, e.to], length_m: length(e, s, e.to) }); }
  return { pairs, open, onSurface: true };
}

// fs-judge22 (review s15 finding 3): the closest point of the skin to a point of a panel on face f, from the panel's own uv
// rectangle outwards. The search starts in the rectangle (as before, from `hint`); a point found on the rectangle's edge (within
// 1e-9) is searched again over the whole face from there, and one found on the face's edge over each face of its one-ring (every
// face sharing a vertex with f, from its 9 x 9 samples). The nearest is returned. At a concave opening corner the face's edge
// curve bends sharply and the chord two panels share runs over the neighbouring face: review s15 read P265 of the side-opening box
// 9.2 mm off its own face and 0.63 mm off the skin. The corners stay pinned to their own uv corners (deviationOf), so a panel
// cannot stand for another region; a point whose own-rectangle reading is interior is a local minimum there and is kept.
const ringMemo = new WeakMap();
const faceRing = (K, f) => { let R = ringMemo.get(K); if (!R) { const by = new Map(); K.mesh.F.forEach((cyc, g) => cyc.forEach(v => { if (!by.has(v)) by.set(v, new Set()); by.get(v).add(g); }));
  R = K.mesh.F.map((cyc, g) => [...new Set(cyc.flatMap(v => [...by.get(v)]))].filter(h => h !== g).sort((a, b) => a - b)); ringMemo.set(K, R); } return R[f]; };
const onEdgeOf = (r, s, t, e = 1e-9) => s <= r[0] + e || s >= r[2] - e || t <= r[1] + e || t >= r[3] - e;
// `beyond`: only a rectangle reading over it is searched on (panel-surface-deviation passes the surface tolerance, the only place
// where the wider search can change its score; the reading is then the nearest point of the wider search, never less than it).
export function cageClosestNear(surface, p, f, rect, hint, beyond = 0) {
  const K = cageSkin(surface); let best = cageClosest(surface, p, { face: f, rect, hint });
  if (!(best.d > beyond) || !onEdgeOf(rect, best.s, best.t)) return best;
  const whole = cageClosest(surface, p, { face: f, rect: [0, 0, 1, 1], hint: [best.s, best.t] }); if (whole.d < best.d) best = whole;
  if (!onEdgeOf([0, 0, 1, 1], whole.s, whole.t)) return best;
  for (const g of faceRing(K, f)) { const r = cageClosest(surface, p, { face: g }); if (r.d < best.d) best = r; }
  return best;
}
