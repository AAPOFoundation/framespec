import { loadModules } from './registry.ts';
import type { Registry } from './registry.ts';
import { canonical, NOTICE, specHash } from './model.ts';
import { BudgetBlocked, callSeconds, CAP_TRIAL_PANELS, checkWork, PanelCap, panelCountMessage, REMEDY_PANELS, RetryRejected, ToleranceRemedy, workMessage, workOf, WorkRefusal } from './budget.ts';
import { remedyText } from './remedy.ts';
import type { Change, Trial } from './remedy.ts';
import type { DesignDoc, Spec } from './model.ts';

let loaded: Promise<Registry> | undefined;
export async function registry(): Promise<Registry> {
  return loaded ??= loadModules();
}
export type BuiltDoc = DesignDoc & { spec: Spec; notes: string[]; frame: DesignDoc['frame'] & {
  layout: { u_stations?: number[]; u_bays?: number; v_bays?: number };
  counts: { ribs: number; rafters: number; purlin_lines: number };
}; structure: { preliminary: true; note: string; purlins: object[] } };
const documents = new WeakMap<Registry, Map<string, BuiltDoc>>();
const freeze = <T>(value: T): T => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};

/** Guard raw input before normalisation can evaluate a large net or silently choose an arc side. */
function guardSurface(surface: Spec['surface']): void {
  const raw = surface as any;
  if (raw?.kind === 'patch') for (const field of ['control', 'heights_m']) {
    const grid = raw[field];
    if (!Array.isArray(grid)) continue;
    const cols = grid.reduce((n: number, r: unknown) => Math.max(n, Array.isArray(r) ? r.length : 0), 0);
    if (grid.length > 64 || cols > 64) {
      throw new Error(`surface.${field}: control net ${grid.length} x ${cols} exceeds limit 64 x 64; reduce rows and columns`);
    }
  }
  for (const [i, segment] of (raw?.profile?.segments ?? []).entries()) {
    if (segment.radius_m !== undefined && segment.bulge === undefined) {
      throw new Error(`surface.profile.segments[${i}].bulge: arc side is missing; set left or right relative to travel from the previous point in the x-z plane`);
    }
  }
}

/**
 * A cage design: the cage module's cage and measurements as the surface and its measurements, framed and panelled by the cage paths (modules/framing/cage.ts and
 * modules/panels/cage.ts). The frame's lines and the panels' cells are one layout: a cell that misses the surface tolerance or the sheet makes its whole edge class finer
 * (the panels' `cageCheck` is the frame's test), never a halved cell. No crown, and no call to the rationalise module: cage panels are not rationalised in stage 9.
 */
function cageDoc(spec: Spec, reg: Registry, profile: any, catalog: any): BuiltDoc {
  const built = reg.get('cage').api!.build(spec.surface), normalised: Spec = JSON.parse(canonical({ ...spec, profile: profile.id }));
  const surface = { ...(spec.surface as object), cage: built.cage } as any, framing = reg.get('framing').api!, panelling = reg.get('panels').api!;
  const sheet = spec.panels ? catalog.sheet(spec.panels.sheet) : undefined, tolerance_m = catalog.limit('cladding.surface_tolerance_m', profile);
  const edge = catalog.limit('cladding.edge_allowance_m', profile), rules = spec.panels;
  const fit = sheet && rules ? { joint_m: rules.joint_m ?? 0.01, width_m: Math.min(sheet.width_m - 2 * edge, rules.max_width_m ?? Infinity), length_m: Math.min(sheet.length_m - 2 * edge, rules.max_length_m ?? Infinity) } : undefined;
  const check = (f: number, na: number, nb: number) => panelling.cageCheck(surface, f, na, nb, tolerance_m, fit);
  // Without a frame the panels still need cells: bays of the least sheet side, at the least spacing a frame takes.
  const bay = Math.max(0.3, Math.min(6, fit ? Math.min(fit.width_m, fit.length_m) : 6));
  const frame = spec.frame ? framing.frame(surface, spec.frame, { stock_length_m: catalog.limit('roll.stock_length_m', profile), profile, cage: { check } })
    : { rules: { rib_spacing_m: 0 }, members: [], supports: [], connections: [], counts: { ribs: 0, rafters: 0, purlin_lines: 0 }, notes: [],
      layout: { u_start: 0, u_end: 1, crowns: [] as never[], ...(spec.panels ? { cage_cells: framing.cageLayout(surface, { rib_spacing_m: bay, purlin_spacing_m: bay }, { check }).faces } : {}) } };
  const panels = spec.panels ? panelling.panelise(surface, spec.panels, { rib_spacing_m: spec.frame ? frame.rules.rib_spacing_m : bay, purlin_spacing_m: spec.frame ? frame.rules.purlin_spacing_m ?? bay : bay,
      cage_cells: frame.layout.cage_cells }, profile)
    : { sheet: '', joint_m: 0.01, items: [] };
  const dead = sheet ? Number((catalog.limit('cladding.density_kg_m3', profile) * 9.81 * sheet.thickness_mm / 1e6).toFixed(6)) : 0;
  return { framespec: 1, id: spec.id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, region: 'AU', spec: normalised, spec_hash: specHash(normalised), profile: profile.id,
    surface, measurements: built.measurements, frame: { rules: frame.rules as any, members: frame.members, supports: frame.supports, layout: frame.layout as any, counts: frame.counts },
    panels, connections: frame.connections, loads: { preliminary: true, roof_live_kpa: catalog.limit('prelim.roof_live_kpa', profile), cladding_dead_kpa: dead }, notice: NOTICE, notes: frame.notes,
    structure: { preliminary: true, note: 'No structural figures are included for a cage. A licensed structural engineer must verify the design.', purlins: [] } };
}

/** Normalised JSON is persistent identity. Cached geometry is immutable; id is excluded from spec_hash. */
export function buildDoc(spec: Spec, reg: Registry): BuiltDoc {
  guardSurface(spec.surface);
  let cache = documents.get(reg);
  if (!cache) { cache = new Map(); documents.set(reg, cache); }
  const initialHash = specHash({ ...spec, profile: spec.profile ?? 'conventional-2026' });
  const hit = cache.get(initialHash);
  if (hit) return hit.id === spec.id ? hit : freeze({ ...hit, id: spec.id, spec: { ...hit.spec, id: spec.id } });
  if (spec.brief !== undefined) {
    const { brief: input, north_deg, ...geometry } = spec;
    const brief = reg.get('brief').api!.merge(undefined, input), built = buildDoc(geometry, reg);
    if (!Object.keys(brief).length) return built;
    const normalised = JSON.parse(canonical({ ...built.spec, brief, north_deg: brief.north_deg ?? north_deg ?? 0 }));
    const brief_measured = reg.get('massing').api!.measure({ ...built, north_deg: normalised.north_deg }, brief);
    const made = freeze({ ...built, spec: normalised, spec_hash: specHash(normalised), brief, brief_measured });
    cache.set(initialHash, made); cache.set(made.spec_hash, made);
    while (cache.size > 8) cache.delete(cache.keys().next().value!);
    return made;
  }
  const profile = reg.get('profiles').api!.get(spec.profile ?? 'conventional-2026');
  const catalog = reg.get('catalog').api!;
  if (spec.surface.kind === 'cage') {
    const made = cageDoc(spec, reg, profile, catalog);
    freeze(made); cache.set(initialHash, made); cache.set(made.spec_hash!, made);
    while (cache.size > 8) cache.delete(cache.keys().next().value!);
    return made;
  }
  const found = spec.surface.kind === 'formfind' ? reg.get('formfind').api!.build(spec.surface,
    catalog.limit('cladding.surface_tolerance_m', profile)) : undefined;
  const surface = found?.surface ?? reg.get('surface').api!.normalise(spec.surface);
  const normalised: Spec = JSON.parse(canonical({ ...spec, profile: profile.id, surface: found ? spec.surface : surface }));
  const hash = specHash(normalised), notes: string[] = [];
  const sheet = spec.panels ? catalog.sheet(spec.panels.sheet) : undefined;
  const override = profile.limits.cladding?.min_form_radius_m?.value;
  const sheet_radius_m = override ?? sheet?.min_roll_radius_m ?? 0.3;
  const ring = spec.frame ? catalog.section(spec.frame.purlin_section) : undefined;
  const section_radius_m = ring ? ring.depth_mm / 1000 * catalog.limit(`roll.min_radius_per_depth.${ring.family}`, profile) : 0;
  const crown_radius_m = Math.max(sheet_radius_m, section_radius_m);
  const framing = reg.get('framing').api!;
  const frame = spec.frame ? framing.frame(surface, spec.frame, {
    stock_length_m: catalog.limit('roll.stock_length_m', profile), crown_radius_m, profile, check_crowding: sheet !== undefined,
    ...(sheet ? { usable_sheet_width_m: Math.min(sheet.width_m - 2 * catalog.limit('cladding.edge_allowance_m', profile),
      spec.panels?.max_width_m ?? Infinity) } : {}),
  }) : { rules: { rib_spacing_m: 0 }, members: [], supports: [], connections: [],
    layout: framing.crown(surface, crown_radius_m), counts: { ribs: 0, rafters: 0, purlin_lines: 0 }, notes: [] };
  notes.push(...frame.notes);
  const crown_summary = framing.crownSummary(surface, frame,
    spec.panels ? catalog.limit('cladding.surface_tolerance_m', profile) : undefined);
  if (crown_summary && !spec.frame && !spec.panels) {
    crown_summary.built_height_m = null; crown_summary.highest_after_cut_m = null; crown_summary.omitted_area_m2 = null;
    crown_summary.highest_after_cut_point_m = null;
  }
  if (frame.layout.crowns.length) {
    const governing = section_radius_m > sheet_radius_m ? 'section' : section_radius_m === sheet_radius_m ? 'sheet and section' : 'sheet';
    notes.push(`Crown radius ${crown_radius_m} m: ${governing} rule governs (sheet ${sheet_radius_m} m; section ${Number(section_radius_m.toFixed(6))} m).`);
  }
  if (frame.layout.crowns.length && override === undefined && sheet?.min_roll_radius_m === undefined) {
    notes.push('No sheet bend radius applies yet; sheet rule uses the 0.3 m fallback; the section rule still applies. Choosing a sheet rebuilds the crown.');
  }
  const bays = spec.frame ? { ...frame.rules, ...frame.layout } : frame.layout.crowns.length ?
    { rib_spacing_m: 12, purlin_spacing_m: 6, ...frame.layout } : null;
  // Double panels get a process, and the moulded ones a mould and pose, by judge/RATIONALISE-CONTRACT.md (modules/rationalise).
  // The call budget (src/budget.ts) is checked once the moulds are known, and a remedy panelise names is run through the same check first.
  const rationalise = reg.get('rationalise').api!, affordable = afforded(surface, rationalise, profile);
  const panels = spec.panels ? (() => {
    try { const built = rationalise.rationalise(surface, reg.get('panels').api!.panelise(surface, spec.panels, bays, profile, affordable), profile); checkWork(surface, built); return built; } catch (error) {
      // A refusal for the call budget names a remedy only after the same estimate has been re-run on it (remedy.ts).
      if (error instanceof WorkRefusal) {
        const remedy = remedyText(error, levers({ surface, spec, bays, profile, reg, blocked: false })), w = error;
        throw new WorkRefusal(workMessage(w.seconds, w.panels, w.moulds, w.net, remedy), w.seconds, w.panels, w.moulds, w.net, remedy);
      }
      // A panel count over the cap names a width (or bay) the same search has re-run (review s13 finding 4), not the ratio of panel areas.
      if (error instanceof PanelCap && error.cls === 'patch') {
        const net = workOf(surface, { items: [] }).net;
        const remedy = remedyText({ panels: error.panels, seconds: callSeconds('patch', error.panels, 0, net), ...(error.atLeast ? { atLeast: true } : {}) }, levers({ surface, spec, bays, profile, reg, blocked: false }));
        throw new Error(panelCountMessage('patch', error.panels, error.atLeast, remedy && (remedy.includes('no change tried') ? `${remedy}; shrink the surface` : remedy), net));
      }
      if (error instanceof BudgetBlocked) {
        const first = error.tried[0], formed = error.unformable[0], at = (m: number) => `${error.bays ? 'bays' : 'panel bounds'} of ${m} m`;
        // No bay was over the budget, but the ones that meet the tolerance leave panels unformable: the other profile is tried at the frame in force (fs-fix18).
        const remedy = first ? remedyText({ ...first, at: at(first.m) }, levers({ surface, spec, bays, profile, reg, blocked: { m: first.m, bays: error.bays } }))
          : formed ? remedyText({ ...formed, at: at(formed.m), unformable: formed.count }, levers({ surface, spec, bays, profile, reg, blocked: { m: formed.m, bays: error.bays, unformable: true } })) : '';
        // The remedy is the refusal's last clause, which the interface keeps whole (validate.ts refuse): only the first clause of the fault goes before it.
        throw new Error(remedy ? `panels.max_width_m: ${error.what.split('; ')[0]}; ${remedy}` : error.message);
      }
      throw error;
    }
  })() : { sheet: '', joint_m: 0.01, items: [] };
  const loads = { preliminary: true as const, roof_live_kpa: catalog.limit('prelim.roof_live_kpa', profile),
    cladding_dead_kpa: Number((catalog.limit('cladding.density_kg_m3', profile) * 9.81 * (sheet?.thickness_mm ?? 0) / 1e6).toFixed(6)) };
  const purlins: object[] = [], checks = new Map<string, any>();
  for (const m of frame.members) if (m.role === 'purlin' && m.shape !== 'arc') {
    const key = `${m.section}:${m.length_m}`;
    if (!checks.has(key)) checks.set(key, reg.get('structure').api!.purlin({ span_m: m.length_m,
      spacing_m: frame.rules.purlin_spacing_m, section: m.section, load_kpa: loads.roof_live_kpa + loads.cladding_dead_kpa, profile }));
    purlins.push({ member: m.id, ...checks.get(key) });
  }
  const note = checks.size ? checks.values().next().value.note :
    'No non-arc purlin figures are included in this export. See the scorecard for the preliminary checks that ran. A licensed structural engineer must verify the design.';
  const doc: BuiltDoc = { framespec: 1, id: spec.id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' },
    region: 'AU', spec: normalised, spec_hash: hash, profile: profile.id, surface,
    ...(found ? { measurements: found.measurements } : {}),
    ...(crown_summary ? { crown_summary } : {}),
    frame: { rules: frame.rules, members: frame.members, supports: frame.supports, layout: frame.layout, counts: frame.counts },
    panels, connections: frame.connections, loads, notice: NOTICE, notes, structure: { preliminary: true, note, purlins } };
  freeze(doc);
  cache.set(initialHash, doc); cache.set(hash, doc);
  // Bounded retention: at most eight raw/normalised keys, with no files or global state persisted.
  while (cache.size > 8) cache.delete(cache.keys().next().value!);
  return doc;
}

/**
 * What panelise may ask of a schedule it has laid (modules/panels `afford`): the call budget (src/budget.ts) with the moulds it would need, and that none of the panels named in
 * `retried` (their ids) is unformable: the panels of a layout laid again along v (fs-fix17), since a build worse than the refusal it replaces is no remedy, and all the panels
 * of a remedy panelise has re-run (fs-fix18, review s14 finding 3), since a remedy that leaves panels unformable does not build it.
 */
function afforded(surface: any, rationalise: any, profile: any) {
  return (schedule: any, retried?: string[]) => {
    const built = rationalise.rationalise(surface, schedule, profile);
    checkWork(surface, built);
    const bad = retried?.length ? rationalise.report(built)?.unformable.filter((u: { panel: string }) => retried.includes(u.panel)) : undefined;
    if (bad?.length) throw new RetryRejected('a panel cannot be formed', bad.length);
  };
}
/**
 * The levers remedy.ts may try on a refused build, each run through the same panelling, rationalising and estimate. A blocked build (no bay
 * meets the surface tolerance inside the budget) is not helped by a wider panel or larger bay, so only the profile and the weights are offered,
 * and a remedy that needs a finer bay carries it.
 */
function levers(c: { surface: any; spec: Spec; bays: any; profile: any; reg: Registry; blocked: false | { m: number; bays: boolean; unformable?: boolean } }) {
  const { surface, spec, bays, profile, reg } = c, panels = reg.get('panels').api!, rationalise = reg.get('rationalise').api!, catalog = reg.get('catalog').api!, profiles = reg.get('profiles').api!;
  const sheet = catalog.sheet(spec.panels!.sheet)!, usable = sheet.width_m - 2 * catalog.limit('cladding.edge_allowance_m', profile);
  const net = workOf(surface, { items: [] }).net, rows = Array.isArray(surface.control) && net.spread > 1;
  const reweight = (spread: number) => ({ ...surface, control: surface.control.map((row: number[][]) => row.map((p: number[]) => p.length > 3 ?
    [p[0], p[1], p[2], p[3]! ** (Math.log(spread) / Math.log(net.spread))] : p)) });
  // The search builds at most REMEDY_PANELS panels in all (budget.ts): once it has, no further candidate is run.
  let built_panels = 0;
  const run = (change: Change, grace = false, follow = true): Trial | null => {
    if (!grace && built_panels >= REMEDY_PANELS) return null;
    try {
      const prof = change.profile ? profiles.get(change.profile) : profile, surf = change.spread ? reweight(change.spread) : surface;
      const rules = change.max_width_m ? { ...spec.panels!, max_width_m: change.max_width_m, ...(change.max_length_m ? { max_length_m: change.max_length_m } : {}) } : spec.panels!;
      const b = change.bay_m && bays ? { rib_spacing_m: change.bay_m, purlin_spacing_m: change.bay_m } : bays;
      const built = rationalise.rationalise(surf, panels.panelise(surf, rules, b, prof, afforded(surf, rationalise, prof)), prof);
      const w = workOf(surf, built);
      built_panels += w.panels;
      return { panels: w.panels, moulds: w.moulds, seconds: w.seconds, unformable: rationalise.report(built)?.unformable.length ?? 0 };
    } catch (error) {
      if (error instanceof WorkRefusal) built_panels += error.panels;
      // A trial that passes the panel cap is stopped part-way (about 0.4 s of panelling, no scoring: 0.0005 s a panel counted, not the 0.006 s of a built one), but still spends the search's allowance.
      if (error instanceof PanelCap) built_panels += CAP_TRIAL_PANELS;
      // The changed design needs a finer bay to meet the surface tolerance: its trial is that bay (profile and weight levers only).
      if (follow && (change.profile || change.spread) && error instanceof ToleranceRemedy) {
        // The tolerance remedy was found with both panel bounds (or both bays) at that size, so the trial sets both.
        const t = run({ ...change, ...(error.bays ? { bay_m: error.m } : { max_width_m: error.m, max_length_m: error.m }) }, grace, false);
        return t && { ...t, at: error.bays ? ` with frame_set bays of ${error.m} m` : ` with max_width_m and max_length_m ${error.m}`, bound: error.m };
      }
      return null;
    }
  };
  const other = profile.id !== 'robotic-forming' && profiles.list().includes('robotic-forming') ? 'robotic-forming' : undefined;
  return { usable_width_m: usable, max_width_m: c.blocked ? undefined : spec.panels!.max_width_m, bay_m: c.blocked || !bays ? null : Math.max(bays.rib_spacing_m, bays.purlin_spacing_m),
    ...(c.blocked ? { blocked: c.blocked } : {}), net, other_profile: other, weights: rows, run, stopped: () => built_panels >= REMEDY_PANELS };
}
