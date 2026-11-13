// Measurements of a recorded form-found patch, using the judge's existing spline evaluator.
import { patchPoint } from './patch.mjs';
import { solveFdm } from './fdm.mjs';
const clamp = t => Math.max(0, Math.min(1, t));
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
export function formPatch(s) {
  const c = s?.control;
  if (!Array.isArray(c) || c.length < 4 || !c.every(r => Array.isArray(r) && r.length >= 4 && r.length === c[0].length && r.every(p => Array.isArray(p) && (p.length === 3 || p.length === 4) && p.every(Number.isFinite) && (p.length === 3 || p[3] > 0)))) throw Error('record a finite bicubic patch control net');
  return { kind: 'patch', control: c };
}
// Minimise |S(u,v)-p|^2 with projected Gauss-Newton and backtracking. A lattice
// supplies independent starts: the recorded parameter of a node is not trusted.
export function pointPatchDistance(patch, point, hint = [0.5, 0.5]) {
  const evaluate = uv => distance(patchPoint(patch, ...uv), point);
  const starts = [[...hint]];
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) starts.push([i / 4, j / 4]);
  starts.sort((a, b) => evaluate(a) - evaluate(b));
  let best = Infinity;
  for (const start of starts.slice(0, 4)) {
    let uv = start, error = evaluate(uv);
    for (let step = 0; step < 35 && error > 1e-12; step++) {
      const p = patchPoint(patch, ...uv), residual = p.map((x, c) => x - point[c]);
      const derivative = axis => {
        const low = [...uv], high = [...uv]; low[axis] = clamp(uv[axis] - 1e-5); high[axis] = clamp(uv[axis] + 1e-5);
        const a = patchPoint(patch, ...low), b = patchPoint(patch, ...high);
        return a.map((x, c) => (b[c] - x) / (high[axis] - low[axis]));
      };
      const u = derivative(0), v = derivative(1), dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0);
      const aa = dot(u, u), ab = dot(u, v), bb = dot(v, v), ru = dot(u, residual), rv = dot(v, residual), det = aa * bb - ab * ab;
      if (!(det > 1e-24)) break;
      const delta = [(bb * ru - ab * rv) / det, (aa * rv - ab * ru) / det];
      let accepted = false;
      for (let fraction = 1; fraction >= 1 / 1024; fraction /= 2) {
        const next = uv.map((x, i) => clamp(x - fraction * delta[i])), e = evaluate(next);
        if (e < error) { uv = next; error = e; accepted = true; break; }
      }
      if (!accepted) break;
    }
    best = Math.min(best, error);
  }
  return best;
}
export function netDeviation(patch, net, grid) {
  const [nu, nv] = grid;
  return Math.max(...net.map((p, k) => pointPatchDistance(patch, p, [Math.floor(k / (nv + 1)) / nu, (k % (nv + 1)) / nv])));
}
// Sample each spline span, then refine each competitive local peak by a shrinking
// parameter-space search. Boundaries are included; the control polygon is not a peak.
export function patchHeight(patch) {
  const nu = Math.max(24, (patch.control.length - 3) * 8), nv = Math.max(24, (patch.control[0].length - 3) * 8), candidates = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const uv = [i / nu, j / nv]; candidates.push({ uv, z: patchPoint(patch, ...uv)[2] });
  }
  candidates.sort((a, b) => b.z - a.z);
  let highest = -Infinity;
  for (const candidate of candidates.slice(0, 16)) {
    let { uv, z } = candidate;
    for (let h = 1 / Math.min(nu, nv); h > 1e-9; h /= 2) {
      for (let repeat = 0; repeat < 8; repeat++) {
        let next = uv, top = z;
        for (const du of [-h, 0, h]) for (const dv of [-h, 0, h]) { const at = [clamp(uv[0] + du), clamp(uv[1] + dv)], value = patchPoint(patch, ...at)[2]; if (value > top) { top = value; next = at; } }
        if (top === z) break;
        uv = next; z = top;
      }
    }
    highest = Math.max(highest, z);
  }
  return highest;
}
// Cache only immutable-by-content values, so in-place fixture edits cannot retain a stale solve.
const measurements = new Map();
export function formMeasurements(surface) {
  // Claimed results do not affect any measurement. Excluding them also lets
  // honesty fixtures reuse the same independent solve while changing a claim.
  const { plan, grid, supports, q_ratio, edge_q_ratio, rise_m, load_kpa, control } = surface;
  const key = JSON.stringify({ plan, grid, supports, q_ratio, edge_q_ratio, rise_m, load_kpa, control });
  if (measurements.has(key)) return measurements.get(key);
  const patch = formPatch(surface), net = solveFdm(surface);
  const result = { ...net, fit_deviation_m: netDeviation(patch, net.points, surface.grid), height_m: patchHeight(patch) };
  if (measurements.size >= 64) measurements.clear();
  measurements.set(key, result); return result;
}
