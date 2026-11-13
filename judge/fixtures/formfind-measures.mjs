// Analytic/metamorphic oracles for the independent solver, registered in measure.cases.
import { solveFdm, solveForceGraph, equilibriumResidual } from '../lib/fdm.mjs';
export function chainOracle(cells, q, load, perturb = {}) {
  const initial = Array.from({ length: cells + 1 }, (_, i) => [i, 0, 0]), fixed = initial.map((_, i) => i === 0 || i === cells);
  const branches = Array.from({ length: cells }, (_, i) => [i, i + 1, q]), loads = initial.map(() => [0, 0, load]);
  const points = solveForceGraph(initial, fixed, branches, loads), doubled = solveForceGraph(initial, fixed, branches.map(([a, b, density]) => [a, b, 2 * density]), loads);
  // Deliberately corrupt one free node only in seeded oracle-sensitivity cases.
  // Nonzero analytic expectations prove the error reducers notice a wrong solve.
  if (perturb.point) points[1] = points[1].map((v, axis) => v + perturb.point[axis]);
  if (perturb.doubled) doubled[1] = doubled[1].map((v, axis) => v + perturb.doubled[axis]);
  // 2z_i-z_(i-1)-z_(i+1)=load/q, z_0=z_n=0 -> z_i=load*i*(n-i)/(2q).
  const exact = initial.map((_, i) => load * i * (cells - i) / (2 * q)), scale = Math.max(...exact);
  return { parabola_relative: Math.max(...points.map((p, i) => Math.abs(p[2] - exact[i]))) / scale,
    doubled_relative: Math.max(...doubled.map((p, i) => Math.abs(p[2] - points[i][2] / 2))) / scale,
    plan_error: Math.max(...points.map((p, i) => Math.abs(p[0] - i))), residual_kn: equilibriumResidual(points, fixed, branches, loads) };
}
export function netOracle(inputs) {
  const net = solveFdm(inputs), [nu, nv] = inputs.grid, [x, y] = inputs.plan.size_m, node = (i, j) => net.points[i * (nv + 1) + j];
  let symmetry = 0, grid = 0;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const p = node(i, j), u = node(nu - i, j), v = node(i, nv - j);
    symmetry = Math.max(symmetry, Math.abs(p[0] + u[0] - x), Math.abs(p[1] - u[1]), Math.abs(p[2] - u[2]), Math.abs(p[0] - v[0]), Math.abs(p[1] + v[1] - y), Math.abs(p[2] - v[2]));
    grid = Math.max(grid, Math.abs(p[0] - i * x / nu), Math.abs(p[1] - j * y / nv));
  }
  return { symmetry_m: symmetry, grid_m: grid, residual_kn: net.max_equilibrium_residual_kn,
    rise_error_m: Math.abs(Math.max(...net.points.map(p => p[2])) - inputs.rise_m), q_scale: net.q_scale,
    supported: net.fixed.filter(Boolean).length, nodes: net.points.length };
}
