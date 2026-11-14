// Measurements of a recorded form-found patch, using the judge's existing spline evaluator.
import { closestPatch, boundedPatchHeight } from './patch-search.mjs';
import { solveFdm } from './fdm.mjs';
export function formPatch(s) {
  const c = s?.control;
  if (!Array.isArray(c) || c.length < 4 || !c.every(r => Array.isArray(r) && r.length >= 4 && r.length === c[0].length && r.every(p => Array.isArray(p) && (p.length === 3 || p.length === 4) && p.every(Number.isFinite) && (p.length === 3 || p[3] > 0)))) throw Error('record a finite bicubic patch control net');
  return { kind: 'patch', control: c };
}
export const pointPatchDistance = (patch, point, hint) => closestPatch(patch, point, hint).d;
export function netDeviation(patch, net, grid) {
  const [nu, nv] = grid;
  return Math.max(...net.map((p, k) => pointPatchDistance(patch, p, [Math.floor(k / (nv + 1)) / nu, (k % (nv + 1)) / nv])));
}
export const patchHeight = boundedPatchHeight;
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
