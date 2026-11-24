import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { registry } from '../../../core/src/design.ts';
import { handler, round } from '../common.ts';
import { refuse } from '../validate.ts';

const unit = (path: string): string => {
  for (const suffix of ['kg_m3', 'kg_m2', 'mpa', 'kpa', 'm']) if (path.endsWith('_' + suffix)) {
    return ({ kg_m3: 'kg/m3', kg_m2: 'kg/m2', mpa: 'MPa', kpa: 'kPa', m: 'm' })[suffix]!;
  }
  return 'dimensionless';
};
const provenance = (row: any) => ({ source: row.source, verified: row.verified,
  ...(row.checked_by ? { checked_by: row.checked_by } : {}), ...(row.checked_on ? { checked_on: row.checked_on } : {}),
  ...(Array.isArray(row.sources) && row.sources.length ? { sources: row.sources.length } : {}),
  ...(row.basis?.kind ? { basis: row.basis.kind } : {}) });

export default handler('catalog_find', async (args, env) => {
  const reg = await registry(), catalog = reg.get('catalog').api!, profiles = reg.get('profiles').api!, kind = args.kind ?? 'sections';
  if (args.family && kind !== 'sections') refuse(env.tool, 'family', 'family applies to sections', 'use kind: sections with SHS, RHS or CHS');
  if (kind === 'sheets') return { kind, sheets: catalog.sheets() };
  if (kind === 'profiles') return { kind, profiles: profiles.list().map((id: string) => {
    const p = profiles.get(id);
    return { id, title: p.title, rules: p.rules, ...provenance(p) };
  }) };
  if (kind === 'limits') {
    const rows: object[] = [];
    function visit(tree: any, path: string, profile: string) {
      if (tree && typeof tree === 'object' && 'value' in tree) {
        rows.push({ name: path, profile, value: tree.value, unit: unit(path), ...provenance(tree) });
      } else for (const [key, child] of Object.entries(tree)) visit(child, path ? path + '.' + key : key, profile);
    }
    visit(JSON.parse(readFileSync(join(catalog.getDataDir(), 'limits.json'), 'utf8')), '', 'base');
    for (const id of profiles.list()) visit(profiles.get(id).limits, '', id);
    return { kind, limits: rows };
  }
  return { kind, sections: catalog.sections({ family: args.family }).map((s: any) => ({ name: s.name, family: s.family,
    depth_mm: round(s.depth_mm), area_mm2: round(s.area_mm2), ix_mm4: round(s.ix_mm4), mass_kg_m: round(s.mass_kg_m),
    ...provenance(s), preliminary: true })) };
});
