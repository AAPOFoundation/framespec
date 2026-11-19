import { NOTICE } from '../../model.ts';
import type { DesignDoc, Member, Panel, Point3, Provenance } from '../../model.ts';
import shs from '../../../../../data/catalog/au-shs.json' with { type: 'json' };
import rhs from '../../../../../data/catalog/au-rhs.json' with { type: 'json' };
import chs from '../../../../../data/catalog/au-chs.json' with { type: 'json' };
import aluminium from '../../../../../data/cladding/au-aluminium.json' with { type: 'json' };
import limits from '../../../../../data/limits.json' with { type: 'json' };
import { fixed } from './format.ts';
import type { File } from './format.ts';
import { memberTypes, panelTypes } from './schedule.ts';
import { pattern } from './dxf.ts';
import { assembly, touch_m } from './parts-assembly.ts';
import { centreline, distanceToPath, localPoint, memberOperations, outline, placement } from './parts-geometry.ts';
import type { PreviewCurve } from './preview-geometry.ts';

// Match catalogue precedence: a row stamp replaces the file stamp, including verification.
function stamp(file: Provenance, row: Partial<Provenance>): Provenance {
  const p = row.source !== undefined || row.verified !== undefined ? row as Provenance : file;
  return { source: p.source, verified: p.verified,
    ...(p.checked_by ? { checked_by: p.checked_by } : {}), ...(p.checked_on ? { checked_on: p.checked_on } : {}) };
}
const sections = new Map([shs, rhs, chs].flatMap(file => file.sections.map(row => [row.name,
  { ...row, family: file.family, grade: file.grade, ...stamp(file, row) }] as const)));
function steel(member: Member) {
  const row = sections.get(member.section) ?? member.custom;
  const dims = row ? Object.fromEntries(Object.entries(row).filter(([key]) => key === 'family' || key.endsWith('_mm'))) : {};
  return { material: { section: member.section, ...('grade' in (row ?? {}) ? { grade: (row as { grade: string }).grade } : {}),
    ...(row ? stamp(row, row) : { source: 'No catalogue entry; engineer review required.', verified: false }) },
    section: { name: member.section, ...dims } };
}
function panelGeometry(panel: Panel, points: Point3[]) {
  const frame = placement(points), local = (p: Point3) => localPoint(p, frame);
  return { placement: frame, geometry: { outline_mm: points.map(local),
    curvature_class: panel.kind === 'flat' ? 'flat' : panel.kind === 'double' ? 'double' : 'single', kind: panel.kind,
    ...(panel.kind === 'double' ? { grid_mm: panel.grid.map(row => row.map(local)) } : { corners_mm: panel.corners.map(local) }),
    ...(panel.kind === 'cylinder' ? { radius_mm: panel.radius_m * 1000, ...(panel.arc_mid ? { arc_mid_mm: local(panel.arc_mid) } : {}) } : {}),
    ...(panel.kind === 'cone' && panel.sector ? { sector: { inner_radius_mm: panel.sector.inner_radius_m * 1000,
      outer_radius_mm: panel.sector.outer_radius_m * 1000, angle_deg: panel.sector.angle_deg } } : {}) } };
}
function panelOperations(panel: Panel, doc: DesignDoc, outline_mm: Point3[]): object[] {
  const mould = panel.kind === 'double' ? doc.panels.moulds?.find(m => m.id === panel.mould) : undefined;
  const form = { operation: 'form', process: panel.process ?? (panel.kind === 'double' ? 'unresolved' : 'cold-bent'),
    mould_id: panel.kind === 'double' ? panel.mould ?? null : null, mould_type: mould?.shape.kind ?? null };
  if (panel.kind === 'double') return [form, { operation: 'cut', outline_mm, space: 'formed-part',
    basis: 'Nominal joint-centre boundary; trim allowance unresolved.' }];
  const cut = { operation: 'cut', outline_mm: pattern(panel, doc.panels.joint_m), space: 'flat-pattern',
    basis: 'Developed blank in its own 2D cutting frame, as patterns.dxf; joint allowance included.' };
  return panel.kind === 'flat' ? [cut] : [cut, form];
}

/** Millimetres to 3 decimals, placement metres to 6, axes/angles to 9; retain mass precision. */
function json(value: unknown, key = ''): string {
  if (typeof value === 'number') {
    const digits = key.endsWith('_mm') ? 3 : key.endsWith('_m') ? 6 :
      key.endsWith('_axis') || key === 'normal' || key.endsWith('_deg') ? 9 : 12;
    const text = fixed(value, Number.isInteger(value) ? 0 : digits);
    return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
  }
  if (Array.isArray(value)) return '[' + value.map(v => json(v, key)).join(',') + ']';
  if (value !== null && typeof value === 'object') return '{' + Object.entries(value)
    .filter(([, v]) => v !== undefined).map(([key, v]) => JSON.stringify(key) + ':' + json(v, key)).join(',') + '}';
  return JSON.stringify(value)!;
}

/** One record per physical piece; type marks and quantities agree with the existing CSV schedules. */
export function partsFile(doc: DesignDoc, curve: PreviewCurve): File {
  const memberLabels = new Map([...memberTypes(doc)].flatMap(([type_mark, ms]) => ms.map(m => [m.id, { type_mark, type_quantity: ms.length }] as const)));
  const panelLabels = new Map([...panelTypes(doc)].flatMap(([type_mark, ps]) => ps.map(p => [p.id, { type_mark, type_quantity: ps.length }] as const)));
  const paths = new Map<string, Point3[]>(), unresolved = doc.connections.filter(c => c.type === 'unresolved');
  const members = doc.frame.members.map(member => {
    const points = centreline(member), frame = placement(points), material = steel(member);
    paths.set(member.id, points);
    return { id: member.id, kind: 'member' as const, ...memberLabels.get(member.id)!, material: material.material, mass_kg: member.mass_kg,
      geometry: { centreline_mm: points.map(p => localPoint(p, frame)), section: material.section, shape: member.shape }, placement: frame,
      operations: memberOperations(member, frame), drill: [], unresolved_connection_ids: unresolved.filter(c => c.members.includes(member.id)).map(c => c.id).sort(),
      assembly: { step: 0, predecessors: [] as string[] } };
  });
  const sheet = aluminium.sheets.find(s => s.name === doc.panels.sheet), density = limits.cladding.density_kg_m3;
  const panels = doc.panels.items.map(panel => {
    const points = outline(panel, doc, curve), geometry = panelGeometry(panel, points);
    paths.set(panel.id, points);
    return { id: panel.id, kind: 'panel' as const, ...panelLabels.get(panel.id)!,
      material: { sheet: doc.panels.sheet, ...stamp(aluminium, sheet ?? {}) },
      mass_kg: sheet ? panel.area_m2 * sheet.thickness_mm / 1000 * density.value : null, ...geometry,
      operations: panelOperations(panel, doc, geometry.geometry.outline_mm), drill: [],
      unresolved_connection_ids: unresolved.filter(c => distanceToPath(c.at, points, true) <= touch_m).map(c => c.id).sort(),
      assembly: { step: 0, predecessors: [] as string[] } };
  });
  const ordered = assembly<(typeof members)[number] | (typeof panels)[number]>(doc, [...members, ...panels], paths);
  const members_kg = members.reduce((sum, m) => sum + m.mass_kg, 0);
  const panels_kg = panels.some(p => p.mass_kg === null) ? null : panels.reduce((sum, p) => sum + p.mass_kg!, 0);
  return { name: 'parts.json', text: json({ design_id: doc.id, spec_hash: doc.spec_hash ?? null, notice: NOTICE, preliminary: true,
    units: { geometry: 'mm', placement: 'm', axes: 'unitless', mass: 'kg', angle: 'deg', building_up: 'z' },
    placement_rule: 'world_m = origin_m + (x_axis * local_x_mm + y_axis * local_y_mm + z_axis * local_z_mm) / 1000',
    geometry_basis: 'Nominal document centrelines and joint-centre panel boundaries. Polyline bends are sampled estimates.',
    counts: { members: members.length, panels: panels.length, parts: members.length + panels.length,
      member_types: memberTypes(doc).size, panel_types: panelTypes(doc).size },
    total_masses: { members_kg, panels_kg, total_kg: panels_kg === null ? null : members_kg + panels_kg },
    panel_mass_basis: { area: 'nominal area_m2, before joint trimming', density_kg_m3: density.value, ...stamp(density, density) },
    assembly: { touch_tolerance_m: touch_m, disconnected_starts: ordered.disconnected_starts }, parts: ordered.parts }) + '\n' };
}
