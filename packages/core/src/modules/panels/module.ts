import type { Bays, CatalogApi, Fit, CurveApi, Dependencies, Profile, Rules, Sag, Schedule, Piece, Surface, SurfaceApi } from './types.ts';
import { coneDevelopment, cylinderGrid, nonnegative, positive } from './geometry.ts';
import { checkCount, withPanelCap } from './divide.ts';
import { BudgetBlocked, CALL_LIMIT_S, RetryRejected, SAMPLE_LIMIT, sampleMessage, tenths, ToleranceRemedy, WorkRefusal } from '../../budget.ts';
import type { Tried } from '../../budget.ts';
import { developed, ruledPanels } from './ruled.ts';
import { patchPanels, TolerancePanel } from './patch.ts';
import type { Retry } from './patch.ts';
import { cageCheck, cagePieces } from './cage.ts';
export type { Bays, Panel, Profile, Rules, Schedule, Surface } from './types.ts';

let dependency: Dependencies | undefined;
/** The cage of a surface object, read once (the cage module's `cage` copies it on every call). */
const cages = new WeakMap<object, ReturnType<Dependencies['cage']['cage']>>();
/** What the caller can say of a schedule: it throws for one the call budget refuses, and (given the ids of a retried layout's panels) `RetryRejected` for one of them that cannot be formed. */
type Afford = (schedule: Schedule, retried?: string[]) => void;
/**
 * Panel a surface. A patch cell that cannot meet the surface tolerance is refused with its figures and a remedy that has been run. A cell
 * is split along u until its whole-cell trial passes, so the lever is the bay size: with a frame, its rib and purlin spacings are tried
 * from coarse to fine (what frame_set would lay); with none, the panel bounds. The first that builds, and that `afford` accepts, is named
 * with its panel count; `afford` (fs-fix13, review s11 finding 3) throws for a schedule whose scoring would exceed the call budget, which
 * only the caller can say since it also knows the moulds the schedule will need. When none does, the refusal says which were tried. The first layout
 * of a call may be laid again along v (`layout` below); each step of that search is laid as it always was, so the bay it names is the one a call at that bay builds.
 */
function panelise(surface: Surface, rules: Rules, bays: Bays, profile: Profile, afford?: Afford): Schedule {
  try { return layout(surface, rules, bays, profile, afford); } catch (error) {
    if (!(error instanceof TolerancePanel)) throw error;
    const spacing = bays ? Math.min(bays.rib_spacing_m, bays.purlin_spacing_m) : Math.min(rules.max_width_m ?? Infinity, rules.max_length_m ?? Infinity);
    const tried = STEPS_M.filter(m => m < spacing - 1e-9), over: Tried[] = [], unformable: (Tried & { count: number })[] = [];
    for (const m of tried) {
      let schedule: Schedule | undefined;
      try { schedule = bays ? build(surface, rules, { rib_spacing_m: m, purlin_spacing_m: m }, profile) : build(surface, { ...rules, max_width_m: m, max_length_m: m }, null, profile); } catch { /* not a remedy */ }
      if (!schedule) continue;
      // A remedy builds only when its re-run leaves nothing unformable (fs-fix18, review s14 finding 3), as well as inside the budget.
      try { afford?.(schedule, schedule.items.map(p => p.id)); } catch (budget) {
        if (budget instanceof RetryRejected) { unformable.push({ m, panels: schedule.items.length, moulds: 0, seconds: 0, count: budget.unformable }); continue; }
        if (!(budget instanceof WorkRefusal)) throw budget;
        over.push({ m, panels: schedule.items.length, moulds: budget.moulds, seconds: budget.seconds }); continue;
      }
      throw new ToleranceRemedy(`panels.max_width_m: ${error.what}; ${bays ? 'frame_set rib_spacing_m and purlin_spacing_m' : 'set max_width_m and max_length_m'} to ${m} (re-run: ${schedule.items.length} panels)`,
        error.what, m, schedule.items.length, !!bays);
    }
    const unit = bays ? 'bay' : 'panel bound';
    throw new BudgetBlocked(`panels.max_width_m: ${error.what}; ` + (over.length ? `no smaller ${unit} fits the ${CALL_LIMIT_S} s budget (${over[0]!.m} m: ${over[0]!.panels} panels, ${tenths(over[0]!.seconds)} s)`
      : unformable.length ? `no smaller ${unit} forms: ${unformable[0]!.m} m leaves ${unformable[0]!.count} panels unformable`
      : tried.length ? `none of ${bays ? 'the bay sizes' : 'the panel bounds'} ${tried.join(', ')} m builds it either` : 'no smaller bay size is available'), error.what, !!bays, over, unformable);
  }
}
const STEPS_M = [1, 0.75, 0.5, 0.35];
/**
 * The panels of one layout (fs-fix17). A patch whose double-curved cells are halved along u alone, and one of whose bays then meets the surface tolerance
 * nowhere, has that bay laid again halved along its longer side (patch.ts `Retry`): a bay that builds along u alone is laid as it always was. The second
 * layout stands only when every panel of a bay laid again is carried (all four corners on a frame station, patch.ts `Unsupported`) and formable (`afford` is given the
 * retried panels' ids and throws `RetryRejected` for one that cannot be formed) and the call budget accepts it. Otherwise, whatever the second layout meets, the refusal
 * the first such bay ended in stands, as a call without the retry throws it, and the remedy search that follows it is laid as it always was.
 */
function layout(surface: Surface, rules: Rules, bays: Bays, profile: Profile, afford?: Afford): Schedule {
  // Without a frame there are no members to carry a panel, so no second layout can be carried.
  const retry: Retry | undefined = bays ? { retried: [] } : undefined;
  let schedule: Schedule;
  try { schedule = build(surface, rules, bays, profile, retry); } catch (error) { throw retry?.refusal ?? error; }
  if (!retry?.refusal) return schedule;
  try { afford?.(schedule, retry.retried.map(i => `P${i + 1}`)); } catch (budget) { throw budget instanceof WorkRefusal || budget instanceof RetryRejected ? retry.refusal : budget; }
  return schedule;
}
function build(surface: Surface, rules: Rules, bays: Bays, profile: Profile, retry?: Retry): Schedule {
  if (!dependency) throw new Error('panels.init: dependencies are missing; call init(get) first');
  const base = dependency, deps = { ...base, surface: { ...base.surface } }, sheet = deps.catalog.sheet(rules.sheet);
  if (!sheet) throw new Error(`panels.sheet: "${rules.sheet}" is not in the cladding data; use one of ${deps.catalog.sheets().map(s => s.name).join(', ')}`);
  const joint_m = nonnegative(rules.joint_m ?? 0.01, 'joint_m');
  const edge_m = nonnegative(deps.catalog.limit('cladding.edge_allowance_m', profile), 'edge_allowance_m');
  const usable_width_m = positive(sheet.width_m - 2 * edge_m, 'usable_width_m');
  const usable_length_m = positive(sheet.length_m - 2 * edge_m, 'usable_length_m');
  const fit = { joint_m, joint_given: rules.joint_m !== undefined, remaining: 100_000, width_m: Math.min(usable_width_m, positive(rules.max_width_m ?? usable_width_m, 'max_width_m')),
    length_m: Math.min(usable_length_m, positive(rules.max_length_m ?? usable_length_m, 'max_length_m')) };
  if (bays) {
    positive(bays.rib_spacing_m, 'rib_spacing_m');
    positive(bays.purlin_spacing_m, 'purlin_spacing_m');
  }
  if (surface.kind === 'patch' && (surface.control.length > 64 || surface.control.some(row => row.length > 64))) {
    throw new Error(`panels.control: control net ${surface.control.length} x ${Math.max(...surface.control.map(r => r.length))} exceeds limit 64 x 64; reduce control rows and columns`);
  }
  const labelled = (pieces: Piece[], minimum?: object) => {
    checkCount(pieces.length);
    const types = new Map<string, string>();
    const items = pieces.map((p, i) => {
      const key = typeKey(p);
      if (!types.has(key)) types.set(key, `T${types.size + 1}`);
      return { id: `P${i + 1}`, type: types.get(key)!, ...p };
    });
    return { sheet: rules.sheet, joint_m, items, ...(minimum ? { minimum_size: minimum } : {}) } as Schedule;
  };
  // A cage is cut into the cells of the frame's layout (cage.ts), each a panel on its own face; no cage panel is rationalised in stage 9.
  if ((surface as { kind?: string }).kind === 'cage') {
    if (!bays?.cage_cells) throw new Error('panels.sheet: a cage needs the frame layout of its cells; call frame_set or panels_set through design_new');
    return labelled(cagePieces(surface, deps.cage, bays.cage_cells, fit));
  }
  const s = deps.surface.normalise(surface);
  let samples = 0;
  const cost = s.kind === 'patch' ? Math.max(1, s.control.length * s.control[0]!.length / 16) : 1;
  const spend = (n: number) => {
    samples += n * cost;
    if (samples > SAMPLE_LIMIT) throw new Error(sampleMessage('panels.max_width_m',
      'raise max_width_m or max_length_m, or shrink the surface (form-found: smaller plan, lower rise_m or coarser grid)'));
  };
  deps.surface.point = (s, u, v) => { spend(1); return base.surface.point(s, u, v); };
  deps.surface.normal = (s, u, v) => { spend(1); return base.surface.normal(s, u, v); };
  deps.surface.curvature = (s, u, v) => { spend(1); return base.surface.curvature(s, u, v); };
  deps.surface.isoLine = (s, dir, t, n) => { spend(n); return base.surface.isoLine(s, dir, t, n); };
  const tolerance_m = positive(deps.catalog.limit('cladding.surface_tolerance_m', profile), 'surface_tolerance_m');
  const pieces = withPanelCap(s.kind === 'patch' ? 'patch' : 'ruled', () => s.kind === 'patch' ? patchPanels(s, bays, fit, deps, tolerance_m, retry)
    : ruledPanels(s, bays, fit, tolerance_m, deps));
  for (const crown of bays?.crowns ?? []) {
    const r = crown.radius_m, z = crown.z_m;
    if (2 * r > fit.width_m + 1e-9 || 2 * r > fit.length_m + 1e-9) {
      throw new Error('panels.sheet: crown cap bounding square exceeds usable sheet; increase max_width_m/max_length_m; if sheet-limited, choose purlin_section with a smaller bend radius or change profile');
    }
    pieces.push({ kind: 'flat', disc: { radius_m: r, centre: [0, 0, z], sweep_deg: crown.sweep_deg },
      corners: [[-r, -r, z], [r, -r, z], [r, r, z], [-r, r, z]],
      // The corners are the joint-centre square round the disc; the cut blank deducts the joint once per dimension.
      developed: developed({ width_m: 2 * r, length_m: 2 * r, area_m2: 4 * r * r }, joint_m), area_m2: Math.PI * r * r * crown.sweep_deg / 360 });
  }
  // Crown layouts must never return a sliver, even when the requested bays cannot be merged within tolerance.
  const minimum = (profile.limits.cladding as any)?.min_panel_width_m ?? {
    value: 0.1, source: 'MVP minimum cut width placeholder; not a supplier limit', verified: false };
  if (bays?.crowns?.length) for (const p of pieces) {
    if (Math.min(p.developed.width_m, p.developed.length_m) < positive(minimum.value, 'min_panel_width_m') - 1e-9) {
      throw new Error(`panels.max_width_m: crown panel is under minimum ${minimum.value} m; enlarge bays or crown via purlin_section, or reduce joint_m`);
    }
  }
  return labelled(pieces, bays?.crowns?.length ? { ...minimum, unit: 'm' } : undefined);
}
export function typeKey(p: Piece): string {
  const sizes = [p.developed.width_m, p.developed.length_m].map(n => Math.round(n * 1000)).sort((a, b) => a - b);
  const shape = p.kind === 'cylinder' ? [Math.round(p.radius_m * 1000)] : p.kind === 'cone' && p.sector ?
    [Math.round(p.sector.inner_radius_m * 1000), Math.round(p.sector.outer_radius_m * 1000), Math.round(p.sector.angle_deg * 1000)] :
    p.kind === 'flat' && p.disc ? ['disc', Math.round(p.disc.radius_m * 1000), Math.round(p.disc.sweep_deg * 1000)] : [];
  return [p.kind, ...sizes, ...shape].join(':');
}
/** The cells of one cage face that miss the surface tolerance or the sheet at (na, nb): what the frame's layout refines until none is left (framing/cage.ts). */
const cageFailures = (surface: unknown, f: number, na: number, nb: number, tolerance_m: number, fit?: Fit) => cageCheck(surface, dependency!.cage, f, na, nb, tolerance_m, fit);
export const api = { panelise, cageCheck: cageFailures };
export const probes = { 'panel.cylinder_grid': cylinderGrid, 'panel.cone_development': coneDevelopment };
export default { id: 'panels', kind: 'panels', version: 1, requires: ['catalog', 'curve', 'surface', 'cage'],
  init(get: (id: string) => { api?: unknown; probes?: unknown }) {
    const catalog = get('catalog').api as CatalogApi, curve = get('curve'), surface = get('surface').api as SurfaceApi;
    const sag = (curve.probes as Record<string, Sag> | undefined)?.['strip.sag'];
    if (!catalog?.sheet || !curve.api || !surface?.point || !sag) throw new Error('panels.init: catalog, curve, surface and strip.sag are required');
    const cage = get('cage') as { api?: { cage(s: unknown): never }; probes?: Record<string, (i: unknown) => unknown> };
    // The cage module's cage and its probes (modules never import one another).
    dependency = { catalog, curve: curve.api as CurveApi, surface, sag, cage: { cage: s => cages.get(s as object) ?? (cages.set(s as object, cage.api!.cage(s)), cages.get(s as object)!),
      point: (s, face, at) => cage.probes!['cage.point']!({ surface: s, face, at }) as never, normal: (s, face, at) => cage.probes!['cage.normal']!({ surface: s, face, at }) as never } };
  }, api, probes };
