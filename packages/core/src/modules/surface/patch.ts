import type { Jet, Patch, Vec3 } from './types.ts';
import { cross, fault, norm } from './math.ts';

type Basis = { value: number[]; first: number[]; second: number[] };

const knotCache = new Map<number, number[]>();
function knotsOf(count: number): number[] {
  let knots = knotCache.get(count);
  if (!knots) {
    knots = Array.from({ length: count + 4 }, (_, i) => i < 4 ? 0 : i >= count ? 1 : (i - 3) / (count - 3));
    if (knotCache.size > 128) knotCache.clear();
    knotCache.set(count, knots);
  }
  return knots;
}
/** The knot span holding t; only basis functions span - 3 to span are nonzero there. */
const spanOf = (count: number, t: number) => t === 1 ? count - 1 : Math.min(count - 1, 3 + Math.floor(t * (count - 3)));

/** Cox-de Boor basis and its first two analytic derivatives, including endpoint limits. */
export function basis(count: number, t: number): Basis {
  const knots = knotsOf(count), span = spanOf(count, t);
  let value = Array<number>(count + 3).fill(0), first = [...value], second = [...value];
  value[span] = 1;
  for (let degree = 1; degree <= 3; degree++) {
    const next = Array<number>(count + 3 - degree).fill(0), d = [...next], dd = [...next];
    for (let i = 0; i < next.length; i++) {
      const left = knots[i + degree]! - knots[i]!, right = knots[i + degree + 1]! - knots[i + 1]!;
      if (left > 0) {
        next[i] = (t - knots[i]!) / left * value[i]!;
        d[i] = degree / left * value[i]!;
        dd[i] = degree / left * first[i]!;
      }
      if (right > 0) {
        next[i] = next[i]! + (knots[i + degree + 1]! - t) / right * value[i + 1]!;
        d[i] = d[i]! - degree / right * value[i + 1]!;
        dd[i] = dd[i]! - degree / right * first[i + 1]!;
      }
    }
    value = next;
    first = d;
    second = dd;
  }
  return { value, first, second };
}

export function patchJet(patch: Patch, u: number, v: number): Jet {
  const rows = patch.control.length, columns = patch.control[0]!.length;
  const bu = basis(rows, u), bv = basis(columns, v), origin = patch.control[0]![0]!;
  // Only the 4 x 4 control points under the knot span carry a nonzero basis value. Every omitted
  // term is exactly zero, so summing the window alone gives the same bits as summing the whole net.
  const iLow = Math.max(0, spanOf(rows, u) - 3), iHigh = Math.min(rows - 1, spanOf(rows, u));
  const jLow = Math.max(0, spanOf(columns, v) - 3), jHigh = Math.min(columns - 1, spanOf(columns, v));
  // Translation and a common weight factor leave a rational surface unchanged, and
  // keep the quotient-rule derivatives accurate for large site coordinates/weights.
  let weightScale = 0;
  for (const row of patch.control) for (const c of row) weightScale = Math.max(weightScale, c[3] ?? 1);
  const h = Array.from({ length: 6 }, () => [0, 0, 0, 0]);
  for (let i = iLow; i <= iHigh; i++) for (let j = jLow; j <= jHigh; j++) {
    const c = patch.control[i]![j]!, w = (c[3] ?? 1) / weightScale;
    const coeff = [bu.value[i]! * bv.value[j]!, bu.first[i]! * bv.value[j]!, bu.value[i]! * bv.first[j]!,
      bu.second[i]! * bv.value[j]!, bu.first[i]! * bv.first[j]!, bu.value[i]! * bv.second[j]!];
    const homogeneous = [(c[0] - origin[0]) * w, (c[1] - origin[1]) * w, (c[2] - origin[2]) * w, w];
    for (let d = 0; d < 6; d++) for (let k = 0; k < 4; k++) h[d]![k] = h[d]![k]! + coeff[d]! * homogeneous[k]!;
  }
  const [h0, hu, hv, huu, huv, hvv] = h as [number[], number[], number[], number[], number[], number[]];
  const w = h0[3]!;
  if (!(w > 0) || !Number.isFinite(w)) fault('control', 'weights exceed numeric range', 'use positive weights such as 1');
  const p = [0, 0, 0] as Vec3, du = [...p] as Vec3, dv = [...p] as Vec3;
  const duu = [...p] as Vec3, duv = [...p] as Vec3, dvv = [...p] as Vec3;
  for (const k of [0, 1, 2] as const) {
    p[k] = h0[k]! / w;
    du[k] = (hu[k]! - hu[3]! * p[k]) / w;
    dv[k] = (hv[k]! - hv[3]! * p[k]) / w;
    duu[k] = (huu[k]! - 2 * hu[3]! * du[k] - huu[3]! * p[k]) / w;
    duv[k] = (huv[k]! - hu[3]! * dv[k] - hv[3]! * du[k] - huv[3]! * p[k]) / w;
    dvv[k] = (hvv[k]! - 2 * hv[3]! * dv[k] - hvv[3]! * p[k]) / w;
    p[k] += origin[k];
  }
  // Preserve exact collapsed boundary rows/columns instead of normalising
  // quotient-rule roundoff into a spurious direction at a pole.
  const collapsed = (edge: Patch['control'][number]) => edge.every(c => c.slice(0, 3).every((x, k) => x === edge[0]![k]));
  if (u === 0 || u === 1) {
    const edge = patch.control[u === 0 ? 0 : rows - 1]!;
    if (collapsed(edge)) { dv.fill(0); dvv.fill(0); }
  }
  if (v === 0 || v === 1) {
    const edge = patch.control.map(row => row[v === 0 ? 0 : columns - 1]!);
    if (collapsed(edge)) { du.fill(0); duu.fill(0); }
  }
  return { p, du, dv, duu, duv, dvv };
}

/** Seek a regular point in each polynomial knot cell; collapsed edges are valid. */
export function patchHasArea(patch: Patch): boolean {
  const points = patch.control.flat(), origin = points[0]!;
  const delta = (p: typeof origin): Vec3 => [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
  const direction = points.map(delta).find(d => norm(d) > 0);
  if (!direction || points.every(p => norm(cross(direction, delta(p))) === 0)) return false;
  const sameCurve = (a: typeof points, b: typeof points) => a.every((c, j) =>
    c.slice(0, 3).every((x, k) => x === b[j]![k]) &&
    (c[3] ?? 1) / (a[0]![3] ?? 1) === (b[j]![3] ?? 1) / (b[0]![3] ?? 1));
  if (patch.control.every(row => sameCurve(row, patch.control[0]!))) return false;
  const columns = patch.control[0]!.map((_, j) => patch.control.map(row => row[j]!));
  if (columns.every(col => sameCurve(col, columns[0]!))) return false;
  const nu = patch.control.length - 3, nv = patch.control[0]!.length - 3;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    // A rational bicubic Jacobian numerator has degree at most 11 in each
    // variable. Twelve distinct interior samples cannot all be roots unless
    // it vanishes on the cell. Usually the first sample establishes area.
    for (let a = 0; a < 12; a++) for (let b = 0; b < 12; b++) {
      const jet = patchJet(patch, (i + (a + 0.5) / 12) / nu, (j + (b + 0.5) / 12) / nv);
      if (norm(cross(jet.du, jet.dv)) > 32 * Number.EPSILON * norm(jet.du) * norm(jet.dv)) return true;
    }
  }
  return false;
}

/** Composite Simpson quadrature, >=96 x 96 cells, with every knot on a cell edge. */
export function patchArea(patch: Patch): number {
  const uSpans = patch.control.length - 3, vSpans = patch.control[0]!.length - 3;
  const nu = 2 * Math.ceil(48 / uSpans) * uSpans, nv = 2 * Math.ceil(48 / vSpans) * vSpans;
  const weight = (i: number, n: number) => i === 0 || i === n ? 1 : i % 2 === 0 ? 2 : 4;
  let area_m2 = 0;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const jet = patchJet(patch, i / nu, j / nv);
    area_m2 += weight(i, nu) * weight(j, nv) * norm(cross(jet.du, jet.dv));
  }
  return area_m2 / (9 * nu * nv);
}
