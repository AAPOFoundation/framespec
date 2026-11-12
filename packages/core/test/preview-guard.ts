import type { DesignDoc, Panel, Member, Point3 } from '../src/model.ts';
import { NOTICE } from '../src/model.ts';

/** Export/render stress fixture, not a scored building: 50,000 complete 5x5 forming grids and
 * 20,000 semicircular members at distinct positions. Exercises more vertices than flat sheets.
 */
export function guardDoc(): DesignDoc {
  const panels: Panel[] = Array.from({ length: 50_000 }, (_, i) => {
    const x = i % 250, y = Math.floor(i / 250);
    const grid: Point3[][] = Array.from({ length: 5 }, (_, a) => Array.from({ length: 5 }, (_, b) =>
      [x + a / 4, y + b / 4, 0.2 * Math.sin((x + a / 4) / 8) * Math.cos((y + b / 4) / 8)]));
    return { id: `P${i + 1}`, type: 'T1', kind: 'double', grid, uv: [0, 0, 1, 1],
      developed: { width_m: 0.99, length_m: 0.99 }, area_m2: 1 };
  });
  const members: Member[] = Array.from({ length: 20_000 }, (_, i) => {
    const x = i % 200, y = Math.floor(i / 200);
    return { id: `M${i + 1}`, shape: 'arc', role: 'rib', section: 'SHS100x100x5.0',
      start: [x, y, 0], mid: [x + 0.5, y, 0.5], end: [x + 1, y, 0], radius_m: 0.5, length_m: Math.PI / 2, mass_kg: 10 };
  });
  return { framespec: 1, id: 'guard-50000-panels-20000-members', profile: 'robotic-forming',
    units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, region: 'AU',
    surface: { kind: 'extrude', length_m: 200, profile: { start: [0, 0], segments: [{ to: [250, 0] }] } },
    frame: { rules: { rib_spacing_m: 1 }, members, supports: [] },
    panels: { sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01, items: panels }, connections: [],
    loads: { preliminary: true, roof_live_kpa: 0.25, cladding_dead_kpa: 0.1 }, notice: NOTICE };
}
