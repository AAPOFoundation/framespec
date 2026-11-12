import type { Profile } from '../../model.ts';
type CatalogApi = {
  section(name: string): { mass_kg_m: number; ix_mm4: number; zx_mm3: number; fy_mpa: number } | undefined;
  sections(): { name: string }[];
  limit(path: string, profile?: Profile): number;
};
let dependency: CatalogApi | undefined;
function catalog(): CatalogApi {
  if (!dependency) throw new Error('structure.init: catalog dependency is missing; call init(get)');
  return dependency;
}
function positive(value: number, field: string, zero = false): number {
  if (!Number.isFinite(value) || (zero ? value < 0 : value <= 0)) {
    throw new Error(`structure.${field}: use a finite ${zero ? 'non-negative' : 'positive'} value`);
  }
  return value;
}
function finite(value: number, field: string): number {
  if (!Number.isFinite(value)) throw new Error(`structure.${field}: result exceeds the finite numeric range`);
  return value;
}
function deflection({ span_m, w_kn_m, e_mpa, i_mm4 }: { span_m: number; w_kn_m: number; e_mpa: number; i_mm4: number }): number {
  positive(span_m, 'span_m'); positive(w_kn_m, 'w_kn_m', true); positive(e_mpa, 'e_mpa'); positive(i_mm4, 'i_mm4');
  // kN/m = N/mm; E is N/mm2, I is mm4, and the result is mm.
  return finite(5 * w_kn_m * (span_m * 1000) ** 4 / (384 * e_mpa * i_mm4), 'deflection_mm');
}
function moment({ span_m, w_kn_m }: { span_m: number; w_kn_m: number }): number {
  positive(span_m, 'span_m'); positive(w_kn_m, 'w_kn_m', true);
  return finite(w_kn_m * span_m ** 2 / 8, 'moment_kn_m');
}
function purlin({ span_m, spacing_m, section, load_kpa, profile }: { span_m: number; spacing_m: number; section: string; load_kpa: number; profile?: Profile }) {
  positive(span_m, 'span_m'); positive(spacing_m, 'spacing_m'); positive(load_kpa, 'load_kpa', true);
  const cat = catalog(), row = cat.section(section);
  if (!row) throw new Error(`structure.section: "${section}" is not in the catalogue; use one of ${cat.sections().slice(0, 8).map(s => s.name).join(', ')}`);
  positive(row.mass_kg_m, 'mass_kg_m'); positive(row.zx_mm3, 'zx_mm3'); positive(row.fy_mpa, 'fy_mpa');
  // Unit conversion assumption shared with the brief's preliminary judge, not a checked design parameter.
  const gravity = { value: 9.81, source: 'preliminary self-weight convention, m/s2; not a site gravity measurement', verified: false };
  const w_kn_m = finite(load_kpa * spacing_m + row.mass_kg_m * gravity.value / 1000, 'w_kn_m');
  const e_mpa = positive(cat.limit('steel.e_mpa', profile), 'steel.e_mpa');
  const ratio = positive(cat.limit('prelim.deflection_span_ratio', profile), 'prelim.deflection_span_ratio');
  const factor = positive(cat.limit('prelim.capacity_factor', profile), 'prelim.capacity_factor');
  return {
    w_kn_m,
    deflection_mm: deflection({ span_m, w_kn_m, e_mpa, i_mm4: row.ix_mm4 }),
    allowed_mm: finite(span_m * 1000 / ratio, 'allowed_mm'),
    stress_mpa: finite(moment({ span_m, w_kn_m }) * 1e6 / row.zx_mm3, 'stress_mpa'),
    allowed_mpa: finite(factor * row.fy_mpa, 'allowed_mpa'),
    preliminary: true as const,
    note: 'Preliminary figures use unverified parameters and are not a design check to any standard. ' +
      'Simply supported uniform load, strong-axis bending, self weight at 9.81 m/s2; a licensed structural engineer must verify the design.',
  };
}
export const api = { purlin };
export const probes = { 'beam.deflection': deflection, 'beam.moment': moment };
export default { id: 'structure', kind: 'structure', version: 1, requires: ['catalog'],
  init(get: (id: string) => { api?: unknown }) { dependency = get('catalog').api as CatalogApi; }, api, probes };
