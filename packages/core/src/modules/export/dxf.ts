import type { DesignDoc, Panel, Point2 } from '../../model.ts';
import { csv, fixed } from './format.ts';
import type { Cell, File } from './format.ts';
import { gridRadius } from './geometry.ts';
import { panelTypes } from './schedule.ts';

function pattern(panel: Exclude<Panel, { kind: 'double' }>): Point2[] {
  if (panel.kind !== 'cone') {
    const width_mm = panel.developed.width_m * 1000, length_mm = panel.developed.length_m * 1000;
    return [[0, 0], [width_mm, 0], [width_mm, length_mm], [0, length_mm]];
  }
  const { inner_radius_m, outer_radius_m, angle_deg } = panel.sector;
  const angle_rad = angle_deg * Math.PI / 180;
  const arc = (radius_m: number, reverse: boolean): Point2[] => Array.from({ length: 17 }, (_, i) => {
    const theta_rad = angle_rad * (reverse ? 16 - i : i) / 16;
    return [radius_m * 1000 * Math.cos(theta_rad), radius_m * 1000 * Math.sin(theta_rad)];
  });
  return [...arc(outer_radius_m, false), ...(inner_radius_m === 0 ? [[0, 0] as Point2] : arc(inner_radius_m, true))];
}

export function dxf(doc: DesignDoc): File[] {
  const types = panelTypes(doc), flat = [...types].filter(([, panels]) => panels[0]!.kind !== 'double');
  const forming = [...types].filter(([, panels]) => panels[0]!.kind === 'double');
  const lines: string[] = [], pair = (code: number, value: Cell) => { lines.push(String(code), String(value)); };
  const comment = (text: string) => {
    for (const line of text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n')) pair(999, line);
  };
  comment(doc.notice);
  pair(0, 'SECTION'); pair(2, 'HEADER'); pair(9, '$ACADVER'); pair(1, 'AC1015');
  pair(9, '$INSUNITS'); pair(70, 4); pair(9, '$MEASUREMENT'); pair(70, 1); pair(0, 'ENDSEC');
  pair(0, 'SECTION'); pair(2, 'TABLES'); pair(0, 'TABLE'); pair(2, 'LAYER'); pair(70, flat.length);
  for (const [type] of flat) {
    if (/[<>/\\":;?*|=\u0000-\u001f]/.test(type)) throw new Error('export: panel type is not a valid DXF layer name');
    pair(0, 'LAYER'); pair(2, type); pair(70, 0); pair(62, 7); pair(6, 'CONTINUOUS');
  }
  pair(0, 'ENDTAB'); pair(0, 'ENDSEC'); pair(0, 'SECTION'); pair(2, 'ENTITIES');
  let cursor_mm = 0;
  for (const [type, panels] of flat) {
    const points = pattern(panels[0] as Exclude<Panel, { kind: 'double' }>);
    const min_x_mm = Math.min(...points.map(p => p[0])), min_y_mm = Math.min(...points.map(p => p[1]));
    const max_x_mm = Math.max(...points.map(p => p[0]));
    pair(0, 'POLYLINE'); pair(8, type); pair(66, 1); pair(70, 1);
    pair(10, '0.0'); pair(20, '0.0'); pair(30, '0.0');
    for (const [x_mm, y_mm] of points) {
      pair(0, 'VERTEX'); pair(8, type); pair(10, fixed(x_mm - min_x_mm + cursor_mm, 1));
      pair(20, fixed(y_mm - min_y_mm, 1)); pair(30, '0.0');
    }
    pair(0, 'SEQEND'); pair(8, type);
    // Round the occupied edge first, retaining an exact 50.0 mm gap after serialization.
    cursor_mm = Number(fixed(cursor_mm + max_x_mm - min_x_mm, 1)) + 50;
  }
  if (forming.length) comment('no flat pattern: ' + forming.map(([type]) => type).join(', '));
  pair(0, 'ENDSEC'); pair(0, 'EOF');
  const files: File[] = [{ name: 'patterns.dxf', text: lines.join('\n') + '\n' }];
  if (forming.length) {
    const rows: Cell[][] = forming.map(([type, panels]) => {
      const panel = panels[0] as Extract<Panel, { kind: 'double' }>;
      const radii = panels.map(p => gridRadius(p as Extract<Panel, { kind: 'double' }>)).filter(r => r !== null);
      return [type, panels.length, panel.grid.length, panel.grid[0]?.length ?? 0,
        radii.length ? fixed(Math.min(...radii)) : '', panel.developed.width_m, panel.developed.length_m];
    });
    files.push({ name: 'forming.csv', text: csv('type,count,grid_rows,grid_cols,min_radius_m,width_m,length_m', rows, doc.notice,
      ['preliminary: true', 'min_radius_m: sampled circumradius over grid rows, columns and diagonals; blank if no curved triple']) });
  }
  return files;
}
