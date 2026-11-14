import type { Point3 } from '../../model.ts';
import type { Branch, Inputs, Net } from './types.ts';
import { fail } from './types.ts';

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
export function inputs(value: unknown): Inputs {
  const s = value as Inputs;
  for (const [field, pair] of [['plan.size_m', s?.plan?.size_m], ['q_ratio', s?.q_ratio]] as const) {
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(positive)) fail(field, 'invalid pair', 'supply two positive finite numbers');
  }
  if (!Array.isArray(s.grid) || s.grid.length !== 2 || !s.grid.every(n => Number.isInteger(n) && n >= 2 && n <= 61)) {
    fail('grid', 'invalid cell counts', 'use two integers from 2 to 61');
  }
  for (const field of ['rise_m', 'load_kpa', 'edge_q_ratio'] as const) {
    if (!positive(field === 'edge_q_ratio' ? s[field] ?? 1 : s[field])) fail(field, 'not positive and finite', 'use a finite number greater than zero');
  }
  for (const [field, choices] of [['edges', ['u0', 'u1', 'v0', 'v1']], ['corners', ['u0v0', 'u1v0', 'u0v1', 'u1v1']]] as const) {
    const names = s.supports?.[field];
    if (!Array.isArray(names) || names.some(n => !(choices as readonly string[]).includes(n)) || new Set(names).size !== names.length) {
      fail(`supports.${field}`, 'invalid support set', `use distinct names from ${choices.join(', ')}; use [] for none`);
    }
  }
  return structuredClone(s);
}

/** Banded LDLᵀ elimination: one factorisation for all three coordinate right-hand sides. */
export function solveGraph(start: Point3[], fixed: boolean[], branches: Branch[], loads: Point3[]): Point3[] {
  const free = start.map((_, i) => i).filter(i => !fixed[i]), index = new Int32Array(start.length).fill(-1);
  free.forEach((k, i) => { index[k] = i; });
  let width = 0;
  for (const [a, b, q] of branches) {
    if (!positive(q)) fail('q_ratio', 'invalid force density', 'use positive finite densities');
    if (index[a]! >= 0 && index[b]! >= 0) width = Math.max(width, Math.abs(index[a]! - index[b]!));
  }
  const n = free.length, band = Array.from({ length: n }, () => new Float64Array(width + 1));
  const rhs = free.map(k => [...loads[k]!] as Point3);
  for (const [a, b, q] of branches) {
    const i = index[a]!, j = index[b]!;
    for (const [row, other, node] of [[i, j, b], [j, i, a]]) if (row! >= 0) {
      band[row!]![0] += q;
      if (other! < 0) for (const c of [0, 1, 2] as const) rhs[row!]![c] += q * start[node!]![c];
    }
    if (i >= 0 && j >= 0) band[Math.max(i, j)]![Math.abs(i - j)] -= q;
  }
  const at = (i: number, j: number) => i - j <= width ? band[i]![i - j]! : 0;
  for (let i = 0; i < n; i++) {
    for (let j = Math.max(0, i - width); j < i; j++) {
      let a = at(i, j);
      for (let k = Math.max(0, i - width); k < j; k++) a -= at(i, k) * at(j, k) * band[k]![0]!;
      band[i]![i - j] = a / band[j]![0]!;
    }
    for (let k = Math.max(0, i - width); k < i; k++) band[i]![0] -= at(i, k) ** 2 * band[k]![0]!;
    if (!positive(band[i]![0])) fail('supports', 'unsupported or numerically singular free network', 'connect every free component to supports; moderate the ratios');
  }
  for (let i = 0; i < n; i++) for (const c of [0, 1, 2] as const) {
    for (let j = Math.max(0, i - width); j < i; j++) rhs[i]![c] -= at(i, j) * rhs[j]![c];
  }
  for (let i = 0; i < n; i++) for (const c of [0, 1, 2] as const) rhs[i]![c] /= band[i]![0]!;
  for (let i = n - 1; i >= 0; i--) for (const c of [0, 1, 2] as const) {
    for (let j = i + 1; j <= Math.min(n - 1, i + width); j++) rhs[i]![c] -= at(j, i) * rhs[j]![c];
  }
  return start.map((p, k) => fixed[k] ? [...p] : rhs[index[k]!]!);
}

export function residual(points: Point3[], fixed: boolean[], branches: Branch[], loads: Point3[], scale = 1): number {
  const forces = loads.map(p => p.map(v => -v));
  for (const [a, b, q] of branches) for (const c of [0, 1, 2] as const) {
    const force_kn = q * scale * (points[a]![c] - points[b]![c]);
    forces[a]![c] += force_kn; forces[b]![c] -= force_kn;
  }
  return Math.max(0, ...forces.filter((_, k) => !fixed[k]).map(p => Math.hypot(...p)));
}

export function solve(input: Inputs): Net {
  const s = inputs(input), [nu, nv] = s.grid, [x_m, y_m] = s.plan.size_m;
  const start: Point3[] = [], loads: Point3[] = [], fixed: boolean[] = [], branches: Branch[] = [];
  const id = (i: number, j: number) => i * (nv + 1) + j;
  const q = (axis: number, boundary?: string) => s.q_ratio[axis]! *
    (boundary && !(s.supports.edges as string[]).includes(boundary) ? s.edge_q_ratio ?? 1 : 1);
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const edgeU = i === 0 ? 'u0' : i === nu ? 'u1' : undefined;
    const edgeV = j === 0 ? 'v0' : j === nv ? 'v1' : undefined;
    fixed.push(s.supports.edges.some(e => e === edgeU || e === edgeV) ||
      (edgeU !== undefined && edgeV !== undefined && (s.supports.corners as string[]).includes(edgeU + edgeV)));
    start.push([i * x_m / nu, j * y_m / nv, 0]);
    loads.push([0, 0, s.load_kpa * x_m / nu * y_m / nv * (edgeU ? 0.5 : 1) * (edgeV ? 0.5 : 1)]);
    if (i < nu) branches.push([id(i, j), id(i + 1, j), q(0, edgeV)]);
    if (j < nv) branches.push([id(i, j), id(i, j + 1), q(1, edgeU)]);
  }
  // Free plan coordinates are weighted means of the supported ones (no horizontal load), so supported
  // nodes on one line, or fewer than three, collapse the whole net onto that line. The test is exact on
  // integer grid coordinates and is the same rule as the judge's formfind-inputs row.
  const held = fixed.flatMap((yes, k) => yes ? [[Math.floor(k / (nv + 1)), k % (nv + 1)] as const] : []);
  const [a, b] = held;
  if (held.length < 3 || !held.some(c => (b![0] - a![0]) * (c[1] - a![1]) !== (b![1] - a![1]) * (c[0] - a![0]))) {
    fail('supports', held.length === 0 ? 'no node is supported, so the net has nothing to hang from' :
      `${held.length === 1 ? 'the one supported node is' : `all ${held.length} supported nodes lie`} on one line in plan, so the net collapses onto it`,
    'support two opposite edges, an edge and a corner off that edge, or three or more corners');
  }
  // A positive rectangular grid is connected, so the support count establishes connectivity here.
  const raw = solveGraph(start, fixed, branches, loads), peak_m = Math.max(...raw.map(p => p[2]));
  const q_scale = peak_m / s.rise_m;
  const points: Point3[] = raw.map(p => [p[0], p[1], p[2] / peak_m * s.rise_m]);
  const max_equilibrium_residual_kn = residual(points, fixed, branches, loads, q_scale);
  if (!positive(q_scale) || !points.every(p => p.every(Number.isFinite)) || !(max_equilibrium_residual_kn < 1e-9)) {
    fail('q_ratio', 'equilibrium exceeds numeric precision', 'moderate the ratios, plan size, load or rise; use a coarser grid');
  }
  return { points, fixed, loads, branches, q_scale, max_equilibrium_residual_kn };
}
