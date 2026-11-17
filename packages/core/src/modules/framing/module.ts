import type { CatalogApi, CurveApi, Dependencies, Frame, Options, ProfilesApi, Rules, Surface, SurfaceApi } from './types.ts';
import { crown } from './crown.ts';
import { finish } from './stock.ts';
import { swept } from './swept.ts';
import { patch } from './patch.ts';
import { reportCrown } from './crown-report.ts';
import { cageFrame, cageLayout } from './cage.ts';
import { recordNodes } from './node.ts';
import type { CageOptions } from './cage.ts';
import { SAMPLE_LIMIT, sampleMessage } from '../../budget.ts';
export type { Frame, Rules, Surface } from './types.ts';

let dependency: Dependencies | undefined;
function dependencies(): Dependencies {
  if (!dependency) throw new Error('framing.init: dependencies are missing; call init(get)');
  return dependency;
}
function spacing(value_m: number, name: string, maximum_m: number): void {
  if (!Number.isFinite(value_m) || value_m < 0.3 || value_m > maximum_m) {
    throw new Error(`framing.${name}: use a finite spacing in the range 0.3 to ${maximum_m} m`);
  }
}
function frame(input: Surface, rules: Rules, options: Options = {}): Frame {
  const base = dependencies(), deps = { ...base, surface: { ...base.surface } };
  spacing(rules?.rib_spacing_m, 'rib_spacing_m', 12);
  spacing(rules?.purlin_spacing_m, 'purlin_spacing_m', 6);
  const sections = deps.catalog.sections();
  const section = (name: string, field: string) => {
    const row = sections.find(row => row.name === name);
    if (!row) throw new Error(`framing.${field}: "${name}" is not in the catalogue; use one of ${sections.slice(0, 8).map(s => s.name).join(', ')}`);
    return row;
  };
  const ribRow = section(rules.rib_section, 'rib_section');
  const mass = { rib_kg_m: ribRow.mass_kg_m, purlin_kg_m: section(rules.purlin_section, 'purlin_section').mass_kg_m };
  // Width of a rib across the skin: the side-by-side clearance two neighbouring rafters need.
  const rib_width_m = (ribRow.od_mm ?? ribRow.b_mm ?? 0) / 1000;
  if (input.kind === 'patch' && (input.control.length > 64 || input.control.some(row => row.length > 64))) {
    throw new Error(`framing.control: control net ${input.control.length} x ${Math.max(...input.control.map(r => r.length))} exceeds limit 64 x 64; reduce control rows and columns`);
  }
  if (rules.supports !== undefined && !['low', 'perimeter'].includes(rules.supports)) {
    throw new Error('framing.supports: unknown support rule; use low or perimeter');
  }
  const stock_m = options.stock_length_m ?? 12;
  if (!(stock_m > 0) || !Number.isFinite(stock_m)) throw new Error('framing.stock_length_m: invalid stock limit; use a positive finite length');
  // A cage is framed by its own paths (cage.ts): there is no crown, no spacing in u and v, and the supports apply to it as to a patch.
  if ((input as { kind?: string }).kind === 'cage') {
    const dims = new Map([ribRow, section(rules.purlin_section, 'purlin_section')].map(row => [row.name, row] as const));
    return cageFrame(input, rules, deps.cage, mass, stock_m, options.cage, dims);
  }
  const surface = deps.surface.normalise(input);
  if (rules.supports !== undefined && surface.kind !== 'patch') {
    throw new Error('framing.supports: applies only to patch or formfind surfaces; omit supports for extrude or revolve');
  }
  let samples = 0;
  const cost = surface.kind === 'patch' ? Math.max(1, surface.control.length * surface.control[0]!.length / 16) : 1;
  const spend = (n: number) => {
    samples += n * cost;
    if (samples > SAMPLE_LIMIT) throw new Error(sampleMessage('framing.rib_spacing_m',
      'increase rib_spacing_m or purlin_spacing_m, or shrink the surface (form-found: smaller plan, lower rise_m or coarser grid)'));
  };
  deps.surface.point = (s, u, v) => { spend(1); return base.surface.point(s, u, v); };
  deps.surface.isoLine = (s, dir, t, n) => { spend(n); return base.surface.isoLine(s, dir, t, n); };
  const result: Frame = { rules: { rib_spacing_m: 0, purlin_spacing_m: 0 }, members: [], supports: [], connections: [],
    counts: { ribs: 0, rafters: 0, purlin_lines: 0 }, notes: [], layout: crown(surface, options.crown_radius_m ?? 0.3, deps) };
  const profile = options.profile ?? deps.profiles.get('conventional-2026');
  reportCrown(surface, result, deps, options.surface_tolerance_m ?? deps.catalog.limit('cladding.surface_tolerance_m', profile));
  if (surface.kind === 'patch') patch(surface, rules, deps, mass, result, stock_m);
  else {
    const width_m = options.usable_sheet_width_m ?? Math.min(...deps.catalog.sheets().map(s => s.width_m)) -
      2 * deps.catalog.limit('cladding.edge_allowance_m', profile);
    swept(surface, rules, deps, mass, result, stock_m, width_m, options.check_crowding ? rib_width_m : 0);
  }
  finish(result, stock_m);
  if (result.layout.crowns.length) result.notes.push(`Crown ring radius ${options.crown_radius_m ?? 0.3} m; ` +
    (options.crown_radius_m === undefined ? 'no sheet limit supplied; fallback 0.3 m.' : 'from sheet and ring-section rules.'));
  // Joints at which two members leave the point under 60 degrees apart carry a `node` record (node.ts), as on a cage; the connections are final only after finish, and the members stay whole.
  result.notes.push(...recordNodes(result.members, result.connections, new Map(sections.map(row => [row.name, row] as const)), 'Frame'));
  return result;
}
/** The cells a cage's faces are cut into, from the spacings alone (no frame): what panels_set lays out on a cage with no frame_set. */
const layoutOf = (surface: unknown, rules: { rib_spacing_m: number; purlin_spacing_m: number }, options?: CageOptions) => {
  spacing(rules.rib_spacing_m, 'rib_spacing_m', 12); spacing(rules.purlin_spacing_m, 'purlin_spacing_m', 6);
  return cageLayout(surface, rules, dependencies().cage, options);
};
export const api = { frame, cageLayout: layoutOf, crown: (surface: Surface, radius_m = 0.3) => crown(surface, radius_m, dependencies()),
  crownSummary: (surface: Surface, frame: Frame, tolerance_m?: number) => reportCrown(surface, { ...frame, notes: [] }, dependencies(), tolerance_m) };
export const probes = {
  'frame.vault_counts': (input: { span_m: number; rise_m: number; length_m: number; rib_spacing_m: number; purlin_spacing_m: number }) => {
    const deps = dependencies(), section = deps.catalog.sections()[0];
    if (!section) throw new Error('framing: the catalogue has no sections');
    const surface = deps.surface.normalise({ kind: 'extrude', arch: { span_m: input.span_m, rise_m: input.rise_m }, length_m: input.length_m });
    const result = frame(surface, { rib_section: section.name, purlin_section: section.name,
      rib_spacing_m: input.rib_spacing_m, purlin_spacing_m: input.purlin_spacing_m });
    const rib_length_m = result.members.filter(m => m.role === 'rib').reduce((sum_m, m) => sum_m + m.length_m, 0) / result.counts.ribs;
    return { ribs: result.counts.ribs, purlin_lines: result.counts.purlin_lines, rib_length_m };
  },
};
/** The cage of a surface object is read once: `cage.api.cage` copies it, and a layout asks for it on every cell. */
const cached = <T>(read: (surface: unknown) => T) => { const held = new WeakMap<object, T>(); return (surface: unknown): T => held.get(surface as object) ?? (held.set(surface as object, read(surface)), held.get(surface as object)!); };
/** The cage module reached through get('cage'): its cage and its `cage.point` probe (modules never import one another). */
const cageDeps = (m: { api?: { cage(s: unknown): never }; probes?: Record<string, (i: unknown) => unknown> }) => ({ cage: cached((surface: unknown) => m.api!.cage(surface)),
  point: (surface: unknown, face: string, at: [number, number]) => m.probes!['cage.point']!({ surface, face, at }) as never });
export default { id: 'framing', kind: 'framing', version: 1, requires: ['catalog', 'curve', 'surface', 'profiles', 'cage'],
  init(get: (id: string) => { api?: unknown }) {
    dependency = { catalog: get('catalog').api as CatalogApi, curve: get('curve').api as CurveApi, surface: get('surface').api as SurfaceApi,
      profiles: get('profiles').api as ProfilesApi, cage: cageDeps(get('cage') as { api?: { cage(s: unknown): never }; probes?: Record<string, (i: unknown) => unknown> }) };
  }, api, probes };
