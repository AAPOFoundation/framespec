import type { DesignDoc } from '../../core/src/model.ts';
import { round } from './common.ts';

// Compact schedule rows retain fabrication dimensions without repeating paths or control grids.
export function memberRows(doc: DesignDoc) {
  return doc.frame.members.map(m => ({ id: m.id, role: m.role, section: m.section, shape: m.shape,
    length_m: round(m.length_m), mass_kg: round(m.mass_kg),
    ...(m.shape === 'arc' ? { radius_m: round(m.radius_m) } : {}), ...(m.approval ? { approval: m.approval } : {}) }));
}
export function panelRows(doc: DesignDoc) {
  return doc.panels.items.map(p => ({ id: p.id, ...(p.face ? { face: p.face } : {}), type: p.type, kind: p.kind,
    width_m: round(p.developed.width_m), length_m: round(p.developed.length_m), area_m2: round(p.area_m2),
    ...(p.kind === 'cylinder' ? { radius_m: round(p.radius_m) } : {}),
    ...(p.kind === 'cone' && p.sector ? { sector: p.sector } : {}),
    ...('disc' in p ? { disc: p.disc } : {}), ...('process' in p ? { process: p.process, mould: p.mould } : {}) }));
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
  for (const [i, p] of panelRows(doc).entries()) {
    const raw = doc.panels.items[i]!;
    const disc = (raw as typeof raw & { disc?: { radius_m: number; sweep_deg: number } }).disc;
    const sizes = [raw.developed.width_m, raw.developed.length_m].map(n => Math.round(n * 1000)).sort((a, b) => a - b);
    const key = ['panel', p.type, p.kind, ...sizes, raw.kind === 'cylinder' ? Math.round(raw.radius_m * 1000) : '',
      ...(p.sector ? [p.sector.inner_radius_m, p.sector.outer_radius_m, p.sector.angle_deg].map(n => Math.round(n * 1000)) : []),
      ...(disc ? ['disc', Math.round(disc.radius_m * 1000), Math.round(disc.sweep_deg * 1000)] : [])].join(':');
    if (!types.has(key)) {
      const { id, kind, process, mould, face, ...dimensions } = p as typeof p & { process?: string; mould?: string | null; face?: string };
      let label = p.type, index = 2;
      while ([...types.values()].some(t => t.kind === 'panel' && t.type === label)) label = `${p.type}-${index++}`;
      types.set(key, { kind: 'panel', shape: kind, ...dimensions, type: label, count: 0 });
    }
    types.get(key).count++;
  }
  return [...types.values()];
}
