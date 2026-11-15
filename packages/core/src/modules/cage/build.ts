import type { Built, Cage, CageFace, Vec3 } from './types.ts';
import { LIMITS, fail } from './types.ts';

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
/** Faces named by ids or by prefixes ending in `*` (any run of characters other than `.`); a selector with no live match names the nearest ids. */
export function select(cage: Cage, selectors: unknown, key: string): Set<string> {
  if (!Array.isArray(selectors)) return fail(key, 'expected a list of face ids', 'give ids such as "top-0-0" or prefixes such as "bottom-*"');
  const live = cage.faces.map(f => f.id), out = new Set<string>();
  for (const sel of selectors) {
    if (typeof sel !== 'string' || !sel || sel.slice(0, -1).includes('*')) fail(key, `selector ${JSON.stringify(sel)?.slice(0, 40)} is not a face id or a prefix ending in *`, 'name faces by id, as listed in the cage');
    const star = sel.endsWith('*'), body = (star ? sel.slice(0, -1) : sel).replace(/[.*+?^${}()|[\]\\-]/g, '\\$&'), re = new RegExp('^' + body + (star ? '[^.]*' : '') + '$');
    const hit = live.filter(id => re.test(id));
    if (!hit.length) fail(key, `selector "${sel.slice(0, 40)}" matches no live face`, `nearest live ids: ${[...live].sort((a, b) => common(b, sel) - common(a, sel) || (a < b ? -1 : 1)).slice(0, 3).join(', ')}`);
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

/** Contract sections 1 and 2: the primitive, then `remove`; refusals in the teaching form. `extrude` and `crease` are not built yet. */
export function build(input: unknown): Built {
  const s = (input ?? {}) as Record<string, any>, hasBox = s.box_m !== undefined, hasTorus = s.torus_m !== undefined, d = s.divisions;
  if (hasBox === hasTorus) return fail(hasBox ? 'torus_m' : 'box_m', hasBox ? 'box_m and torus_m are both given' : 'no primitive is given', 'give exactly one of box_m [X, Y, Z] and torus_m [R, r]');
  for (const key of ['extrude', 'crease']) if (s[key] !== undefined) fail(key, `${key} is not available yet`, 'shape the cage with box_m or torus_m, divisions and remove');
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
  const primitive_faces = cage.faces.length;
  if (s.remove !== undefined) {
    const gone = select(cage, s.remove, 'remove');
    if (gone.size === cage.faces.length) fail('remove', 'every face would be removed', 'leave at least one face');
    cage.faces = cage.faces.filter(f => !gone.has(f.id));
    const v = pinched(cage.faces);
    if (v !== null) fail('remove', `vertex ${v} would join faces only at a point`, 'remove a face next to it as well, or keep one');
    if (bodies(cage.faces) > 1) fail('remove', 'the faces left form separate bodies', 'keep a band of faces joining them');
  }
  if (cage.faces.length > LIMITS.faces) fail('divisions', `the cage would hold ${cage.faces.length} faces`, 'keep it to 400 faces: fewer divisions, or remove faces');
  return { cage, primitive_faces, groups };
}
