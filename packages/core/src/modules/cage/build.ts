import type { Built, Cage, CageFace, Vec3 } from './types.ts';
import { LIMITS, add, cross, fail, len, mean, mul, sub, unit } from './types.ts';

const BIG = 2097152;
export const edgeKey = (a: number, b: number) => (a < b ? a * BIG + b : b * BIG + a);
export const edgeEnds = (k: number): [number, number] => [Math.floor(k / BIG), k % BIG];
const inRange = (x: unknown, lo: number, hi: number) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;

/** Box lattice: point (i, j, k) at x = -X/2 + i X/nx, y = -Y/2 + j Y/ny, z = k Z/nz; surface points only, ascending (k, j, i) with i fastest. */
function box(X: number, Y: number, Z: number, nx: number, ny: number, nz: number): Cage {
  const vertices: Vec3[] = [], at = new Map<string, number>(), L = (i: number, j: number, k: number) => at.get(`${i},${j},${k}`)!;
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    if (i > 0 && i < nx && j > 0 && j < ny && k > 0 && k < nz) continue;
    at.set(`${i},${j},${k}`, vertices.length); vertices.push([-X / 2 + i * X / nx, -Y / 2 + j * Y / ny, k * Z / nz]);
  }
  const faces: CageFace[] = [], loop = (a: number, b: number, make: (p: number, q: number) => CageFace) => { for (let q = 0; q < b; q++) for (let p = 0; p < a; p++) faces.push(make(p, q)); };
  loop(nx, ny, (i, j) => ({ id: `bottom-${i}-${j}`, v: [L(i, j, 0), L(i, j + 1, 0), L(i + 1, j + 1, 0), L(i + 1, j, 0)] }));
  loop(nx, ny, (i, j) => ({ id: `top-${i}-${j}`, v: [L(i, j, nz), L(i + 1, j, nz), L(i + 1, j + 1, nz), L(i, j + 1, nz)] }));
  loop(ny, nz, (j, k) => ({ id: `x0-${j}-${k}`, v: [L(0, j, k), L(0, j, k + 1), L(0, j + 1, k + 1), L(0, j + 1, k)] }));
  loop(ny, nz, (j, k) => ({ id: `x1-${j}-${k}`, v: [L(nx, j, k), L(nx, j + 1, k), L(nx, j + 1, k + 1), L(nx, j, k + 1)] }));
  loop(nx, nz, (i, k) => ({ id: `y0-${i}-${k}`, v: [L(i, 0, k), L(i + 1, 0, k), L(i + 1, 0, k + 1), L(i, 0, k + 1)] }));
  loop(nx, nz, (i, k) => ({ id: `y1-${i}-${k}`, v: [L(i, ny, k), L(i, ny, k + 1), L(i + 1, ny, k + 1), L(i + 1, ny, k)] }));
  return { vertices, faces, sharp: [] };
}

/** Torus: vertex (a, b) at index a + na b, ((R + r cos p) cos q, (R + r cos p) sin q, r + r sin p), q = 2 pi a / na, p = 2 pi b / nb. */
function torus(R: number, r: number, na: number, nb: number): Cage {
  const vertices: Vec3[] = [], faces: CageFace[] = [];
  for (let b = 0; b < nb; b++) for (let a = 0; a < na; a++) {
    const q = 2 * Math.PI * a / na, p = 2 * Math.PI * b / nb;
    vertices.push([(R + r * Math.cos(p)) * Math.cos(q), (R + r * Math.cos(p)) * Math.sin(q), r + r * Math.sin(p)]);
  }
  const V = (a: number, b: number) => (a % na) + na * (b % nb);
  for (let b = 0; b < nb; b++) for (let a = 0; a < na; a++) faces.push({ id: `ring-${a}-${b}`, v: [V(a, b), V(a + 1, b), V(a + 1, b + 1), V(a, b + 1)] });
  return { vertices, faces, sharp: [] };
}

const common = (a: string, b: string) => { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; };
/** A face id read as a place on its grid: the group and the two whole numbers (a side face `top-1-1.e1.0` reads as the face it hangs from); null for anything else, which keeps the older reading of a near miss. */
const place = (id: string) => { const m = /^([A-Za-z0-9]+)-(\d+)-(\d+)(?:\..*)?$/.exec(id); return m ? { group: m[1]!, i: Number(m[2]), j: Number(m[3]) } : null; };
/**
 * The three live ids a selector with no match names (fs-fix23, review s17 finding 6). A selector that is a whole grid id of a group that still has live faces (`top-9-9`) names the live faces of that group
 * nearest to it by grid distance (|di| + |dj|, ties in id order, so `top-9-9` on a 3 x 3 roof names top-2-2, top-1-2, top-2-1); any other selector (a prefix, a partial id, a group with no live face) keeps the
 * ids that share the longest leading run of characters with it, as before.
 */
function nearestIds(live: string[], sel: string): string[] {
  const want = sel.includes('*') ? null : place(sel), same = want ? live.filter(id => place(id)?.group === want.group) : [];
  if (want && same.length) {
    const far = (id: string) => { const p = place(id)!; return Math.abs(p.i - want.i) + Math.abs(p.j - want.j); };
    return same.sort((a, b) => far(a) - far(b) || (a < b ? -1 : 1)).slice(0, 3);
  }
  return [...live].sort((a, b) => common(b, sel) - common(a, sel) || (a < b ? -1 : 1)).slice(0, 3);
}
/** Faces named by ids or by prefixes ending in `*` (any run of characters other than `.`); a selector with no live match names the nearest ids. */
export function select(cage: Cage, selectors: unknown, key: string): Set<string> {
  if (!Array.isArray(selectors)) return fail(key, 'expected a list of face ids', 'give ids such as "top-0-0" or prefixes such as "bottom-*"');
  const live = cage.faces.map(f => f.id), out = new Set<string>();
  for (const sel of selectors) {
    if (typeof sel !== 'string' || !sel || sel.slice(0, -1).includes('*')) fail(key, `selector ${JSON.stringify(sel)?.slice(0, 40)} is not a face id or a prefix ending in *`, 'name faces by id, as listed in the cage');
    const star = sel.endsWith('*'), body = (star ? sel.slice(0, -1) : sel).replace(/[.*+?^${}()|[\]\\-]/g, '\\$&'), re = new RegExp('^' + body + (star ? '[^.]*' : '') + '$');
    const hit = live.filter(id => re.test(id));
    if (!hit.length) fail(key, `selector "${sel.slice(0, 40)}" matches no live face`, `nearest live ids: ${nearestIds(live, sel).join(', ')}`);
    hit.forEach(id => out.add(id));
  }
  return out;
}

/** The count of bodies: components of the face graph over shared edges. */
function bodies(faces: CageFace[]): number {
  const seen = new Map<number, number>(), parent = faces.map((_, i) => i), root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  faces.forEach((f, i) => f.v.forEach((a, c) => { const k = edgeKey(a, f.v[(c + 1) % 4]!); if (seen.has(k)) parent[root(i)] = root(seen.get(k)!); else seen.set(k, i); }));
  return new Set(faces.map((_, i) => root(i))).size;
}
/** A vertex whose faces meet only at a point: its incident faces do not form one fan over the edges at that vertex. */
function pinched(faces: CageFace[]): number | null {
  const at = new Map<number, number[]>();
  faces.forEach((f, i) => f.v.forEach(v => { if (!at.has(v)) at.set(v, []); at.get(v)!.push(i); }));
  for (const [v, list] of at) {
    const ends = list.map(i => { const c = faces[i]!.v.indexOf(v); return [faces[i]!.v[(c + 1) % 4]!, faces[i]!.v[(c + 3) % 4]!]; }), parent = list.map((_, i) => i);
    const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
    for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) if (ends[a]!.some(w => ends[b]!.includes(w))) parent[root(a)] = root(b);
    if (new Set(list.map((_, i) => root(i))).size > 1) return v;
  }
  return null;
}

/** A face's area vector, half the cross product of its diagonals (v2 - v0) x (v3 - v1). */
const areaVector = (P: Vec3[], v: number[]): Vec3 => mul(cross(sub(P[v[2]!]!, P[v[0]!]!), sub(P[v[3]!]!, P[v[1]!]!)), 0.5);

/**
 * One `extrude` entry (contract section 2), applied to the cage as it stands: the region's distinct vertices, in ascending index, each get a new vertex appended at
 * c + scale (v - c) + by_m N (c the mean of those vertices, N the unit vector along the sum of the faces' area vectors); each region face keeps its id and cycle order on the
 * new vertices; each edge k of a region face that no other region face shares yields the side face `F.en.k` (old k, old k+1, new k+1, new k), in face order and then edge order.
 */
function extrude(cage: Cage, entry: unknown, n: number): void {
  const k = 'extrude', e = entry as Record<string, unknown> | null;
  if (!e || typeof e !== 'object' || Array.isArray(e)) fail(k, `entry ${n} is not an object`, 'give {faces, by_m, scale}');
  const { by_m, scale = 1 } = e as { by_m?: unknown; scale?: unknown };
  if (!inRange(by_m, -LIMITS.by_m, LIMITS.by_m) || by_m === 0) fail(k, `entry ${n}: by_m must be nonzero within -50 to 50 m`, 'give the offset in metres');
  if (!inRange(scale, 0, LIMITS.scale) || scale === 0) fail(k, `entry ${n}: scale must lie in (0, 4]`, 'give a positive scale, 1 for none');
  const ids = select(cage, e.faces, k), region = cage.faces.filter(f => ids.has(f.id));
  if (region.length === cage.faces.length) fail(k, `entry ${n} selects the whole cage`, 'extrude part of it');
  if (bodies(region) > 1) fail(k, `entry ${n}: the faces are not joined by edges`, 'extrude each joined group as its own entry');
  const P = cage.vertices, sum = region.reduce((acc, f) => add(acc, areaVector(P, f.v)), [0, 0, 0] as Vec3), total = region.reduce((t, f) => t + len(areaVector(P, f.v)), 0);
  if (!(len(sum) > 1e-9 * total)) fail(k, `entry ${n}: the face normals cancel`, 'select faces that face one way');
  const N = unit(sum), olds = [...new Set(region.flatMap(f => f.v))].sort((a, b) => a - b), c = mean(olds.map(v => P[v]!)), to = new Map<number, number>();
  for (const v of olds) { to.set(v, P.length); P.push(add(add(c, mul(sub(P[v]!, c), scale as number)), mul(N, by_m as number))); }
  const shared = new Map<number, number>();
  for (const f of region) f.v.forEach((a, q) => { const key = edgeKey(a, f.v[(q + 1) % 4]!); shared.set(key, (shared.get(key) ?? 0) + 1); });
  const sides: CageFace[] = [];
  for (const f of cage.faces) {
    if (!ids.has(f.id)) continue;
    const old = f.v;
    old.forEach((a, q) => { const b = old[(q + 1) % 4]!; if (shared.get(edgeKey(a, b))! > 1) return; sides.push({ id: `${f.id}.e${n}.${q}`, v: [a, b, to.get(b)!, to.get(a)!] }); });
    f.v = old.map(v => to.get(v)!);
  }
  cage.faces.push(...sides);
}

/** Creased edges (contract section 2): every edge with one face inside the selection and one live face outside it, as [a, b] with a < b, sorted. */
function creases(cage: Cage, selectors: unknown): [number, number][] {
  const inside = select(cage, selectors, 'crease'), owner = new Map<number, boolean[]>();
  for (const f of cage.faces) f.v.forEach((a, c) => { const key = edgeKey(a, f.v[(c + 1) % 4]!), list = owner.get(key) ?? []; list.push(inside.has(f.id)); owner.set(key, list); });
  const out: [number, number][] = [];
  for (const [key, list] of owner) if (list.length === 2 && list[0] !== list[1]) out.push(edgeEnds(key));
  // A selection that names faces and leaves no such edge creases nothing (the faces left after `remove` form one body, so only a selection of every live face does):
  // refused, since the cage would otherwise build with no fold and no word of it (review s17 finding 6).
  if (!out.length && inside.size > 0) fail('crease', 'the selection leaves no edge with a selected face on one side and a live unselected face on the other', 'select some of the live faces, not all of them');
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** Contract sections 1 and 2: the primitive, then the `extrude` entries in list order, then `remove`, then `crease`, whatever order the input lists them in; refusals in the teaching form. */
export function build(input: unknown): Built {
  const s = (input ?? {}) as Record<string, any>, hasBox = s.box_m !== undefined, hasTorus = s.torus_m !== undefined, d = s.divisions;
  if (hasBox === hasTorus) return fail(hasBox ? 'torus_m' : 'box_m', hasBox ? 'box_m and torus_m are both given' : 'no primitive is given', 'give exactly one of box_m [X, Y, Z] and torus_m [R, r]');
  let cage: Cage, groups: Record<string, string>;
  if (hasBox) {
    const b = s.box_m;
    if (!Array.isArray(b) || b.length !== 3 || !b.every(x => inRange(x, ...LIMITS.size_m))) fail('box_m', 'each size must lie within 0.5 to 200 m', 'give three sizes in metres within those limits');
    if (!Array.isArray(d) || d.length !== 3 || !d.every(n => Number.isInteger(n) && inRange(n, ...LIMITS.divisions))) fail('divisions', 'a box takes three whole divisions from 1 to 12', 'give [nx, ny, nz] within 1 to 12');
    cage = box(b[0], b[1], b[2], d[0], d[1], d[2]);
    groups = { bottom: `${d[0]}x${d[1]}`, top: `${d[0]}x${d[1]}`, x0: `${d[1]}x${d[2]}`, x1: `${d[1]}x${d[2]}`, y0: `${d[0]}x${d[2]}`, y1: `${d[0]}x${d[2]}` };
  } else {
    const t = s.torus_m;
    if (!Array.isArray(t) || t.length !== 2 || !t.every(x => inRange(x, ...LIMITS.torus_radius_m)) || !(t[1] < t[0])) fail('torus_m', 'the tube radius r must satisfy 0.25 <= r < R <= 100 m', 'give [R, r] within those limits');
    if (!Array.isArray(d) || d.length !== 2 || !d.every(n => Number.isInteger(n) && inRange(n, ...LIMITS.torus_divisions))) fail('divisions', 'a torus takes two whole divisions from 3 to 12', 'give [na, nb] within 3 to 12');
    cage = torus(t[0], t[1], d[0], d[1]);
    groups = { ring: `${d[0]}x${d[1]}` };
  }
  if (s.extrude !== undefined) {
    if (!Array.isArray(s.extrude) || s.extrude.length < LIMITS.extrude[0] || s.extrude.length > LIMITS.extrude[1]) fail('extrude', 'extrude takes 1 to 16 entries', 'list at most 16 {faces, by_m, scale} entries');
    s.extrude.forEach((entry: unknown, n: number) => extrude(cage, entry, n + 1));
  }
  const before_remove = cage.faces.length;
  if (s.remove !== undefined) {
    const gone = select(cage, s.remove, 'remove');
    if (gone.size === cage.faces.length) fail('remove', 'every face would be removed', 'leave at least one face');
    cage.faces = cage.faces.filter(f => !gone.has(f.id));
    const v = pinched(cage.faces);
    if (v !== null) fail('remove', `vertex ${v} would join faces only at a point`, 'remove a face next to it as well, or keep one');
    if (bodies(cage.faces) > 1) fail('remove', 'the faces left form separate bodies', 'keep a band of faces joining them');
  }
  if (s.crease !== undefined) cage.sharp = creases(cage, s.crease);
  if (cage.faces.length > LIMITS.faces) {
    const key = faceLimitKey(s);
    fail(key, `the cage would hold ${cage.faces.length} faces`, key === 'extrude' ? 'keep it to 400 faces: fewer or smaller extrusions, or remove faces' : 'keep it to 400 faces: fewer divisions, or remove faces');
  }
  return { cage, before_remove, groups };
}
/** The refusal key of the 400-face limit (judge notes, fs-judge19): `extrude` when the input extrudes, otherwise `divisions`. */
export const faceLimitKey = (surface: unknown) => ((surface as { extrude?: unknown } | null)?.extrude !== undefined ? 'extrude' : 'divisions');
