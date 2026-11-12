import test from 'node:test';
import assert from 'node:assert/strict';
import curve from '../src/modules/curve/module.ts';
import surface from '../src/modules/surface/module.ts';
import type { ControlPoint, Patch, Vec3 } from '../src/modules/surface/module.ts';

const requested: string[] = [];
surface.init(id => { requested.push(id); return curve; });
const { normalise, point, normal, curvature, area, isoLine, summary } = surface.api;
const near = (actual: number, expected: number, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected} (tol ${tolerance})`);
const vectorNear = (a: Vec3, b: Vec3, tolerance = 1e-9) => a.forEach((x, k) => near(x, b[k]!, tolerance));
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const difference = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const grid = (rows: number, columns: number, fn: (x: number, y: number) => number) =>
  Array.from({ length: rows }, (_, i) => Array.from({ length: columns }, (_, j) => fn(i / (rows - 1), j / (columns - 1))));
const barrel = normalise({ kind: 'extrude', arch: { span_m: 8, rise_m: 2 }, length_m: 10 });
const cone = normalise({ kind: 'revolve', sweep_deg: 90, profile: { start: [4, 0], segments: [{ to: [2, 1.5] }] } });
const sphere = normalise({ kind: 'revolve', profile: { start: [5, 0], segments: [{ to: [4, 3], radius_m: 5, bulge: 'right' }] } });
const plane = normalise({ kind: 'patch', size_m: [6, 4], heights_m: grid(4, 4, () => 2) });
const hypar = normalise({ kind: 'patch', size_m: [6, 6], heights_m: grid(4, 4, (x, y) => 6 * (x - 0.5) * (y - 0.5)) });

test('surface resolves its only dependency through init(get)', () => {
  assert.deepEqual(requested, ['curve']);
  assert.equal(surface.id, 'surface');
  assert.equal(surface.kind, 'surface');
  assert.deepEqual(surface.requires, ['curve']);
});

test('extrusion parameter corners follow the profile and positive y', () => {
  vectorNear(point(barrel, 0, 0), [-4, 0, 0]);
  vectorNear(point(barrel, 1, 0), [4, 0, 0]);
  vectorNear(point(barrel, 0, 1), [-4, 10, 0]);
  vectorNear(point(barrel, 1, 1), [4, 10, 0]);
  vectorNear(point(barrel, 0.5, 0.4), [0, 4, 2]);
});

test('revolution parameter corners respect a partial positive sweep', () => {
  vectorNear(point(cone, 0, 0), [4, 0, 0]);
  vectorNear(point(cone, 1, 0), [2, 0, 1.5]);
  vectorNear(point(cone, 0, 1), [0, 4, 0]);
  vectorNear(point(cone, 1, 1), [0, 2, 1.5]);
});

test('unweighted and weighted patches interpolate all four control corners', () => {
  for (const weighted of [false, true]) {
    const control: ControlPoint[][] = Array.from({ length: 5 }, (_, i) => Array.from({ length: 6 }, (_, j) => {
      const p: Vec3 = [i - 2, j - 2.5, (i * j + i) / 6];
      return weighted ? [...p, 0.5 + (i + j) / 5] : p;
    }));
    const p = normalise({ kind: 'patch', control });
    for (const u of [0, 1]) for (const v of [0, 1]) {
      const c = control[u * 4]![v * 5]!;
      vectorNear(point(p, u, v), [c[0], c[1], c[2]]);
    }
  }
});

test('heights shorthand sets x down rows and y along each row', () => {
  vectorNear(point(plane, 0, 0), [-3, -2, 2]);
  vectorNear(point(plane, 1, 0), [3, -2, 2]);
  vectorNear(point(plane, 0, 1), [-3, 2, 2]);
  vectorNear(point(plane, 1, 1), [3, 2, 2]);
  vectorNear(point(plane, 0.25, 0.75), [-1.5, 1, 2]);
});

test('arch shorthand expands both helpers and defaults to a full revolution', () => {
  const p = normalise({ kind: 'extrude', arch: { span_m: 8, rise_m: 3, haunch_radius_m: 1.5 }, length_m: 2 });
  assert.equal(p.kind, 'extrude');
  if (p.kind !== 'extrude') return;
  assert.deepEqual(p.profile, curve.api.threeCentred(8, 3, 1.5));
  assert.equal(sphere.kind === 'revolve' && sphere.sweep_deg, 360);
});

test('flat, singly curved and doubly curved surfaces are distinguished', () => {
  assert.equal(curvature(plane, 0.5, 0.5).class, 'flat');
  assert.equal(curvature(barrel, 0.5, 0.5).class, 'single');
  assert.equal(curvature(cone, 0.5, 0.5).class, 'single');
  assert.equal(curvature(sphere, 0.5, 0.5).class, 'double');
  assert.equal(curvature(hypar, 0.5, 0.5).class, 'double');
  near(curvature(barrel, 0.5, 0.5).k_max_per_m, 0.2);
  near(curvature(cone, 0.5, 0.5).k_max_per_m, 0.2);
});

test('sphere and torus curvatures preserve Gaussian curvature sign', () => {
  const torus = normalise({ kind: 'revolve', profile: { start: [5, 0], segments: [{ to: [3, 0], radius_m: 1, bulge: 'right' }] } });
  for (const u of [0, 0.1, 0.5, 0.9, 1]) {
    near(curvature(sphere, u, 0.3).gauss_per_m2, 1 / 25);
    const cos = Math.cos(u * Math.PI);
    near(curvature(torus, u, 0.1).gauss_per_m2, cos / (4 + cos));
  }
  assert.ok(curvature(torus, 0.75, 0.1).gauss_per_m2 < 0);
});

test('a bilinear saddle has the analytic Gaussian curvature away from its centre', () => {
  for (const [u, v] of [[0, 0], [0.5, 0.5], [0.2, 0.7], [1, 1]]) {
    const x_m = 6 * (u! - 0.5), y_m = 6 * (v! - 0.5);
    const expected_per_m2 = -1 / 36 / (1 + (x_m ** 2 + y_m ** 2) / 36) ** 2;
    near(curvature(hypar, u!, v!).gauss_per_m2, expected_per_m2);
  }
});

test('unit normals are perpendicular to both surface tangents', () => {
  const h = 1e-5;
  for (const s of [barrel, cone, sphere, plane, hypar]) {
    for (const [u, v] of [[0.2, 0.3], [0.7, 0.8]]) {
      const n = normal(s, u!, v!);
      near(Math.hypot(...n), 1);
      near(dot(n, difference(point(s, u! + h, v!), point(s, u! - h, v!))), 0, 1e-8);
      near(dot(n, difference(point(s, u!, v! + h), point(s, u!, v! - h))), 0, 1e-8);
    }
  }
  vectorNear(normal(plane, 0, 0), [0, 0, 1]);
});

test('isoline samples include exact parameter endpoints in both directions', () => {
  for (const s of [barrel, cone, sphere, hypar]) for (const dir of ['u', 'v'] as const) {
    const line = isoLine(s, dir, 0.37, 13);
    assert.equal(line.length, 13);
    vectorNear(line[0]!, dir === 'u' ? point(s, 0, 0.37) : point(s, 0.37, 0));
    vectorNear(line[12]!, dir === 'u' ? point(s, 1, 0.37) : point(s, 0.37, 1));
    vectorNear(line[6]!, point(s, dir === 'u' ? 0.5 : 0.37, dir === 'u' ? 0.37 : 0.5));
  }
});

test('swept areas match closed forms and scale with the sweep angle', () => {
  near(area(barrel), 100 * Math.asin(0.8));
  near(area(cone), 15 * Math.PI / 4);
  near(area(sphere), 30 * Math.PI);
  const cylinder = normalise({ kind: 'revolve', profile: { start: [2, 0], segments: [{ to: [2, 3] }] } });
  near(area(cylinder), 12 * Math.PI);
  near(curvature(cylinder, 0.4, 0.5).k_max_per_m, 0.5);
});

test('quadrature integrates flat and saddle patches accurately', () => {
  near(area(plane), 24, 1e-9);
  near(area(hypar), 38.84533259189113, 1e-6);
  assert.equal(surface.probes['surface.area']({ surface: plane, analytic: { nonsense: 123 } }), area(plane));
});

const ownHeights = [
  [0, 0.2, -0.1, 0.7, 0.4, 0], [0.5, 1.1, 1.7, 1.3, 0.2, -0.2],
  [0.3, 1.8, 2.4, 2.1, 0.9, 0.1], [-0.2, 0.8, 1.6, 1.2, 0.4, 0.3], [0, -0.2, 0.5, 0.8, 0.1, 0],
];

test('a non-oracle 5 x 6 B-spline has area above its plan area and regular derivatives', () => {
  const s = normalise({ kind: 'patch', size_m: [8, 5], heights_m: ownHeights });
  assert.ok(area(s) > 40);
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
    assert.ok(point(s, i / 8, j / 8).every(Number.isFinite));
    near(Math.hypot(...normal(s, i / 8, j / 8)), 1);
    assert.ok(Number.isFinite(curvature(s, i / 8, j / 8).gauss_per_m2));
  }
  // Clamped uniform knots: u=1/2 and v=1/3,2/3 are simple internal knots (C2).
  for (const [u, v, du, dv] of [[0.5, 0.42, 1e-8, 0], [0.37, 1 / 3, 0, 1e-8], [0.37, 2 / 3, 0, 1e-8]]) {
    vectorNear(normal(s, u! - du!, v! - dv!), normal(s, u! + du!, v! + dv!), 1e-6);
    near(curvature(s, u! - du!, v! - dv!).gauss_per_m2, curvature(s, u! + du!, v! + dv!).gauss_per_m2, 1e-6);
  }
});

test('a multi-span planar patch has clamped uniform spacing and exact plan area', () => {
  const s = normalise({ kind: 'patch', size_m: [8, 5], heights_m: grid(5, 6, () => 0) });
  // For five equally spaced controls at u=1/4, de Boor gives index coordinate 19/16.
  vectorNear(point(s, 0.25, 0.5), [-4 + 2 * 19 / 16, 0, 0]);
  near(area(s), 40);
  assert.equal(curvature(s, 0.5, 1 / 3).class, 'flat');
});

function rationalCylinder(): Patch {
  // Degree-elevated homogeneous quadratic quarter-circle, radius 2, extruded 3 m.
  const w = Math.SQRT1_2, midWeight = (1 + 2 * w) / 3, inner_m = 4 * w / (1 + 2 * w);
  const arc = [[2, 0, 1], [2, inner_m, midWeight], [inner_m, 2, midWeight], [0, 2, 1]];
  return { kind: 'patch', control: arc.map(([x, z, weight]) => [0, 1, 2, 3].map(y => [x!, y, z!, weight!])) };
}

test('rational weights reproduce a circular cylinder with exact derivatives', () => {
  const s = normalise(rationalCylinder());
  for (const u of [0, 0.2, 0.5, 0.8, 1]) {
    const p = point(s, u, 0.4), c = curvature(s, u, 0.4);
    near(Math.hypot(p[0], p[2]), 2);
    near(p[1], 1.2);
    near(c.gauss_per_m2, 0);
    near(c.k_max_per_m, 0.5);
    assert.equal(c.class, 'single');
    vectorNear(normal(s, u, 0.4), [-p[0] / 2, 0, -p[2] / 2]);
  }
  near(area(s), 3 * Math.PI, 1e-7);
});

test('rational patches are invariant to weight scaling and site translation', () => {
  const original = rationalCylinder(), shift: Vec3 = [1e6, -2e6, 5e5];
  const moved: Patch = { kind: 'patch', control: original.control.map(row => row.map(c =>
    [c[0] + shift[0], c[1] + shift[1], c[2] + shift[2], c[3]! * 1e100])) };
  vectorNear(difference(point(moved, 0.37, 0.61), shift), point(original, 0.37, 0.61), 1e-8);
  vectorNear(normal(moved, 0.37, 0.61), normal(original, 0.37, 0.61), 1e-8);
  near(curvature(moved, 0.37, 0.61).k_max_per_m, 0.5, 1e-8);
});

test('nonseparable rational weights agree with direct Bernstein evaluation', () => {
  const s: Patch = { kind: 'patch', control: Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j) => [i, j, i * j / 3, 1 + ((i + 2 * j) % 3)])) };
  const bernstein = (t: number) => [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t ** 2 * (1 - t), t ** 3];
  const bu = bernstein(0.37), bv = bernstein(0.61), expected: Vec3 = [0, 0, 0];
  let total = 0;
  s.control.forEach((row, i) => row.forEach((c, j) => {
    const coefficient = bu[i]! * bv[j]! * c[3]!;
    total += coefficient;
    for (const k of [0, 1, 2] as const) expected[k] += coefficient * c[k];
  }));
  vectorNear(point(s, 0.37, 0.61), expected.map(x => x / total) as Vec3);
});

test('rational mixed derivatives agree with independent finite differences', () => {
  const s: Patch = { kind: 'patch', control: Array.from({ length: 5 }, (_, i) =>
    Array.from({ length: 6 }, (_, j) => [i, j, ownHeights[i]![j]!, 1 + ((i + 2 * j) % 3)])) };
  const u = 0.37, v = 0.61, h = 1e-4, p = point(s, u, v);
  const pu = point(s, u + h, v), mu = point(s, u - h, v), pv = point(s, u, v + h), mv = point(s, u, v - h);
  const pp = point(s, u + h, v + h), pm = point(s, u + h, v - h);
  const mp = point(s, u - h, v + h), mm = point(s, u - h, v - h);
  const du = difference(pu, mu).map(x => x / (2 * h)) as Vec3, dv = difference(pv, mv).map(x => x / (2 * h)) as Vec3;
  const duu = p.map((x, k) => (pu[k]! - 2 * x + mu[k]!) / h ** 2) as Vec3;
  const dvv = p.map((x, k) => (pv[k]! - 2 * x + mv[k]!) / h ** 2) as Vec3;
  const duv = pp.map((x, k) => (x - pm[k]! - mp[k]! + mm[k]!) / (4 * h ** 2)) as Vec3;
  const cross: Vec3 = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]];
  const n = cross.map(x => x / Math.hypot(...cross)) as Vec3;
  const gauss_per_m2 = (dot(n, duu) * dot(n, dvv) - dot(n, duv) ** 2) / (dot(du, du) * dot(dv, dv) - dot(du, dv) ** 2);
  vectorNear(normal(s, u, v), n, 1e-6);
  near(curvature(s, u, v).gauss_per_m2, gauss_per_m2, 1e-6);
});

test('summary samples curvature and reports swept bounds and minimum radius', () => {
  const b = summary(barrel);
  assert.equal(b.curvature, 'single');
  near(b.min_radius_m, 5);
  vectorNear(b.bounds_m[0], [-4, 0, 0]); vectorNear(b.bounds_m[1], [4, 10, 2]);
  const c = summary(cone);
  vectorNear(c.bounds_m[0], [0, 0, 0]); vectorNear(c.bounds_m[1], [4, 4, 1.5]);
  const p = summary(plane);
  assert.equal(p.curvature, 'flat');
  assert.equal(p.min_radius_m, Infinity);
  assert.equal(summary(hypar).curvature, 'double');
});

test('positive-weight control bounds enclose a patch between samples', () => {
  const s = rationalCylinder(), b = summary(s).bounds_m;
  for (const u of [0.11, 0.37, 0.61, 0.97]) for (const v of [0.13, 0.41, 0.91]) {
    point(s, u, v).forEach((x, k) => assert.ok(x >= b[0][k]! - 1e-10 && x <= b[1][k]! + 1e-10));
  }
});

test('normalise refuses impossible rise and small patches with the required wording', () => {
  assert.throws(() => normalise({ kind: 'extrude', arch: { span_m: 6, rise_m: 4 }, length_m: 9 }),
    { message: 'surface.arch.rise_m: 4 m is above half the 6 m span; use rise_m <= 3' });
  assert.throws(() => normalise({ kind: 'patch', size_m: [6, 6], heights_m: [[0, 1], [1, 0]] }),
    { message: 'surface.heights_m: 2 x 2 points; a patch needs at least 4 x 4' });
});

test('invalid shapes and dimensions produce short, corrective surface errors', () => {
  const invalid: unknown[] = [null, { kind: 'spline' }, { kind: 'patch', control: [[0]] },
    { kind: 'patch', size_m: [0, 1], heights_m: grid(4, 4, () => 0) },
    { kind: 'patch', control: Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => [0, 0, 0, 0])) },
    { kind: 'patch', control: Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => [0, NaN, 0])) },
    { kind: 'patch', heights_m: [...ownHeights.slice(0, 4), [1, 2, 3]], size_m: [8, 5] },
    { kind: 'extrude', arch: { span_m: 8, rise_m: 3, haunch_radius_m: 3 }, length_m: 1 },
    { kind: 'extrude', arch: { span_m: 8, rise_m: 3 }, length_m: 0 },
    { kind: 'extrude', profile: { start: [0, 0], segments: [{ to: [4, 0], radius_m: 1 }] }, length_m: 1 },
    { kind: 'revolve', profile: { start: [1, 0], segments: [{ to: [2, 1] }] }, sweep_deg: 361 },
    { kind: 'revolve', profile: { start: [0, 0], segments: [{ to: [0, 1] }] } }];
  for (const input of invalid) assert.throws(() => normalise(input), error => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /^surface\..*: .*; /);
    assert.ok(Buffer.byteLength(error.message) <= 300);
    return true;
  });
});

test('revolution rejects interior axis crossings even when endpoints are positive', () => {
  assert.throws(() => normalise({ kind: 'revolve', profile: {
    start: [0.1, -1], segments: [{ to: [0.1, 1], radius_m: 1, bulge: 'left' }],
  } }), /profile x >= 0/);
});

test('smooth spherical and planar poles have well-defined curvature and normals', () => {
  const hemisphere = normalise({ kind: 'revolve', profile: { start: [5, 0], segments: [{ to: [0, 5], radius_m: 5, bulge: 'right' }] } });
  near(curvature(hemisphere, 1, 0.3).gauss_per_m2, 0.04);
  vectorNear(normal(hemisphere, 1, 0.3), [0, 0, -1]);
  near(area(hemisphere), 50 * Math.PI);
  const disk = normalise({ kind: 'revolve', profile: { start: [0, 0], segments: [{ to: [2, 0] }] } });
  vectorNear(normal(disk, 0, 0.6), [0, 0, 1]);
  assert.equal(curvature(disk, 0, 0.6).class, 'flat');
  near(area(disk), 4 * Math.PI);
});

test('singular normals and non-smooth cone tips fail explicitly', () => {
  const collapsed = normalise({ kind: 'patch', control: Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => [0, 0, 0])) });
  assert.throws(() => normal(collapsed, 0.5, 0.5), /singular surface point/);
  assert.throws(() => curvature(collapsed, 0.5, 0.5), /singular surface point/);
  const tip = normalise({ kind: 'revolve', profile: { start: [2, 0], segments: [{ to: [0, 3] }] } });
  assert.throws(() => normal(tip, 1, 0.3), /non-smooth/);
  assert.throws(() => curvature(tip, 1, 0.3), /non-smooth/);
});

test('evaluation rejects out-of-domain parameters and invalid isoline counts', () => {
  for (const value of [-0.01, 1.01, NaN, Infinity]) {
    assert.throws(() => point(plane, value, 0.5), /surface.u:/);
    assert.throws(() => normal(barrel, 0.5, value), /surface.v:/);
    assert.throws(() => curvature(cone, value, 0.5), /surface.u:/);
  }
  for (const count of [0, 1, 1.5, Infinity]) assert.throws(() => isoLine(plane, 'u', 0.5, count), /integer >= 2/);
});

test('normalisation copies control/profile inputs and evaluation is deterministic', () => {
  const input = rationalCylinder(), copy = structuredClone(input), s = normalise(input);
  input.control[0]![0]![0] = 123;
  assert.deepEqual(s, copy);
  const saved = JSON.stringify(s);
  const result = JSON.stringify([point(s, 0.4, 0.3), curvature(s, 0.4, 0.3), normal(s, 0.4, 0.3)]);
  assert.equal(result, JSON.stringify([point(s, 0.4, 0.3), curvature(s, 0.4, 0.3), normal(s, 0.4, 0.3)]));
  assert.equal(JSON.stringify(s), saved);
  const raw = { kind: 'extrude', profile: curve.api.segmental(8, 2), length_m: 4 };
  const normalised = normalise(raw);
  raw.profile.start[0] = -100;
  vectorNear(point(normalised, 0, 0), [-4, 0, 0]);
});
