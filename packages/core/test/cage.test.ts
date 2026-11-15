import test from 'node:test';
import assert from 'node:assert/strict';
import cage from '../src/modules/cage/module.ts';

// Properties of the cage surface kind (contract: .agent-work/pkg-fs-mvp/cage-contract.md) stated from the maths, with no judge code.
type V3 = [number, number, number];
const { build, measure } = cage.api, probe = cage.probes;
const BOX = { kind: 'cage', box_m: [10, 6, 3], divisions: [3, 2, 1] } as const, OPEN = { ...BOX, remove: ['bottom-*'] }, CUBE = { kind: 'cage', box_m: [2, 2, 2], divisions: [1, 1, 1] };
const TORUS = { kind: 'cage', torus_m: [6, 2], divisions: [6, 4] };
const near = (a: number, b: number, tol: number, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} != ${b} (tol ${tol})`);
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const point = (surface: object, face: string, at: number[]) => probe['cage.point']({ surface, face, at }) as V3;
const normal = (surface: object, face: string, at: number[]) => probe['cage.normal']({ surface, face, at }) as V3;
const refusal = (surface: object) => { try { build(surface); } catch (error) { return (error as Error).message; } throw new Error('no refusal'); };

test('a box lists its faces in group order with the ids, vertices and cycles of the contract', () => {
  const { cage: c } = build(BOX), ids = c.faces.map(f => f.id);
  assert.equal(c.faces.length, 22);
  assert.deepEqual(ids.slice(0, 7), ['bottom-0-0', 'bottom-1-0', 'bottom-2-0', 'bottom-0-1', 'bottom-1-1', 'bottom-2-1', 'top-0-0']);
  assert.deepEqual(ids.slice(12), ['x0-0-0', 'x0-1-0', 'x1-0-0', 'x1-1-0', 'y0-0-0', 'y0-1-0', 'y0-2-0', 'y1-0-0', 'y1-1-0', 'y1-2-0']);
  assert.equal(c.vertices.length, 24);   // the 4 x 3 x 2 lattice, every point on the surface (an interior point needs nz of 2 or more)
  assert.deepEqual(c.vertices[0], [-5, -3, 0]);
  assert.deepEqual(c.faces[0]!.v.map(v => c.vertices[v]), [[-5, -3, 0], [-5, 0, 0], [-5 + 10 / 3, 0, 0], [-5 + 10 / 3, -3, 0]]);
  assert.deepEqual(c.sharp, []);
});

test('every interior edge of a cage is traversed in opposite senses by its two faces, and a boundary edge once', () => {
  for (const surface of [BOX, OPEN, TORUS, CUBE, { ...BOX, remove: ['top-1-0'] }]) {
    const { cage: c } = build(surface), seen = new Map<string, number>();
    for (const f of c.faces) f.v.forEach((a, k) => { const b = f.v[(k + 1) % 4]!; seen.set(`${a}>${b}`, (seen.get(`${a}>${b}`) ?? 0) + 1); });
    for (const [edge, n] of seen) { assert.equal(n, 1, `${edge} twice in one sense`); }
    const open = [...seen.keys()].filter(e => !seen.has(e.split('>').reverse().join('>'))).length;
    assert.equal(measure(surface).openings > 0, open > 0);
  }
});

test('a torus has ring ids, one handle and no opening, and its vertices stand on z = 0', () => {
  const { cage: c } = build(TORUS), m = measure(TORUS);
  assert.equal(c.faces.length, 24); assert.equal(c.faces[0]!.id, 'ring-0-0'); assert.equal(c.faces.at(-1)!.id, 'ring-5-3');
  near(c.vertices[0]![0]!, 8, 1e-12); near(Math.min(...c.vertices.map(v => v[2])), 0, 1e-12);
  assert.deepEqual([m.closed, m.openings, m.handles], [true, 0, 1]);
});

test('every refusal arrives as surface.<key>: what; fix, and names the live faces when a selector matches none', () => {
  const cases: [object, string, RegExp][] = [
    [{ ...BOX, torus_m: [3, 1] }, 'torus_m', /both given/], [{ kind: 'cage', divisions: [1, 1, 1] }, 'box_m', /no primitive/],
    [{ ...BOX, box_m: [10, 6, 300] }, 'box_m', /0\.5 to 200/], [{ ...BOX, divisions: [3, 2] }, 'divisions', /three whole divisions/], [{ ...BOX, divisions: [3, 2, 13] }, 'divisions', /1 to 12/],
    [{ ...TORUS, torus_m: [3, 4] }, 'torus_m', /r must satisfy/], [{ ...TORUS, divisions: [2, 4] }, 'divisions', /3 to 12/],
    [{ ...BOX, remove: ['bottom-9'] }, 'remove', /matches no live face; nearest live ids: bottom-0-0, bottom-0-1, bottom-1-0$/],
    [{ ...BOX, remove: ['bottom-*', 'top-*', 'x0-*', 'x1-*', 'y0-*', 'y1-*'] }, 'remove', /every face/],
    [{ ...BOX, remove: ['x*-0-0'] }, 'remove', /not a face id or a prefix/],
    [{ ...BOX, box_m: [10, 6, 3], divisions: [12, 12, 12] }, 'divisions', /864 faces/], [{ ...BOX, extrude: [] }, 'extrude', /not available yet/],
  ];
  for (const [surface, key, pattern] of cases) { const text = refusal(surface); assert.match(text, new RegExp(`^surface\\.${key}: .+; .+`)); assert.match(text, pattern); }
  assert.match(refusal({ ...BOX, divisions: [3, 1, 1], remove: ['top-1-0', 'bottom-*', 'x0-*', 'x1-*', 'y0-*', 'y1-*'] }), /^surface\.remove: the faces left form separate bodies/);
});

test('a removal that leaves faces joined only at a point is refused with the vertex', () => {
  assert.match(refusal({ ...BOX, divisions: [2, 2, 1], remove: ['top-0-0', 'top-1-1', 'bottom-*', 'x0-*', 'x1-*', 'y0-*', 'y1-*'] }), /^surface\.remove: vertex \d+ would join faces only at a point/);
});

test('the limit position at a cube corner is (n^2 P + 4 sum e + sum f) / (n (n + 5)) with n = 3', () => {
  // a cube of side 2 standing on z = 0: the corner (1, 1, 2) has e = (-1,1,2) (1,-1,2) (1,1,0) and f = (-1,-1,2) (1,-1,0) (-1,1,0), whose limit is (0.5, 0.5, 1.5)
  const corner = build(CUBE).cage.vertices.findIndex(v => v[0] === 1 && v[1] === 1 && v[2] === 2);
  const v = probe['cage.vertex']({ surface: CUBE, vertex: corner }) as { p: V3; n: V3; class: string; edges: number };
  assert.deepEqual(v.p.map(x => Math.round(x * 1e12) / 1e12), [0.5, 0.5, 1.5]); assert.equal(v.edges, 3); assert.equal(v.class, 'irregular');
  const unit = Math.sqrt(3) / 3; v.n.forEach(x => near(x, unit, 1e-12));
  assert.ok(dist(point(CUBE, 'top-0-0', [1, 1]), v.p) < 1e-12, 'cage.point at the corner of a face is the vertex limit');   // v2 of top-0-0 is (1, 1, 2)
});

// the uniform bicubic B-spline of a 4 x 4 window, written out here from its basis (not taken from the module)
const basis = (s: number) => [(1 - s) ** 3 / 6, (3 * s ** 3 - 6 * s ** 2 + 4) / 6, (-3 * s ** 3 + 3 * s ** 2 + 3 * s + 1) / 6, s ** 3 / 6];
test('on a torus every face is the uniform bicubic B-spline of its 4 x 4 window of cage vertices', () => {
  const { cage: c } = build(TORUS), V = (a: number, b: number) => c.vertices[((a % 6) + 6) % 6 + 6 * (((b % 4) + 4) % 4)]!;
  for (const [a, b] of [[0, 0], [2, 3], [5, 1]] as const) for (const [s, t] of [[0, 0], [0.3, 0.7], [1, 1], [0.5, 0]] as const) {
    const expected: V3 = [0, 0, 0];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const w = basis(s)[i]! * basis(t)[j]!, p = V(a + i - 1, b + j - 1); for (let k = 0; k < 3; k++) expected[k] += w * p[k]!; }
    assert.ok(dist(point(TORUS, `ring-${a}-${b}`, [s, t]), expected) < 1e-12, `ring-${a}-${b} at ${s},${t}`);
  }
});

test('the surface is continuous and its normal is continuous across every shared edge, including faces with irregular corners', () => {
  for (const surface of [BOX, OPEN, CUBE, TORUS, { ...BOX, box_m: [9, 9, 6], divisions: [3, 3, 2], remove: ['top-1-1'] }]) {
    const { cage: c } = build(surface), edges = new Map<string, { id: string; k: number }[]>();
    for (const f of c.faces) f.v.forEach((a, k) => { const key = [a, f.v[(k + 1) % 4]!].sort((x, y) => x - y).join(','); edges.set(key, [...(edges.get(key) ?? []), { id: f.id, k }]); });
    const along = (k: number, x: number): number[] => (k === 0 ? [x, 0] : k === 1 ? [1, x] : k === 2 ? [1 - x, 1] : [0, 1 - x]);
    for (const on of edges.values()) if (on.length === 2) for (const x of [0.25, 0.5, 0.8]) {
      const [p, q] = on as [{ id: string; k: number }, { id: string; k: number }];
      assert.ok(dist(point(surface, p.id, along(p.k, x)), point(surface, q.id, along(q.k, 1 - x))) < 1e-9, `${p.id}|${q.id} position at ${x}`);
      const n1 = normal(surface, p.id, along(p.k, x)), n2 = normal(surface, q.id, along(q.k, 1 - x));
      assert.ok(Math.hypot(n1[0] - n2[0], n1[1] - n2[1], n1[2] - n2[2]) < 1e-8, `${p.id}|${q.id} normal at ${x}`);
    }
  }
});

test('normals are exterior: they point away from the centre of a convex body and are unit length', () => {
  for (const [surface, centre] of [[CUBE, [0, 0, 1]], [BOX, [0, 0, 1.5]]] as [object, V3][]) for (const f of build(surface).cage.faces.slice(0, 22)) for (const at of [[0.3, 0.4], [0.9, 0.1]]) {
    const p = point(surface, f.id, at), n = normal(surface, f.id, at);
    near(Math.hypot(...n), 1, 1e-12); assert.ok((p[0] - centre[0]) * n[0] + (p[1] - centre[1]) * n[1] + (p[2] - centre[2]) * n[2] > 0, `${f.id} faces inward`);
  }
});

test('the limit surface of a cube is symmetric, and curved with both principal curvatures negative seen from outside', () => {
  const a = point(CUBE, 'top-0-0', [0.3, 0.2]), mirrored = [point(CUBE, 'top-0-0', [0.3, 0.2]), point(CUBE, 'top-0-0', [0.2, 0.3])];
  near(mirrored[0]![0]! - mirrored[1]![1]!, 0, 1e-12); assert.ok(a[2] < 2 && a[2] > 1.5);   // the top bulges less than the cage: it lies under z = 2
  const k = probe['cage.curvature']({ surface: CUBE, face: 'top-0-0', at: [0.4, 0.4] }) as { gauss_per_m2: number; k1_per_m: number; k2_per_m: number };
  assert.ok(k.gauss_per_m2 > 0 && k.k1_per_m < 0 && k.k2_per_m < 0 && k.k1_per_m <= k.k2_per_m);
  assert.deepEqual(probe['cage.curvature']({ surface: CUBE, face: 'top-0-0', at: [0, 0] }), { flag: 'irregular', vertex: build(CUBE).cage.faces[1]!.v[0], edges: 3 });
});

test('measurements: counts, openings, handles, volume, flat samples and irregular vertices', () => {
  const closed = measure(CUBE), open = measure(OPEN), torus = measure(TORUS), skylight = measure({ ...BOX, box_m: [9, 9, 6], divisions: [3, 3, 2], remove: ['top-1-1'] });
  assert.deepEqual([closed.closed, closed.openings, closed.handles, closed.irregular.count, closed.irregular.by_edges], [true, 0, 0, 8, { 3: 8 }]);
  assert.deepEqual([open.closed, open.openings, open.volume_m3, open.faces.count, open.faces.removed], [false, 1, null, 16, 6]);
  assert.deepEqual(skylight.irregular.by_edges, { 3: 8, 4: 4 });
  assert.equal(torus.irregular.count, 0); assert.equal(torus.handles, 1); assert.ok(torus.min_radius_m > 0 && torus.volume_m3 > 0);
  // a sample is flat when one principal curvature vanishes (a plane, a cylinder, the parabolic circles of a torus): any such sample leaves the largest radius open
  assert.ok(torus.flat_samples > 0 && torus.max_radius_m === null); assert.ok(open.flat_samples > 0 && open.max_radius_m === null);
  assert.ok(closed.flat_samples === 0 && closed.max_radius_m > closed.min_radius_m);
  assert.deepEqual(open.opening_loops.map((l: { edges: number }) => l.edges), [10]);
  const walk = (x: unknown, at: string): void => { if (typeof x === 'number') assert.ok(Number.isFinite(x), `${at} is not finite`); else if (x && typeof x === 'object') Object.entries(x).forEach(([k, v]) => walk(v, `${at}.${k}`)); };
  for (const m of [closed, open, torus, skylight]) walk(m, 'measurements');
  // the limit surface lies inside its cage's box; an open boundary keeps its cage heights, so the open box still starts at z = 0
  for (const m of [closed, open, torus, skylight]) for (let a = 0; a < 3; a++) assert.ok(m.bounds_m[0][a] >= m.cage_bounds_m[0][a] - 1e-9 && m.bounds_m[1][a] <= m.cage_bounds_m[1][a] + 1e-9);
  near(open.bounds_m[0][2], 0, 1e-9, 'the boundary stays at the cage'); assert.ok(closed.bounds_m[1][0] < 1 - 1e-6 && closed.bounds_m[1][0] > 0.5);
});

test('the enclosed volume equals a midpoint quadrature of S . n dA over the probes, and the area one of |Su x Sv|', () => {
  const surface = CUBE, faces = build(surface).cage.faces, N = 24, h = 1e-5;
  let volume = 0, area = 0;
  for (const f of faces) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const s = (i + 0.5) / N, t = (j + 0.5) / N, p = point(surface, f.id, [s, t]), su = point(surface, f.id, [s + h, t]), sv = point(surface, f.id, [s, t + h]);
    const a = su.map((x, k) => (x - p[k]!) / h) as V3, b = sv.map((x, k) => (x - p[k]!) / h) as V3;
    const c: V3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    area += Math.hypot(...c) / (N * N); volume += (p[0] * c[0] + p[1] * c[1] + p[2] * c[2]) / 3 / (N * N);
  }
  const m = measure(surface); near(m.area_m2 / area, 1, 2e-4); near(m.volume_m3 / volume, 1, 2e-4);
});

test('the same inputs give the same cage and the same measurements to the byte, from a fresh module instance with no memo; probes refuse a bad face or position', async () => {
  const fresh = (await import('../src/modules/cage/module.ts?fresh')).default;   // a second instance: its memo of built cages starts empty
  assert.notEqual(fresh, cage);
  for (const surface of [OPEN, TORUS, CUBE]) {
    assert.equal(JSON.stringify(build(surface)), JSON.stringify(fresh.api.build(structuredClone(surface))));
    assert.equal(JSON.stringify(measure(surface)), JSON.stringify(fresh.api.measure(structuredClone(surface))));
  }
  assert.throws(() => point(BOX, 'top-9-9', [0, 0]), /no live face top-9-9/); assert.throws(() => point(BOX, 'top-0-0', [1.5, 0]), /\[s, t\]/);
  assert.throws(() => probe['cage.vertex']({ surface: OPEN, vertex: 9999 }), /vertex 9999/);
  assert.equal(measure(structuredClone({ ...OPEN, cage: build(OPEN).cage })).faces.count, 16);   // a recorded cage in the surface does not change the replay
});
