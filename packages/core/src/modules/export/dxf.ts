import type { DesignDoc, Panel, Point2 } from '../../model.ts';
import { JOINT_STIFFNESS_REQUIREMENT } from '../../model.ts';
import { DEFLECTION_MARGIN } from '../../deflection-margin.ts';
import { csv, fixed } from './format.ts';
import type { Cell, File } from './format.ts';
import { gridRadius } from './geometry.ts';
import { identity, panelTypes } from './schedule.ts';

export function pattern(panel: Exclude<Panel, { kind: 'double' }>, joint_m: number): Point2[] {
  const disc = (panel as Panel & { disc?: { radius_m: number; sweep_deg: number } }).disc;
  if (disc) {
    const points: Point2[] = Array.from({ length: 65 }, (_, i) => {
      const angle = disc.sweep_deg * Math.PI / 180 * i / 64;
      return [disc.radius_m * 1000 * Math.cos(angle), disc.radius_m * 1000 * Math.sin(angle)];
    });
    return disc.sweep_deg === 360 ? points.slice(0, -1) : [[0, 0], ...points];
  }
  if (panel.kind !== 'cone' || !panel.sector) {
    const width_mm = panel.developed.width_m * 1000, length_mm = panel.developed.length_m * 1000;
    return [[0, 0], [width_mm, 0], [width_mm, length_mm], [0, length_mm]];
  }
  const half = panel.sector.angle_deg * Math.PI / 360, inset = joint_m / 2;
  const inner_radius_m = Math.max(panel.sector.inner_radius_m + inset, inset / Math.sin(half));
  const outer_radius_m = panel.sector.outer_radius_m - joint_m / 2;
  // Offset radial line: r*sin(theta-half)=-joint/2, so each ring has its own endpoint angle.
  const angle = (radius_m: number) => inset === 0 ? half : half - Math.asin(Math.min(1, inset / radius_m));
  if (inner_radius_m >= outer_radius_m || !(angle(outer_radius_m) > 0)) throw new Error('export.format: joint consumes the cone pattern; reduce joint_m with panels_set');
  const arc = (radius_m: number, reverse: boolean): Point2[] => Array.from({ length: 17 }, (_, i) => {
    const theta_rad = 2 * angle(radius_m) * ((reverse ? 16 - i : i) / 16 - 0.5);
    return [radius_m * 1000 * Math.sin(theta_rad), radius_m * 1000 * Math.cos(theta_rad)];
  });
  return [...arc(outer_radius_m, false), ...(inner_radius_m === 0 || Math.abs(angle(inner_radius_m)) < 1e-12 ?
    [[0, inner_radius_m * 1000] as Point2] : arc(inner_radius_m, true))];
}

/** Type-local blanks share the manifest's cut polygon; only INSERT placement lays them out. */
function blanks(doc: DesignDoc): File {
  const lines: string[] = [], pair = (code: number, value: Cell) => { lines.push(String(code), String(value)); };
  const point = (x_mm: number, y_mm: number) => { pair(10, fixed(x_mm, 3)); pair(20, fixed(y_mm, 3)); pair(30, 0); };
  const entity = (kind: string) => { pair(0, kind); pair(100, 'AcDbEntity'); pair(8, '0'); };
  const text = (value: string, x_mm: number, y_mm: number) => {
    entity('TEXT'); pair(100, 'AcDbText'); point(x_mm, y_mm); pair(40, 10); pair(1, value.replace(/[\r\n]/g, ' '));
    pair(100, 'AcDbText');
  };
  for (const note of [doc.notice, JOINT_STIFFNESS_REQUIREMENT, ...identity(doc)]) pair(999, note.replace(/[\r\n]/g, ' '));
  pair(0, 'SECTION'); pair(2, 'HEADER'); pair(9, '$ACADVER'); pair(1, 'AC1015');
  pair(9, '$INSUNITS'); pair(70, 4); pair(9, '$MEASUREMENT'); pair(70, 1); pair(0, 'ENDSEC');
  const types = [...panelTypes(doc)].filter(([, ps]) => ps[0]!.kind !== 'double').map(([type, panels]) => {
    // Match parts.json's millimetre precision before measuring area or occupied extents.
    const points = pattern(panels[0] as Exclude<Panel, { kind: 'double' }>, doc.panels.joint_m)
      .map(p => p.map(v => Number(fixed(v, 3))) as Point2);
    const min_x_mm = Math.min(...points.map(p => p[0])), min_y_mm = Math.min(...points.map(p => p[1]));
    const max_x_mm = Math.max(...points.map(p => p[0]));
    const area_mm2 = Math.abs(points.reduce((sum, p, i) => {
      const q = points[(i + 1) % points.length]!;
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0)) / 2;
    return { type, panels, points, min_x_mm, min_y_mm, max_x_mm, area_mm2 };
  });
  pair(0, 'SECTION'); pair(2, 'BLOCKS');
  for (const { type, points, min_x_mm, min_y_mm, area_mm2 } of types) {
    entity('BLOCK'); pair(100, 'AcDbBlockBegin'); pair(2, type); pair(70, 2); point(0, 0); pair(3, type); pair(1, '');
    entity('LWPOLYLINE'); pair(100, 'AcDbPolyline'); pair(90, points.length); pair(70, 1);
    for (const [x_mm, y_mm] of points) { pair(10, fixed(x_mm, 3)); pair(20, fixed(y_mm, 3)); }
    text(type, min_x_mm, min_y_mm + 20);
    text(`area_mm2: ${fixed(area_mm2, 3)}`, min_x_mm, min_y_mm + 40);
    entity('ATTDEF'); pair(100, 'AcDbText'); point(min_x_mm, min_y_mm - 20); pair(40, 10); pair(1, '');
    pair(100, 'AcDbAttributeDefinition'); pair(3, 'Panel mark'); pair(2, 'MARK'); pair(70, 0);
    entity('ENDBLK'); pair(100, 'AcDbBlockEnd');
  }
  pair(0, 'ENDSEC'); pair(0, 'SECTION'); pair(2, 'ENTITIES');
  [doc.notice, JOINT_STIFFNESS_REQUIREMENT, DEFLECTION_MARGIN, ...identity(doc)].forEach((note, i) => text(note, 0, -60 - i * 20));
  let cursor_mm = 0;
  for (const { type, panels, min_x_mm, min_y_mm, max_x_mm } of types) for (const panel of panels) {
    entity('INSERT'); pair(100, 'AcDbBlockReference'); pair(66, 1); pair(2, type); point(cursor_mm - min_x_mm, -min_y_mm);
    entity('ATTRIB'); pair(100, 'AcDbText'); point(cursor_mm, -20); pair(40, 10); pair(1, panel.id);
    pair(100, 'AcDbAttribute'); pair(2, 'MARK'); pair(70, 0);
    entity('SEQEND');
    cursor_mm = Number(fixed(cursor_mm + max_x_mm - min_x_mm, 3)) + 50;
  }
  const unresolved = doc.panels.items.filter(p => p.kind === 'double');
  // One short TEXT per mark stays readable in generic readers without a long-string limit.
  unresolved.forEach((panel, i) => text(`Unresolved flat blank: ${panel.id}`, 0, -140 - i * 20));
  pair(0, 'ENDSEC'); pair(0, 'EOF');
  return { name: 'blanks.dxf', text: lines.join('\n') + '\n' };
}

export function dxf(doc: DesignDoc): File[] {
  const types = panelTypes(doc), flat = [...types].filter(([, panels]) => panels[0]!.kind !== 'double'), cage = doc.surface.kind === 'cage';   // a cage panel's mark and face go beside its type
  const forming = [...types].filter(([, panels]) => panels[0]!.kind === 'double');
  const lines: string[] = [], pair = (code: number, value: Cell) => { lines.push(String(code), String(value)); };
  const comment = (text: string) => {
    for (const line of text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n')) pair(999, line);
  };
  comment(doc.notice); comment(JOINT_STIFFNESS_REQUIREMENT); identity(doc).forEach(comment);
  pair(0, 'SECTION'); pair(2, 'HEADER'); pair(9, '$ACADVER'); pair(1, 'AC1015');
  pair(9, '$INSUNITS'); pair(70, 4); pair(9, '$MEASUREMENT'); pair(70, 1); pair(0, 'ENDSEC');
  pair(0, 'SECTION'); pair(2, 'TABLES'); pair(0, 'TABLE'); pair(2, 'LAYER'); pair(70, flat.length + 1);
  pair(0, 'LAYER'); pair(2, 'NOTICE'); pair(70, 0); pair(62, 7); pair(6, 'CONTINUOUS');
  for (const [type] of flat) {
    if (/[<>/\\":;?*|=\u0000-\u001f]/.test(type)) throw new Error('export: panel type is not a valid DXF layer name');
    pair(0, 'LAYER'); pair(2, type); pair(70, 0); pair(62, 7); pair(6, 'CONTINUOUS');
  }
  pair(0, 'ENDTAB'); pair(0, 'ENDSEC'); pair(0, 'SECTION'); pair(2, 'ENTITIES');
  [doc.notice, JOINT_STIFFNESS_REQUIREMENT, DEFLECTION_MARGIN, ...identity(doc)].forEach((text, i) => {
    pair(0, 'TEXT'); pair(8, 'NOTICE'); pair(10, 0); pair(20, -40 - 20 * i); pair(30, 0);
    pair(40, 10); pair(1, text.replace(/[\r\n]/g, ' '));
  });
  let cursor_mm = 0;
  for (const [type, panels] of flat) {
    const points = pattern(panels[0] as Exclude<Panel, { kind: 'double' }>, doc.panels.joint_m);
    const min_x_mm = Math.min(...points.map(p => p[0])), min_y_mm = Math.min(...points.map(p => p[1]));
    const max_x_mm = Math.max(...points.map(p => p[0]));
    pair(0, 'POLYLINE'); pair(8, type); pair(66, 1); pair(70, 1);
    pair(10, '0.0'); pair(20, '0.0'); pair(30, '0.0');
    for (const [x_mm, y_mm] of points) {
      pair(0, 'VERTEX'); pair(8, type); pair(10, fixed(x_mm - min_x_mm + cursor_mm, 3));
      pair(20, fixed(y_mm - min_y_mm, 3)); pair(30, '0.0');
    }
    pair(0, 'SEQEND'); pair(8, type);
    // Round the occupied edge first, retaining an exact 50.000 mm gap after serialization.
    cursor_mm = Number(fixed(cursor_mm + max_x_mm - min_x_mm, 3)) + 50;
  }
  if (forming.length) comment('no flat pattern: ' + forming.map(([type]) => type).join(', '));
  pair(0, 'ENDSEC'); pair(0, 'EOF');
  const files: File[] = [{ name: 'patterns.dxf', text: lines.join('\n') + '\n' }];
  if (forming.length) {
    const rows: Cell[][] = forming.map(([type, panels]) => {
      const panel = panels[0] as Extract<Panel, { kind: 'double' }>;
      const radii = panels.map(p => gridRadius(p as Extract<Panel, { kind: 'double' }>)).filter(r => r !== null);
      return [type, panels.length, panel.grid.length, panel.grid[0]?.length ?? 0,
        radii.length ? fixed(Math.min(...radii)) : '', panel.developed.width_m, panel.developed.length_m, ...(cage ? [panels.map(p => `${p.id}@${p.face ?? ''}`).join(' ')] : [])];
    });
    files.push({ name: 'forming.csv', text: csv('type,count,grid_rows,grid_cols,min_radius_m,width_m,length_m' + (cage ? ',panels' : ''), rows, doc.notice,
      [JOINT_STIFFNESS_REQUIREMENT, DEFLECTION_MARGIN, ...identity(doc), 'preliminary: true', 'min_radius_m: sampled circumradius over grid rows, columns and diagonals; blank if no curved triple']) });
  }
  return [...files, blanks(doc)];
}
