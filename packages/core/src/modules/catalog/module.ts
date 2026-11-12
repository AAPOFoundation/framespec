import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Profile, Provenance, SectionDimensions } from '../../model.ts';
import { families, sectionProperties } from './properties.ts';
import type { SectionProperties } from './properties.ts';

export type SectionRow = SectionDimensions & SectionProperties & Provenance & {
  name: string; standard: string; grade: string; fy_mpa: number; preliminary: true;
};
export type SheetRow = Provenance & {
  name: string; material: string; thickness_mm: number; width_m: number; length_m: number; min_roll_radius_m: number;
};
type SectionFile = Provenance & {
  family: SectionDimensions['family']; standard: string; grade: string; fy_mpa: number;
  sections: (Omit<SectionDimensions, 'family'> & { name: string } & Partial<Provenance>)[];
};
type SheetFile = Provenance & { material: string; sheets: (Omit<SheetRow, keyof Provenance | 'material'> & Partial<Provenance>)[] };

let dataDir = resolve(fileURLToPath(new URL('../../../../../data/', import.meta.url)));
function setDataDir(dir: string): void { dataDir = resolve(dir); }
function getDataDir(): string { return dataDir; }
function read<T>(file: string): T { return JSON.parse(readFileSync(file, 'utf8')) as T; }
function files(sub: string): string[] {
  return readdirSync(join(dataDir, sub)).filter(name => name.endsWith('.json')).sort().map(name => join(dataDir, sub, name));
}
function pick(tree: unknown, path: string): unknown {
  let node = tree;
  for (const key of path.split('.')) {
    if (!node || typeof node !== 'object' || !Object.hasOwn(node, key)) return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}
function limit(path: string, profile?: Profile): number {
  const base = read<unknown>(join(dataDir, 'limits.json'));
  const node = pick(profile?.limits, path) ?? pick(base, path);
  const value = node && typeof node === 'object' && Object.hasOwn(node, 'value') ? (node as { value: unknown }).value : undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    const paths = new Set<string>();
    const visit = (tree: unknown, prefix = '') => {
      if (!tree || typeof tree !== 'object') return;
      if (Object.hasOwn(tree, 'value')) { paths.add(prefix); return; }
      for (const [key, child] of Object.entries(tree)) visit(child, prefix ? `${prefix}.${key}` : key);
    };
    visit(base); visit(profile?.limits);
    const known = [...paths].sort();
    throw new Error(`catalog: no finite limit ${path}; use a known limit path: ${known.slice(0, 12).join(', ')}${known.length > 12 ? ` (+${known.length - 12} more; ${known.length} total)` : ''}`);
  }
  return value;
}
function properties(dims: SectionDimensions): SectionProperties {
  return sectionProperties(dims, limit('steel.density_kg_m3'));
}
function provenance(file: Provenance, row: Partial<Provenance>, path: string): Provenance {
  // Row provenance replaces the entire file stamp; it must not inherit someone else's verification.
  const stamp = row.source !== undefined || row.verified !== undefined ? row : file;
  if (typeof stamp.source !== 'string' || !stamp.source || typeof stamp.verified !== 'boolean' ||
      (stamp.verified && (!stamp.checked_by || !stamp.checked_on))) {
    throw new Error(`catalog: invalid provenance in ${path}; supply source and verified, plus checked_by and checked_on when verified`);
  }
  return {
    source: stamp.source, verified: stamp.verified,
    ...(stamp.checked_by ? { checked_by: stamp.checked_by } : {}),
    ...(stamp.checked_on ? { checked_on: stamp.checked_on } : {}),
  };
}
function sections(filter: { family?: string } = {}): SectionRow[] {
  if (filter.family !== undefined && !families.some(family => family === filter.family)) {
    throw new Error(`catalog: unknown section family ${filter.family}; use one of ${families.join(', ')}`);
  }
  const density_kg_m3 = limit('steel.density_kg_m3');
  const rows: SectionRow[] = [];
  const names = new Set<string>();
  for (const path of files('catalog')) {
    const file = read<SectionFile>(path);
    for (const [i, row] of file.sections.entries()) {
      if (names.has(row.name)) throw new Error(`catalog: duplicate section ${row.name}`);
      names.add(row.name);
      const dims = { ...row, family: file.family } as SectionDimensions;
      rows.push({ ...dims, name: row.name, standard: file.standard, grade: file.grade, fy_mpa: file.fy_mpa,
        ...provenance(file, row, `${path} sections[${i}] (${row.name})`), ...sectionProperties(dims, density_kg_m3), preliminary: true });
    }
  }
  return rows.filter(row => filter.family === undefined || row.family === filter.family);
}
function section(name: string): SectionRow | undefined { return sections().find(row => row.name === name); }
function sheets(): SheetRow[] {
  const rows: SheetRow[] = [];
  const names = new Set<string>();
  for (const path of files('cladding')) {
    const file = read<SheetFile>(path);
    for (const [i, row] of file.sheets.entries()) {
      if (names.has(row.name)) throw new Error(`catalog: duplicate sheet ${row.name}`);
      names.add(row.name);
      rows.push({ ...row, material: file.material, ...provenance(file, row, `${path} sheets[${i}] (${row.name})`) });
    }
  }
  return rows;
}
function sheet(name: string): SheetRow | undefined { return sheets().find(row => row.name === name); }
function steelMass({ area_mm2, length_m }: { area_mm2: number; length_m: number }): number {
  if (!Number.isFinite(area_mm2) || area_mm2 < 0 || !Number.isFinite(length_m) || length_m < 0) {
    throw new Error('catalog: area_mm2 and length_m must be finite and non-negative');
  }
  const density_kg_m3 = limit('steel.density_kg_m3');
  if (density_kg_m3 <= 0) throw new Error('catalog: steel.density_kg_m3 must be positive');
  return area_mm2 * 1e-6 * length_m * density_kg_m3;
}

export default {
  id: 'catalog', kind: 'catalog', version: 1,
  api: { setDataDir, getDataDir, properties, sections, section, sheets, sheet, limit },
  probes: {
    'section.properties': (dims: SectionDimensions) => {
      const { area_mm2, ix_mm4, iy_mm4, zx_mm3, mass_kg_m } = properties(dims);
      return { area_mm2, ix_mm4, iy_mm4, zx_mm3, mass_kg_m };
    },
    'steel.mass': steelMass,
  },
};
