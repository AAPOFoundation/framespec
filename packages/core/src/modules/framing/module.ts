import type { CatalogApi, CurveApi, Dependencies, Frame, Rules, Surface, SurfaceApi } from './types.ts';
import { swept } from './swept.ts';
import { patch } from './patch.ts';
export type { Frame, Rules, Surface } from './types.ts';

let dependency: Dependencies | undefined;
function dependencies(): Dependencies {
  if (!dependency) throw new Error('framing.init: dependencies are missing; call init(get)');
  return dependency;
}
function spacing(value_m: number, name: string, maximum_m: number): void {
  if (!Number.isFinite(value_m) || value_m < 0.3 || value_m > maximum_m) {
    throw new Error(`framing.${name}: use a finite spacing in the range 0.3 to ${maximum_m} m`);
  }
}
function frame(input: Surface, rules: Rules): Frame {
  const deps = dependencies();
  spacing(rules?.rib_spacing_m, 'rib_spacing_m', 12);
  spacing(rules?.purlin_spacing_m, 'purlin_spacing_m', 6);
  const sections = deps.catalog.sections();
  const section = (name: string, field: string) => {
    const row = sections.find(row => row.name === name);
    if (!row) throw new Error(`framing.${field}: "${name}" is not in the catalogue; use one of ${sections.slice(0, 8).map(s => s.name).join(', ')}`);
    return row;
  };
  const mass = { rib_kg_m: section(rules.rib_section, 'rib_section').mass_kg_m,
    purlin_kg_m: section(rules.purlin_section, 'purlin_section').mass_kg_m };
  const surface = deps.surface.normalise(input);
  const result: Frame = { rules: { rib_spacing_m: 0, purlin_spacing_m: 0 }, members: [], supports: [], connections: [],
    counts: { ribs: 0, rafters: 0, purlin_lines: 0 }, notes: [] };
  if (surface.kind === 'patch') patch(surface, rules, deps, mass, result);
  else swept(surface, rules, deps, mass, result);
  return result;
}
export const api = { frame };
export const probes = {
  'frame.vault_counts': (input: { span_m: number; rise_m: number; length_m: number; rib_spacing_m: number; purlin_spacing_m: number }) => {
    const deps = dependencies(), section = deps.catalog.sections()[0];
    if (!section) throw new Error('framing: the catalogue has no sections');
    const surface = deps.surface.normalise({ kind: 'extrude', arch: { span_m: input.span_m, rise_m: input.rise_m }, length_m: input.length_m });
    const result = frame(surface, { rib_section: section.name, purlin_section: section.name,
      rib_spacing_m: input.rib_spacing_m, purlin_spacing_m: input.purlin_spacing_m });
    const rib_length_m = result.members.filter(m => m.role === 'rib').reduce((sum_m, m) => sum_m + m.length_m, 0) / result.counts.ribs;
    return { ribs: result.counts.ribs, purlin_lines: result.counts.purlin_lines, rib_length_m };
  },
};
export default { id: 'framing', kind: 'framing', version: 1, requires: ['catalog', 'curve', 'surface'],
  init(get: (id: string) => { api?: unknown }) {
    dependency = { catalog: get('catalog').api as CatalogApi, curve: get('curve').api as CurveApi, surface: get('surface').api as SurfaceApi };
  }, api, probes };
