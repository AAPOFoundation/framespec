import type { Bays, CatalogApi, CurveApi, Dependencies, Profile, Rules, Sag, Schedule, Surface, SurfaceApi } from './types.ts';
import { coneDevelopment, cylinderGrid, nonnegative, positive } from './geometry.ts';
import { ruledPanels } from './ruled.ts';
import { patchPanels } from './patch.ts';
export type { Bays, Panel, Profile, Rules, Schedule, Surface } from './types.ts';

let dependency: Dependencies | undefined;
function panelise(surface: Surface, rules: Rules, bays: Bays, profile: Profile): Schedule {
  if (!dependency) throw new Error('panels.init: dependencies are missing; call init(get) first');
  const deps = dependency, sheet = deps.catalog.sheet(rules.sheet);
  if (!sheet) throw new Error(`panels.sheet: "${rules.sheet}" is not in the cladding data; use one of ${deps.catalog.sheets().map(s => s.name).join(', ')}`);
  const joint_m = nonnegative(rules.joint_m ?? 0.01, 'joint_m');
  const edge_m = nonnegative(deps.catalog.limit('cladding.edge_allowance_m', profile), 'edge_allowance_m');
  const usable_width_m = positive(sheet.width_m - 2 * edge_m, 'usable_width_m');
  const usable_length_m = positive(sheet.length_m - 2 * edge_m, 'usable_length_m');
  const fit = { joint_m, width_m: Math.min(usable_width_m, positive(rules.max_width_m ?? usable_width_m, 'max_width_m')),
    length_m: Math.min(usable_length_m, positive(rules.max_length_m ?? usable_length_m, 'max_length_m')) };
  if (bays) {
    positive(bays.rib_spacing_m, 'rib_spacing_m');
    positive(bays.purlin_spacing_m, 'purlin_spacing_m');
  }
  const s = deps.surface.normalise(surface);
  const pieces = s.kind === 'patch' ? patchPanels(s, bays, fit, deps)
    : ruledPanels(s, bays, fit, positive(deps.catalog.limit('cladding.surface_tolerance_m', profile), 'surface_tolerance_m'), deps);
  const types = new Map<string, string>();
  const items = pieces.map((p, i) => {
    const sizes_mm = [p.developed.width_m, p.developed.length_m].map(n => Math.round(n * 1000)).sort((a, b) => a - b);
    const key = `${p.kind}:${sizes_mm.join('x')}`;
    if (!types.has(key)) types.set(key, `T${types.size + 1}`);
    return { id: `P${i + 1}`, type: types.get(key)!, ...p };
  });
  return { sheet: rules.sheet, joint_m, items };
}
export const api = { panelise };
export const probes = { 'panel.cylinder_grid': cylinderGrid, 'panel.cone_development': coneDevelopment };
export default { id: 'panels', kind: 'panels', version: 1, requires: ['catalog', 'curve', 'surface'],
  init(get: (id: string) => { api?: unknown; probes?: unknown }) {
    const catalog = get('catalog').api as CatalogApi, curve = get('curve'), surface = get('surface').api as SurfaceApi;
    const sag = (curve.probes as Record<string, Sag> | undefined)?.['strip.sag'];
    if (!catalog?.sheet || !curve.api || !surface?.point || !sag) throw new Error('panels.init: catalog, curve, surface and strip.sag are required');
    dependency = { catalog, curve: curve.api as CurveApi, surface, sag };
  }, api, probes };
