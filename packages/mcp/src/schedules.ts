import type { DesignDoc } from '../../core/src/model.ts';
import { round } from './common.ts';

// Compact schedule rows retain fabrication dimensions without repeating paths or control grids.
export function memberRows(doc: DesignDoc) {
  return doc.frame.members.map(m => ({ id: m.id, role: m.role, section: m.section, shape: m.shape,
    length_m: round(m.length_m), mass_kg: round(m.mass_kg),
    ...(m.shape === 'arc' ? { radius_m: round(m.radius_m) } : {}), ...(m.approval ? { approval: m.approval } : {}) }));
}
export function panelRows(doc: DesignDoc) {
  return doc.panels.items.map(p => ({ id: p.id, type: p.type, kind: p.kind,
    width_m: round(p.developed.width_m), length_m: round(p.developed.length_m), area_m2: round(p.area_m2),
    ...(p.kind === 'cylinder' ? { radius_m: round(p.radius_m) } : {}) }));
}
export function typeRows(doc: DesignDoc) {
  const types = new Map<string, any>();
  for (const m of memberRows(doc)) {
    const key = [m.section, m.shape, Math.round(m.length_m * 1000), Math.round((m.radius_m ?? 0) * 1000)].join(':');
    if (!types.has(key)) {
      const { id, role, ...dimensions } = m;
      types.set(key, { kind: 'member', type: `M${types.size + 1}`, ...dimensions, count: 0 });
    }
    types.get(key).count++;
  }
  for (const p of panelRows(doc)) {
    const key = 'panel:' + p.type;
    if (!types.has(key)) {
      const { id, kind, ...dimensions } = p;
      types.set(key, { kind: 'panel', shape: kind, ...dimensions, count: 0 });
    }
    types.get(key).count++;
  }
  return [...types.values()];
}
