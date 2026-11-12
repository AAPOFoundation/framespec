import type { DesignDoc, Member, Panel } from '../../model.ts';
import shs from '../../../../../data/catalog/au-shs.json' with { type: 'json' };
import rhs from '../../../../../data/catalog/au-rhs.json' with { type: 'json' };
import chs from '../../../../../data/catalog/au-chs.json' with { type: 'json' };
import { cell, csv, fixed, parseCsv } from './format.ts';
import type { Cell, File } from './format.ts';

// Static, hash-locked inputs: exporting a document never queries the catalogue or reads a file.
const sections = new Set([...shs.sections, ...rhs.sections, ...chs.sections].map(row => row.name));
export function panelTypes(doc: DesignDoc): Map<string, Panel[]> {
  const groups = new Map<string, Panel[]>();
  for (const panel of doc.panels.items) {
    if (!groups.has(panel.type)) groups.set(panel.type, []);
    groups.get(panel.type)!.push(panel);
  }
  return groups;
}
const memberRadius = (member: Member): Cell => member.shape === 'arc' ? member.radius_m : '';
const panelRadius = (panel: Panel): Cell => panel.kind === 'cylinder' ? panel.radius_m : '';

function typeRows(doc: DesignDoc): Cell[][] {
  const groups = new Map<string, Member[]>();
  for (const member of doc.frame.members) {
    const key = JSON.stringify([member.section, member.shape, Math.round(member.length_m * 1000),
      member.shape === 'arc' ? Math.round(member.radius_m * 1000) : null]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(member);
  }
  const rows: Cell[][] = [];
  for (const members of groups.values()) {
    const member = members[0]!;
    rows.push(['member', `M${rows.length + 1}`, members.length, member.section, member.length_m, '',
      memberRadius(member), fixed(members.reduce((sum_kg, m) => sum_kg + m.mass_kg, 0)), '']);
  }
  for (const [type, panels] of panelTypes(doc)) {
    const panel = panels[0]!;
    rows.push(['panel', type, panels.length, doc.panels.sheet, panel.developed.length_m, panel.developed.width_m,
      panelRadius(panel), '', fixed(panels.reduce((sum_m2, p) => sum_m2 + p.area_m2, 0))]);
  }
  return rows;
}

export function schedule(doc: DesignDoc): File[] {
  const approvals = doc.frame.members.filter(m => m.approval === 'engineer' || !sections.has(m.section));
  const notes = ['preliminary: true'];
  if (approvals.length) notes.push('needs engineer approval: ' + approvals.map(m => cell(m.id)).join(', '));
  return [
    { name: 'members.csv', text: csv('mark,role,section,shape,length_m,radius_m,mass_kg',
      doc.frame.members.map(m => [m.id, m.role, m.section, m.shape, m.length_m, memberRadius(m), m.mass_kg]), doc.notice, notes) },
    { name: 'panels.csv', text: csv('mark,type,kind,width_m,length_m,radius_m,area_m2', doc.panels.items.map(p =>
      [p.id, p.type, p.kind, p.developed.width_m, p.developed.length_m, panelRadius(p), p.area_m2]), doc.notice) },
    { name: 'types.csv', text: csv('kind,type,count,section_or_sheet,length_m,width_m,radius_m,total_mass_kg,total_area_m2',
      typeRows(doc), doc.notice, ['preliminary: true']) },
  ];
}

export function scheduleTotals(doc: DesignDoc): { members: number; panels: number; mass_kg: number; area_m2: number } {
  const files = schedule(doc);
  const members = parseCsv(files[0]!.text).slice(1), panels = parseCsv(files[1]!.text).slice(1);
  return { members: members.length, panels: panels.length,
    mass_kg: members.reduce((sum_kg, row) => sum_kg + Number(row[6]), 0),
    area_m2: panels.reduce((sum_m2, row) => sum_m2 + Number(row[6]), 0) };
}
