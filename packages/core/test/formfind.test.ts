import assert from 'node:assert/strict';
import test from 'node:test';
import { registry, buildDoc } from '../src/design.ts';
import { solve, solveGraph, residual } from '../src/modules/formfind/solve.ts';
import { deviation } from '../src/modules/formfind/fit.ts';
import type { Inputs, Branch } from '../src/modules/formfind/types.ts';
import type { Point3, Spec } from '../src/model.ts';

const base: Inputs = { kind: 'formfind', plan: { size_m: [6, 6] }, grid: [8, 8],
  supports: { edges: ['u0', 'u1', 'v0', 'v1'], corners: [] }, q_ratio: [1, 1], rise_m: 1, load_kpa: 1 };
const close = (a: number, b: number, tolerance = 1e-12) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);

test('uniform chain is a parabola; doubling densities halves sag, preserving x and y', () => {
  const n = 16, points: Point3[] = Array.from({ length: n + 1 }, (_, k) => [k / n, 0, 0]);
  const fixed = points.map((_, k) => k === 0 || k === n);
  const loads: Point3[] = points.map(() => [0, 0, 1 / n]);
  const branches: Branch[] = points.slice(1).map((_, k) => [k, k + 1, 2]);
  const net = solveGraph(points, fixed, branches, loads);
  const doubled = solveGraph(points, fixed, branches.map(([a, b, q]) => [a, b, 2 * q]), loads);
  net.forEach((p, k) => {
    close(p[0], k / n); close(p[1], 0); close(p[2], k * (n - k) / (4 * n));
    close(doubled[k]![2], p[2] / 2); close(doubled[k]![0], p[0]);
  });
  assert.ok(residual(net, fixed, branches, loads) < 1e-12);
});

test('four supported edges preserve the plan grid, mirrors, target rise and equilibrium', () => {
  const net = solve(base), [nu, nv] = base.grid;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const p = net.points[i * (nv + 1) + j]!, a = net.points[(nu - i) * (nv + 1) + j]!;
    const b = net.points[i * (nv + 1) + nv - j]!;
    close(p[0], i * 6 / nu); close(p[1], j * 6 / nv); close(p[2], a[2]); close(p[2], b[2]);
  }
  assert.equal(Math.max(...net.points.map(p => p[2])), base.rise_m);
  assert.ok(net.max_equilibrium_residual_kn < 1e-9);
  const double = solve({ ...base, q_ratio: [2, 2] }), higher = solve({ ...base, rise_m: 2 });
  close(double.q_scale, net.q_scale / 2);
  net.points.forEach((p, k) => { p.forEach((v, c) => close(v, double.points[k]![c]!)); close(higher.points[k]![2], 2 * p[2]); });
});

test('free edges move in plan; edge cables and tributary areas enter equilibrium', () => {
  const s: Inputs = { ...base, supports: { edges: ['u0', 'u1'], corners: [] }, edge_q_ratio: 4 };
  const net = solve(s), weak = solve({ ...s, edge_q_ratio: 1 });
  assert.ok(net.points[4 * 9]![1] > 0.1);
  assert.ok(net.points[4 * 9]![1] < weak.points[4 * 9]![1]);
  close(net.loads[0]![2], 0.75 ** 2 / 4);
  close(net.loads[9]![2], 0.75 ** 2 / 2);
  close(net.loads[10]![2], 0.75 ** 2);
  assert.ok(net.max_equilibrium_residual_kn < 1e-9);
  assert.ok(net.branches.some(([a, b, q]) => a === 0 && b === 9 && q === 4));
});

test('corners, default edge ratio and boundary grid limits solve deterministically', () => {
  for (const grid of [[2, 2], [61, 61]] as [number, number][]) {
    const s = { ...base, grid }, a = solve(s), b = solve(s);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    assert.ok(a.max_equilibrium_residual_kn < 1e-9);
  }
  const s: Inputs = { ...base, supports: { edges: [], corners: ['u0v0', 'u1v0', 'u0v1', 'u1v1'] } };
  assert.deepEqual(solve(s), solve({ ...s, edge_q_ratio: 1 }));
});

test('invalid inputs and unsupported graph refuse with specific teaching messages', () => {
  for (const [changes, field] of [
    [{ grid: [1, 8] }, 'grid'], [{ grid: [62, 8] }, 'grid'], [{ grid: [2.5, 8] }, 'grid'],
    [{ q_ratio: [0, 1] }, 'q_ratio'], [{ q_ratio: [-1, 1] }, 'q_ratio'], [{ edge_q_ratio: Infinity }, 'edge_q_ratio'],
    [{ rise_m: 0 }, 'rise_m'], [{ load_kpa: 0 }, 'load_kpa'], [{ plan: { size_m: [6, NaN] } }, 'plan.size_m'],
    [{ supports: { edges: [], corners: [] } }, 'supports'],
    [{ supports: { edges: [], corners: ['u0v0'] } }, 'supports'],
    [{ supports: { edges: ['u0', 'u0'], corners: [] } }, 'supports.edges'],
    [{ supports: { edges: ['east'], corners: [] } }, 'supports.edges'],
  ] as const) assert.throws(() => solve({ ...base, ...changes } as Inputs), (e: Error) => e.message.startsWith(`surface.${field}:`) && e.message.includes('; '));
  assert.throws(() => solveGraph([[0, 0, 0], [1, 0, 0], [2, 0, 0]], [true, false, false], [[1, 2, 1]], [[0, 0, 0], [0, 0, 1], [0, 0, 1]]), /connect every free component/);
});

test('fit uses distances to the surface, refines to tolerance and preserves inputs', async () => {
  const reg = await registry(), api = reg.get('formfind').api!, spline = reg.get('surface').api!;
  const original = JSON.stringify(base), built = api.build(base, 0.005);
  assert.equal(JSON.stringify(base), original);
  assert.ok(built.surface.fit_deviation_m <= 0.005);
  assert.ok(Math.abs(built.measurements.highest_point_m[2] - 1) < 0.01);
  const p = { kind: 'patch' as const, control: Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j): Point3 => [i / 3, j / 3, 0])) };
  // Deliberately misleading parameter hints; every point still lies on the plane.
  close(deviation(p, [[0.25, 0.75, 0], [0.4, 0.2, 0], [0.8, 0.8, 0], [0.3, 0.2, 0]], [1, 1], spline as any), 0);
  assert.throws(() => api.build(base, 1e-20), /one control point per net node.*coarser grid.*lower rise_m/);
  const finer = api.build({ ...base, grid: [16, 16] }, 0.005);
  assert.ok(Math.abs(finer.measurements.highest_point_m[2] / built.measurements.highest_point_m[2] - 1) < 0.01);
});

test('normalised spec retains original formfind inputs; repeat documents are byte-identical', async () => {
  const spec: Spec = { id: 'found', profile: 'robotic-forming', surface: base };
  const reg = await registry(), first = buildDoc(spec, reg);
  assert.deepEqual(first.spec.surface, base);
  assert.equal(first.surface.kind, 'formfind');
  assert.equal(reg.get('surface').api!.normalise(first.surface).kind, 'patch');
  assert.equal(JSON.stringify(buildDoc(JSON.parse(JSON.stringify(spec)), reg)), JSON.stringify(first));
});

// The 12 x 8 m pilot (fs-fix15): free edges u0 and u1 move inward in plan, so boundary nodes project onto the patch's
// boundary curve. The former projection stalled there and recorded 2.73 mm against a true 2.11 mm, and the 8 x 8 patch it
// accepted left the interpolating net surface by 6.6 mm between nodes against a 5 mm tolerance.
const pilot: Inputs = { kind: 'formfind', plan: { size_m: [12, 8] }, grid: [24, 16], supports: { edges: ['v0', 'v1'], corners: [] },
  q_ratio: [2, 1], edge_q_ratio: 2, rise_m: 2.5, load_kpa: 0.5 };

test('pilot net: recorded node deviation is the true distance and the patch stays within tolerance between nodes', async () => {
  const reg = await registry(), api = reg.get('formfind').api!, spline = reg.get('surface').api! as any;
  const { fit: fitNet, departure } = await import('../src/modules/formfind/fit.ts');
  const net = solve(pilot), coarse = fitNet(net.points, pilot.grid, [8, 8], spline);
  // Independent oracle: the node's distance can be no larger than to any surface point; a 1/400 parameter scan of the
  // worst boundary node, refined locally, finds the closest point on the u = 1 edge.
  const node = net.points[24 * 17 + 2]!, at = (u: number, v: number) => spline.patchJet(coarse, u, v).p as Point3;
  const gap = (u: number, v: number) => Math.hypot(...at(u, v).map((x, c) => x - node[c]!));
  let best = { d: Infinity, u: 0, v: 0 };
  for (let i = 0; i <= 400; i++) for (let j = 0; j <= 400; j++) { const d = gap(i / 400, j / 400); if (d < best.d) best = { d, u: i / 400, v: j / 400 }; }
  for (let h = 1 / 400; h > 1e-10; h /= 4) for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) {
    const u = Math.max(0, Math.min(1, best.u + a * h)), v = Math.max(0, Math.min(1, best.v + b * h)), d = gap(u, v);
    if (d < best.d) best = { d, u, v };
  }
  assert.equal(best.u, 1);
  close(deviation(coarse, [node], [1, 1], spline), best.d, 1e-9);
  close(best.d, 0.0021119680, 1e-9);
  const reference = fitNet(net.points, pilot.grid, [25, 17], spline);
  assert.ok(departure(coarse, reference, spline) > 0.0065);
  const built = api.build(pilot, 0.005), patch = { kind: 'patch' as const, control: built.surface.control };
  assert.ok(built.surface.fit_deviation_m <= 0.005 && departure(patch, reference, spline) <= 0.005);
  close(built.surface.fit_deviation_m, deviation(patch, net.points, pilot.grid, spline), 0);
  assert.equal(built.surface.q_scale, net.q_scale);
  assert.equal(built.surface.max_equilibrium_residual_kn, net.max_equilibrium_residual_kn);
});
