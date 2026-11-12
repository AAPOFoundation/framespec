import { loadModules } from './registry.ts';
import type { Registry } from './registry.ts';
import { canonical, NOTICE, specHash } from './model.ts';
import type { DesignDoc, Spec } from './model.ts';

let loaded: Promise<Registry> | undefined;
export async function registry(): Promise<Registry> {
  return loaded ??= loadModules();
}

/** Normalised JSON is the persistent identity; no derived geometry is stored in the spec. */
export function buildDoc(spec: Spec, reg: Registry): DesignDoc {
  const surface = reg.get('surface').api!.normalise(spec.surface);
  const profile = reg.get('profiles').api!.get(spec.profile ?? 'conventional-2026');
  const catalog = reg.get('catalog').api!;
  const normalised: Spec = JSON.parse(canonical({ ...spec, profile: profile.id, surface }));
  const frame = spec.frame ? reg.get('framing').api!.frame(surface, spec.frame)
    : { rules: { rib_spacing_m: 0 }, members: [], supports: [], connections: [] };
  const panels = spec.panels ? reg.get('panels').api!.panelise(surface, spec.panels, spec.frame ? frame.rules : null, profile)
    : { sheet: '', joint_m: 0.01, items: [] };
  const thickness_mm = spec.panels ? catalog.sheet(spec.panels.sheet).thickness_mm : 0;
  const doc = {
    framespec: 1 as const, id: spec.id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' } as const,
    region: 'AU', spec: normalised, spec_hash: specHash(normalised), profile: profile.id, surface,
    frame: { rules: frame.rules, members: frame.members, supports: frame.supports }, panels, connections: frame.connections,
    loads: { preliminary: true as const, roof_live_kpa: catalog.limit('prelim.roof_live_kpa', profile),
      cladding_dead_kpa: Number((catalog.limit('cladding.density_kg_m3', profile) * 9.81 * thickness_mm / 1e6).toFixed(6)) },
    notice: NOTICE,
  };
  return doc;
}
