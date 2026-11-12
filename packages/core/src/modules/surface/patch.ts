import type { Jet, Patch, Vec3 } from './types.ts';
import { cross, fault, norm } from './math.ts';

type Basis = { value: number[]; first: number[]; second: number[] };

/** Cox-de Boor basis and its first two analytic derivatives, including endpoint limits. */
function basis(count: number, t: number): Basis {
  const knots = Array.from({ length: count + 4 }, (_, i) => i < 4 ? 0 : i >= count ? 1 : (i - 3) / (count - 3));
  const span = t === 1 ? count - 1 : Math.min(count - 1, 3 + Math.floor(t * (count - 3)));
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
  // Translation and a common weight factor leave a rational surface unchanged, and
  // keep the quotient-rule derivatives accurate for large site coordinates/weights.
  let weightScale = 0;
  for (const row of patch.control) for (const c of row) weightScale = Math.max(weightScale, c[3] ?? 1);
  const h = Array.from({ length: 6 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) {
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
  return { p, du, dv, duu, duv, dvv };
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
