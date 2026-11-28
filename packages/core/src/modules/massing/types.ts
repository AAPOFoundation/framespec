import type { Point3, Spec, Surface } from '../../model.ts';
import { planError } from '../../brief-plan.ts';

export type Side = 'n' | 'e' | 's' | 'w' | 'top';
export type Opening = { id: string; kind: 'door' | 'window' | 'skylight'; side: Side; width_m?: number; height_m?: number; sill_m?: number };
export type Brief = {
  use?: string; area_m2?: number; headroom_m?: number; height_max_m?: number; form?: string[]; openings?: Opening[];
  plan_m?: [number, number]; diameter_m?: number;
  site?: { size_m: [number, number]; long_axis?: 'ns' | 'ew' | 'any' }; axis?: 'ns' | 'ew'; north_deg?: number;
};
export type OpeningMeasure = { id: string; side: Side; pass: boolean; clear_width_m: number; clear_height_m: number; sill_m: number | null };
export type Triangle = [Point3, Point3, Point3];
/** Synthetic closed-form fixtures can supply triangles to the same skin kernel. This is not a design input or an MCP surface kind. */
export type MeshSkin = { kind: 'triangles'; triangles: Triangle[]; handles?: number };
export type Document = { surface: Surface | MeshSkin; north_deg?: number; brief_measured?: { north_deg: number } };
export type Plan = Omit<Spec, 'id'> & { north_deg: number; evaluations: number; measured: Measured; unmet: string[] };
export type FormValues = {
  single_curved_share: number; double_curved_share: number; synclastic_share: number; straight_ridge: boolean;
  rotational_fit: number; wall_share: number; flat_roof_share: number; plan_fill: number; handles: number;
  courtyard_m2: number; top_share: number; lantern_drop_share: number; height_over_sqrt_footprint: number;
};
export type Measured = {
  north_deg: number; footprint_m2: number; usable_m2: number; headroom_m?: number; headroom_share: number; plan_m: { ew: number; ns: number };
  height_m: number; lowest_m: number; axis: 'ns' | 'ew' | 'none'; site_overrun_m: number; openings: OpeningMeasure[];
  footprint_widths_m?: { min_m: number; max_m: number };
  form: Record<string, boolean | null>; form_values: FormValues;
  proportions: { rise_over_span: number; height_over_length: number; opening_wall_share: Record<string, number | null> };
};
export type Dependency = { api: Record<string, any>; probes?: Record<string, (input: any) => any> };
export type Get = (id: string) => Dependency;
export const round = (n: number, digits = 3) => Number(n.toFixed(digits));
export { headroom } from '../../brief-defaults.ts';
export const dimensions = (o: Opening) => ({ width_m: o.width_m ?? (o.kind === 'door' ? 0.9 : o.kind === 'window' ? 1.2 : 0.6),
  height_m: o.height_m ?? (o.kind === 'door' ? 2.1 : o.kind === 'window' ? 1.2 : 0.6), sill_m: o.sill_m ?? (o.kind === 'window' ? 0.9 : 0) });
export const bearing: Record<Side, number> = { n: 0, e: 90, s: 180, w: 270, top: 0 };
export const radians = (deg: number) => deg * Math.PI / 180;
export const compass = (p: Point3, north: number): Point3 => {
  const a = radians(north), c = Math.cos(a), s = Math.sin(a);
  return [p[0] * c + p[1] * s, -p[0] * s + p[1] * c, p[2]];
};
export const bounds = (points: Point3[]): [Point3, Point3] => {
  const lo: Point3 = [Infinity, Infinity, Infinity], hi: Point3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (const k of [0, 1, 2] as const) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  return [lo, hi];
};
export function unmet(m: Measured, b: Brief): string[] {
  const faults: string[] = [];
  if (b.area_m2 && (m.usable_m2 < b.area_m2 * 0.995 || m.usable_m2 > b.area_m2 * 1.05)) faults.push('area_m2');
  if (planError(b, m) > 0.002) faults.push(b.plan_m ? 'plan_m' : 'diameter_m');
  if (!(m.usable_m2 > 0)) faults.push('headroom_m');
  if (b.height_max_m && m.height_m > b.height_max_m + 0.005) faults.push('height_max_m');
  if (m.lowest_m < -0.005 || m.site_overrun_m > 0.005) faults.push('site');
  if (b.axis && m.axis !== b.axis) faults.push('axis');
  for (const o of b.openings ?? []) if (!m.openings.find(x => x.id === o.id)?.pass) faults.push(`openings[${o.id}]`);
  for (const [word, verdict] of Object.entries(m.form)) if (verdict === false) faults.push(`form[${word}]`);
  return faults;
}
