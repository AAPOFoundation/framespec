import type { Curvature, Jet, Vec3 } from './types.ts';

export function fault(path: string, what: string, fix: string): never {
  throw new Error(`surface.${path}: ${what}; ${fix}`);
}
export function parameter(value: number, path: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) fault(path, 'outside the surface', 'use a value in [0, 1]');
}
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: Vec3): number => Math.hypot(...a);
export class SingularNormalError extends Error {}
export function singular(what: string): never {
  throw new SingularNormalError(`surface.normal: ${what}; use a regular patch or a smooth axis pole`);
}
export function unit(a: Vec3): Vec3 {
  const length = norm(a);
  if (!(length > 0) || !Number.isFinite(length)) {
    singular('singular surface point');
  }
  return [a[0] / length, a[1] / length, a[2] / length];
}
export function classify(k1: number, k2: number): Curvature {
  // A developable cone has a zero meridional curvature even at its apex limit.
  const gauss_per_m2 = k1 === 0 || k2 === 0 ? 0 : k1 * k2;
  const k_max_per_m = Math.max(Math.abs(k1), Math.abs(k2));
  const single = Math.abs(gauss_per_m2) < 1e-6 * k_max_per_m ** 2 || Math.abs(gauss_per_m2) < k_max_per_m * 1e-6;
  return { gauss_per_m2, k_max_per_m, k1_per_m: Math.max(k1, k2), k2_per_m: Math.min(k1, k2),
    class: k_max_per_m < 1e-6 ? 'flat' : single ? 'single' : 'double' };
}

export function patchCurvature(j: Jet, sign = 1): Curvature {
  const n = unit(cross(j.du, j.dv)).map(x => sign * x) as Vec3;
  // Express the second fundamental form in an orthonormal tangent frame. This avoids
  // subtracting two nearly equal numbers for the first form's determinant E*G-F*F.
  const uLength_m = norm(j.du), along_m = dot(j.du, j.dv) / uLength_m;
  const across_m = norm(cross(j.du, j.dv)) / uLength_m;
  const e_m = dot(n, j.duu), f_m = dot(n, j.duv), g_m = dot(n, j.dvv);
  const a_per_m = e_m / uLength_m ** 2;
  const b_per_m = (f_m / uLength_m - along_m * a_per_m) / across_m;
  const c_per_m = (g_m - 2 * along_m * f_m / uLength_m + along_m ** 2 * a_per_m) / across_m ** 2;
  const mean_per_m = (a_per_m + c_per_m) / 2;
  const halfDifference_per_m = Math.hypot((a_per_m - c_per_m) / 2, b_per_m);
  return classify(mean_per_m + halfDifference_per_m, mean_per_m - halfDifference_per_m);
}

/** Fractions of a minor arc at coordinate extrema, including both endpoints. */
export function extrema(start_rad: number, sweep_rad: number): number[] {
  const ts = [0, 1];
  const lo_rad = Math.min(start_rad, start_rad + sweep_rad), hi_rad = Math.max(start_rad, start_rad + sweep_rad);
  for (let k = Math.ceil(lo_rad / (Math.PI / 2)); k <= Math.floor(hi_rad / (Math.PI / 2)); k++) {
    ts.push((k * Math.PI / 2 - start_rad) / sweep_rad);
  }
  return ts;
}
