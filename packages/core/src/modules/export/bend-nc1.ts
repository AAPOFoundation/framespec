import { NOTICE } from '../../model.ts';
import type { Point3 } from '../../model.ts';
import { csv, fixed } from './format.ts';
import type { Cell, File } from './format.ts';
import { cross, dot, sub } from './parts-geometry.ts';

type Operation = { operation: string; length_mm?: number; end_angles_deg?: [number, number]; plane?: { normal: Point3 } };
type MemberPart = {
  id: string; kind: string; type_mark: string; type_quantity: number; mass_kg: number;
  material: { section: string; grade?: string };
  geometry: { shape: string; centreline_mm: Point3[]; section: {
    family?: string; d_mm?: number; b_mm?: number; od_mm?: number; t_mm?: number;
    bf_mm?: number; tf_mm?: number; tw_mm?: number; r_out_mm?: number;
  } };
  operations: Operation[];
};
type Manifest = { design_id: string; spec_hash: string | null; parts: MemberPart[] };
const unit = (v: Point3): Point3 => v.map(x => x / Math.hypot(...v)) as Point3;
const mm = (value: number): string => fixed(value, 3);

/** DSTV M is rectangular hollow section; RO is circular tube (RU is solid round bar). */
function profile(part: MemberPart) {
  const s = part.geometry.section;
  if (s.family === 'CHS') return { code: 'RO', dims: [s.od_mm!, s.od_mm!, s.t_mm!, s.t_mm!, 0] };
  if (s.family === 'SHS' || s.family === 'RHS') return { code: 'M', dims: [s.d_mm!, s.b_mm!, s.t_mm!, s.t_mm!, s.r_out_mm ?? 0] };
  if (s.family === 'I') return { code: 'I', dims: [s.d_mm!, s.bf_mm!, s.tf_mm!, s.tw_mm!, 0] };
  return null;
}

function blank(manifest: Manifest, part: MemberPart, section: NonNullable<ReturnType<typeof profile>>): File {
  const cut = part.operations.find(op => op.operation === 'cut')!;
  const comment = (text: string) => text.split(/\r\n|\r|\n/).map(line => '** ' + line);
  // ST order, drawing, phase, piece, grade, count, profile, code; then length,
  // section dimensions, mass/metre, paint area/metre, and four saw deviations.
  // parts.json angles are measured from the tangent: 90 degrees is a square cut,
  // represented by zero deviation in DSTV. The other saw plane remains square.
  const fields: Cell[] = [manifest.design_id, manifest.design_id, '', part.type_mark, part.material.grade!, part.type_quantity,
    part.material.section, section.code, mm(cut.length_mm!), ...section.dims.map(mm),
    mm(part.mass_kg / (cut.length_mm! / 1000)), '0.000',
    ...cut.end_angles_deg!.map(angle_deg => mm(90 - angle_deg)), '0.000', '0.000'];
  const mark = part.type_mark.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^[^a-zA-Z0-9]+/, 'M');
  return { name: `${mark}.nc1`, text: ['ST', ...comment(NOTICE),
    ...comment(`design_id: ${manifest.design_id}; spec_hash: ${manifest.spec_hash ?? 'unavailable'}; preliminary: true`),
    ...comment('Blanks and end cuts only; connections unresolved; no holes. Curvature is in bending.csv and parts.json.'),
    ...comment('Order and drawing use design id; phase unspecified; paint area unspecified (0). Saw angles are deviations from square.'),
    ...fields.map(value => '  ' + value), 'EN', ''].join('\n') };
}

function stations(part: MemberPart): { plane: number; rows: string[][] } | null {
  if (part.geometry.shape === 'straight') return null;
  const plane = part.operations.findIndex(op => op.plane);
  // Cage paths may be marked spline even when their points are collinear.
  if (plane < 0) return null;
  const points = part.geometry.centreline_mm, start = points[0]!, chord = sub(points.at(-1)!, start);
  const length_mm = Math.hypot(...chord), along = unit(chord);
  const offset = unit(cross(part.operations[plane]!.plane!.normal, along)), transverse = cross(along, offset);
  const projected = points.map(p => dot(sub(p, start), along));
  const positions = Array.from({ length: Math.ceil(length_mm / 250) }, (_, i) => i * 250);
  positions.push(length_mm);
  const rows = positions.map(station_mm => {
    let i = 1;
    while (i < projected.length - 1 && projected[i]! < station_mm) i++;
    const t = Math.max(0, Math.min(1, (station_mm - projected[i - 1]!) / (projected[i]! - projected[i - 1]!)));
    const point = points[i - 1]!.map((v, k) => v + t * (points[i]![k]! - v)) as Point3;
    const relative = sub(point, start);
    return [mm(station_mm), mm(dot(relative, offset)), mm(dot(relative, transverse))];
  });
  return { plane, rows };
}

/** Consume the serialized fabrication manifest so all new files use its exact values. */
export function bendNc1(manifestFile: File): File[] {
  const manifest = JSON.parse(manifestFile.text) as Manifest, members = manifest.parts.filter(p => p.kind === 'member');
  const types = new Map<string, MemberPart>();
  for (const part of members) if (!types.has(part.type_mark)) types.set(part.type_mark, part);
  const files: File[] = [], omitted: { mark: string; section: string; reason: string }[] = [];
  for (const part of types.values()) {
    const section = profile(part);
    if (!section || !part.material.grade) omitted.push({ mark: part.type_mark, section: part.material.section,
      reason: !section ? 'no DSTV section mapping' : 'steel grade unspecified in parts.json' });
    else files.push(blank(manifest, part, section));
  }
  // Existing type marks group by section/length/radius, not the full free path.
  // Keep those marks intact, sharing tables only for identical station offsets;
  // part_ids selects each variant and its own placement/plane in parts.json.
  const tables = new Map<string, { part: MemberPart; ids: string[]; plane: number; rows: string[][] }>();
  for (const part of members) {
    const table = stations(part);
    if (!table) continue;
    const key = JSON.stringify([part.type_mark, part.operations[0]!.length_mm, table]);
    if (!tables.has(key)) tables.set(key, { part, ids: [], ...table });
    tables.get(key)!.ids.push(part.id);
  }
  const rows: Cell[][] = [...tables.values()].flatMap(({ part, ids, plane, rows }) => rows.map(row =>
    [part.type_mark, part.material.section, part.operations[0]!.length_mm!, JSON.stringify(ids), plane, ...row]));
  const notes = [`design_id: ${manifest.design_id}`, `spec_hash: ${manifest.spec_hash ?? 'unavailable'}`, 'preliminary: true',
    `nc1_omitted: ${JSON.stringify(omitted)}`,
    'station_mm: 250 mm along endpoint chord, including both ends; developed_length_mm: cut length from parts.json',
    'part_ids: table applies in each listed part frame; differing free paths retain separate tables under the same type mark',
    'plane_operation: zero-based parts.json operation index; n = its plane.normal; c = unit(end-start) in local mm',
    's = unit(n cross c); t = c cross s; local point = start + station_mm*c + offset_mm*s + out_of_plane_mm*t',
    'out_of_plane_mm retains spatial bends; placement and all bend radii/angles/planes are in parts.json; collinear paths omitted'];
  return [{ name: 'bending.csv', text: csv('mark,section,developed_length_mm,part_ids,plane_operation,station_mm,offset_mm,out_of_plane_mm', rows, NOTICE, notes) }, ...files];
}
