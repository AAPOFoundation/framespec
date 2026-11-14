// Measurements of a recorded form-found patch, using the judge's existing spline evaluator.
import { closestPatch, boundedPatchHeight } from './patch-search.mjs';
import { patchPoint } from './patch.mjs';
import { fitNet } from './formfind-fit.mjs';
import { solveFdm } from './fdm.mjs';
export function formPatch(s) {
  const c = s?.control;
  if (!Array.isArray(c) || c.length < 4 || !c.every(r => Array.isArray(r) && r.length >= 4 && r.length === c[0].length && r.every(p => Array.isArray(p) && (p.length === 3 || p.length === 4) && p.every(Number.isFinite) && (p.length === 3 || p[3] > 0)))) throw Error('record a finite bicubic patch control net');
  return { kind: 'patch', control: c };
}
export const pointPatchDistance = (patch, point, hint) => closestPatch(patch, point, hint).d;
// Preserve the node-only primitive and its independent maximum-distance oracle.
export function netDeviation(patch, net, grid) {
  const [nu,nv]=grid;
  return Math.max(...net.map((p,k)=>pointPatchDistance(patch,p,[Math.floor(k/(nv+1))/nu,(k%(nv+1))/nv])));
}
export function twoWayNetDeviation(patch, net, grid) {
  let worst = netDeviation(patch, net, grid);
  const reference = { kind: 'patch', control: fitNet(net, grid) };
  // Smooth shells depart from planar/bilinear net facets by the facets' own
  // sagitta, not by a fitting error. Compare to the independent smooth refit.
  // At least 32 subdivisions and eight per knot span of BOTH surfaces; density
  // cannot be reduced by submitting a coarser or finer control net.
  const su = Math.max(32, (patch.control.length - 3) * 8, (reference.control.length - 3) * 8);
  const sv = Math.max(32, (patch.control[0].length - 3) * 8, (reference.control[0].length - 3) * 8);
  for (let i = 0; i <= su; i++) for (let j = 0; j <= sv; j++) {
    const uv = [i / su, j / sv], q = patchPoint(patch, ...uv), at = patchPoint(reference, ...uv);
    // A point at the same parameters witnesses an upper bound on nearest
    // distance. If it cannot exceed the running maximum, projection is needless.
    if (Math.hypot(...q.map((x, k) => x - at[k])) <= worst) continue;
    worst = Math.max(worst, pointPatchDistance(reference, q, uv));
  }
  return worst;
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
  // Keep the recorded node-fit claim compatible; formfind-net separately gates
  // the two-sided geometric fit. A truthful node-only claim cannot bypass it.
  const result = { ...net, fit_deviation_m: netDeviation(patch, net.points, surface.grid), two_way_deviation_m: twoWayNetDeviation(patch, net.points, surface.grid), height_m: patchHeight(patch) };
  if (measurements.size >= 64) measurements.clear();
  measurements.set(key, result); return result;
}
