import type { Brief, BriefMeasured, BriefOpening, Spec } from '../../model.ts';
import { headroom } from '../../brief-defaults.ts';
import { architecture } from './architecture.ts';
import { dimension } from './units.ts';
import type { Conversions } from './units.ts';
import { planError } from '../../brief-plan.ts';

const fault = (field: string, what: string, fix: string): never => { throw new Error(`brief.${field}: ${what}; ${fix}`); };
const object = (v: any) => v !== null && typeof v === 'object' && !Array.isArray(v);
function keys(v: any, allowed: string[], path: string) {
  if (!object(v)) fault(path, 'expected an object', 'use named brief fields');
  for (const key of Object.keys(v)) if (!allowed.includes(key)) fault(`${path}.${key}`, 'unknown field', `use ${allowed.join(', ')}`);
}
function range(v: any, low: number, high: number, path: string) {
  if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v < low || v > high))
    fault(path, 'number outside the allowed range', `use ${low.toFixed(2)} to ${high.toFixed(2)}`);
}
function choice(v: any, values: string[], path: string) {
  if (v !== undefined && !values.includes(v)) fault(path, 'unknown value', `use ${values.join(', ')}`);
}
const fields = ['use', 'area_m2', 'plan_m', 'diameter_m', 'headroom_m', 'height_max_m', 'form', 'openings', 'site', 'axis', 'north_deg'];
const openingFields = ['id', 'kind', 'side', 'width_m', 'height_m', 'sill_m', 'drop'];
// Brief contract section 3, plus the pilot's "barrel vault" spelling.
const forms: Record<string, string[]> = {
  vault: ['barrel', 'barrel vault', 'barrel vaulted', 'vaulted', 'arched roof', 'quonset'],
  shell: ['curved shell', 'haunched', 'thin shell'],
  dome: ['domed', 'cupola', 'hemispherical', 'beehive'],
  free: ['free form', 'organic', 'flowing', 'sculptural', 'double curved'],
  box: ['boxy', 'cubic', 'rectilinear', 'box form'],
  ring: ['torus', 'doughnut', 'annular', 'round a courtyard'],
  lantern: ['roof lantern', 'clerestory', 'roof monitor'],
  low: ['squat', 'ground hugging'], tall: ['lofty', 'high'],
};
const set = (target: any, patch: any) => {
  for (const [k, v] of Object.entries(patch)) { if (v === null) delete target[k]; else target[k] = structuredClone(v); }
};
function validate(b: Brief, converted: Conversions): Brief {
  choice(b.use, ['studio', 'room', 'workshop', 'pavilion', 'shelter', 'kiosk', 'other'], 'use');
  range(b.area_m2, 4, 400, 'area_m2');
  if (b.plan_m !== undefined) {
    if (!Array.isArray(b.plan_m) || b.plan_m.length !== 2) fault('plan_m', 'expected two sides', 'supply [a,b] in metres');
    b.plan_m = b.plan_m.map((v, i) => dimension(v, 2, 40, `plan_m[${i}]`, converted)) as [number, number];
    if (b.plan_m[0] * b.plan_m[1] > 400) fault('plan_m', 'footprint outside 4–400 m2', 'reduce the sides');
    if (b.axis && b.plan_m[0] === b.plan_m[1]) fault('axis', 'equal sides have no long axis', 'omit axis or give unequal sides');
  }
  if (b.diameter_m !== undefined) {
    b.diameter_m = dimension(b.diameter_m, 2, 22.5, 'diameter_m', converted);
    const area = Math.PI * b.diameter_m ** 2 / 4;
    if (area < 4 || area > 400) fault('diameter_m', 'footprint outside 4–400 m2', 'give a diameter within that footprint');
  }
  if (b.headroom_m !== undefined) b.headroom_m = dimension(b.headroom_m, 1.8, 6, 'headroom_m', converted);
  if ((b.plan_m || b.diameter_m) && b.height_max_m !== undefined) {
    b.height_max_m = dimension(b.height_max_m, 0, 20, 'height_max_m', converted);
    if (b.height_max_m <= headroom(b)) fault('headroom_m', 'no clear width at the height cap',
      `use height_max_m at least ${Number((headroom(b) + 0.3).toFixed(2))} m, or lower headroom_m`);
  }
  // Unstated headroom can lower to 1.8 m; the height object must be converted before defaults read it.
  if (b.height_max_m !== undefined) b.height_max_m = dimension(b.height_max_m, Number(((b.headroom_m ?? 1.8) + 0.3).toFixed(10)), 20, 'height_max_m', converted);
  range(b.north_deg, 0, 360, 'north_deg');
  if (b.north_deg === 360) fault('north_deg', '360 is outside [0,360)', 'use 0 for north');
  choice(b.axis, ['ns', 'ew'], 'axis');
  if (b.form !== undefined) {
    if (!Array.isArray(b.form) || b.form.length > 3 || b.form.some(w => typeof w !== 'string'))
      fault('form', 'expected up to three words', 'use an array of strings');
    b.form = b.form.map(word => {
      const spelling = word.trim().toLowerCase().replace(/[-\s]+/g, ' ');
      if (spelling === 'cage' && (b.plan_m || b.diameter_m))
        fault('plan_m', 'sides not yet supported for cage', 'use vault or shell, or give area_m2');
      const canonical = Object.keys(forms).find(key => key === spelling || forms[key]!.includes(spelling));
      return canonical ?? fault('form', 'unknown form word', `use ${Object.keys(forms).join(', ')}`);
    });
    const primary = b.form.filter(w => ['vault', 'dome', 'free', 'box', 'ring'].includes(w));
    if (new Set(primary).size > 1 || b.form.includes('low') && b.form.includes('tall'))
      fault('form', 'conflicting form words', 'choose one of vault, dome, free, box, ring; choose low or tall');
  }
  if (b.site !== undefined) {
    if (!Array.isArray(b.site.size_m) || b.site.size_m.length !== 2) fault('site.size_m', 'expected two site lengths', 'supply [a,b] in metres');
    b.site.size_m = b.site.size_m.map((n, i) => dimension(n, 2, 100, `site.size_m[${i}]`, converted)) as [number, number];
    choice(b.site.long_axis, ['ns', 'ew', 'any'], 'site.long_axis');
    if (b.plan_m || b.diameter_m) {
      const [short, long] = [...(b.plan_m ?? [b.diameter_m!, b.diameter_m!])].sort((a, c) => a - c);
      const [siteShort, siteLong] = [...b.site.size_m].sort((a, c) => a - c);
      const turned = b.axis && b.site.long_axis && b.site.long_axis !== 'any' && b.axis !== b.site.long_axis;
      if (short! > siteShort! || long! > siteLong! || turned && long! > siteShort!)
        fault('site', 'stated sides cannot fit the site', 'enlarge site.size_m, change axis, or reduce the sides');
    }
  }
  if ((b.openings?.length ?? 0) > 8) fault('openings', 'more than eight openings', 'drop an opening before adding another');
  for (const o of b.openings ?? []) {
    const path = `openings[${o.id}]`;
    if (!o.kind) fault(`${path}.kind`, 'new opening needs a kind', 'supply door, window or skylight');
    choice(o.kind, ['door', 'window', 'skylight'], `${path}.kind`);
    if (!o.side) fault(`${path}.side`, 'opening needs a side', 'supply n, e, s, w or top');
    choice(o.side, ['n', 'e', 's', 'w', 'top'], `${path}.side`);
    if ((o.kind === 'skylight') !== (o.side === 'top')) fault(`${path}.side`, 'top is only for skylights', 'use top for skylight; n, e, s or w for door/window');
    if (o.width_m !== undefined) o.width_m = dimension(o.width_m, 0.5, 6, `${path}.width_m`, converted);
    if (o.height_m !== undefined) o.height_m = dimension(o.height_m, 0.5, 4, `${path}.height_m`, converted);
    if (o.sill_m !== undefined) o.sill_m = dimension(o.sill_m, 0, 3, `${path}.sill_m`, converted);
    const height = o.height_m ?? (o.kind === 'door' ? 2.1 : 1.2), sill = o.sill_m ?? (o.kind === 'window' ? 0.9 : 0);
    if (o.kind !== 'skylight' && b.height_max_m !== undefined && sill + height > b.height_max_m)
      fault(path, 'sill plus height exceeds height_max_m', 'lower the opening or raise height_max_m');
  }
  return b;
}
/** Merge only stated values; null removes a field. Generated opening ids are merge keys, not dimension defaults. */
export function merge(previous: Brief | undefined, patch: any, converted: Conversions = {}): Brief {
  keys(patch, fields, 'fields');
  const b = structuredClone(previous ?? {}) as Brief, { openings, site, ...scalars } = patch;
  if (scalars.area_m2 != null) {
    if (scalars.plan_m != null || scalars.diameter_m != null)
      fault('area_m2', 'sides and area both given', 'send the sides alone, or the area alone');
    const size = dimension(scalars.area_m2, 4, 400, 'area_m2', converted);
    if (typeof size === 'number') scalars.area_m2 = size;
    else { delete scalars.area_m2; Object.assign(scalars, size); }
  }
  if (scalars.plan_m != null && scalars.diameter_m != null) fault('plan_m', 'sides and diameter both given', 'send one plan');
  if (scalars.plan_m != null || scalars.diameter_m != null) {
    delete b.area_m2;
    if (scalars.plan_m != null) delete b.diameter_m; else delete b.plan_m;
  } else if (scalars.area_m2 != null) { delete b.plan_m; delete b.diameter_m; }
  set(b, scalars);
  if (site === null) delete b.site;
  else if (site !== undefined) {
    keys(site, ['size_m', 'long_axis'], 'site');
    const merged = { ...b.site }; set(merged, site);
    if (Object.keys(merged).length) b.site = merged as Brief['site']; else delete b.site;
  }
  if (openings === null) delete b.openings;
  else if (openings !== undefined) {
    if (!Array.isArray(openings) || openings.length > 8) fault('openings', 'expected up to eight entries', 'use an array of openings');
    const result = [...(b.openings ?? [])], seen = new Set<string>();
    for (const entry of openings) {
      keys(entry, openingFields, 'openings');
      let id = entry.id;
      if (id === undefined) {
        if (!['door', 'window', 'skylight'].includes(entry.kind)) fault('openings.kind', 'new opening needs a kind', 'supply door, window or skylight');
        id = entry.kind; let n = 2;
        while (result.some(o => o.id === id) || seen.has(id)) id = `${entry.kind}-${n++}`;
      }
      if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(id)) fault('openings.id', 'invalid opening id', 'use a lowercase name, at most 40 characters');
      if (seen.has(id)) fault(`openings[${id}]`, 'duplicate id', 'combine changes into one entry per id');
      seen.add(id);
      if (entry.drop !== undefined && typeof entry.drop !== 'boolean') fault(`openings[${id}].drop`, 'expected boolean', 'use true to remove the opening');
      const index = result.findIndex(o => o.id === id);
      if (entry.drop) { if (index >= 0) result.splice(index, 1); continue; }
      const o = { ...(index >= 0 ? result[index] : { id }) };
      const { id: _id, drop: _drop, ...changes } = entry; set(o, changes);
      if (index >= 0) result[index] = o as BriefOpening; else result.push(o as BriefOpening);
    }
    b.openings = result;
  }
  if (b.openings?.length === 0) delete b.openings;
  if (Array.isArray(b.form) && b.form.length === 0) delete b.form;
  return validate(b, converted);
}
let get: (id: string) => { api?: Record<string, any> };
function plan(b: Brief, previous?: Spec) {
  const hasForm = b.form?.some(w => ['vault', 'shell', 'dome', 'free', 'box', 'lantern', 'ring'].includes(w));
  const sides = b.openings?.filter(o => o.side !== 'top').map(o => o.side) ?? [];
  const adjacent = sides.some(s => ['n', 's'].includes(s)) && sides.some(s => ['e', 'w'].includes(s));
  const angle = { n: 0, e: 90, s: 180, w: 270, top: 0 };
  const fixed = b.north_deg !== undefined && sides.some(s => (angle[s] - b.north_deg! + 360) % 180 !== 0);
  // Unspecified form chooses a cage for adjacent entrances; never insert that choice into the user's stored words.
  const input = !hasForm && !b.diameter_m && (adjacent || fixed) ? { ...b, form: [...(b.form ?? []), 'box'] } : b;
  const prior = input !== b && previous?.brief && !previous.brief.form ? { ...previous, brief: { ...previous.brief, form: input.form } } : previous;
  try { return get('massing').api!.plan(input, prior); } catch (error) {
    const text = (error as Error).message;
    if (text.includes('use box')) throw new Error(text.replace('use box', 'use box (cage)'));
    throw error;
  }
}
/** Field reports accompany the architecture rows; use remains unscored. */
function report(b: Brief, m: BriefMeasured) {
  const rows: Record<string, object> = {}, row = (field: string, met: boolean, measured: unknown) => { rows[field] = { met, measured }; };
  if (b.use !== undefined) rows.use = { unscored: b.use };
  if (b.area_m2 !== undefined) row('area_m2', m.usable_m2 >= b.area_m2 * 0.995 && m.usable_m2 <= b.area_m2 * 1.05, m.usable_m2);
  if (b.plan_m) row('plan_m', planError(b, m) <= 0.005, m.plan_m);
  if (b.diameter_m) row('diameter_m', planError(b, m) <= 0.005, m.footprint_widths_m);
  if (b.headroom_m !== undefined) row('headroom_m', m.usable_m2 > 0, { at_m: headroom(b), usable_m2: m.usable_m2, share: m.headroom_share });
  if (b.height_max_m !== undefined) row('height_max_m', m.height_m <= b.height_max_m + 0.005, m.height_m);
  if (b.site) {
    row('site.size_m', m.site_overrun_m <= 0.005, { ...m.plan_m, overrun_m: m.site_overrun_m });
    if (b.site.long_axis) row('site.long_axis', m.site_overrun_m <= 0.005, { placement: b.site.long_axis, ...m.plan_m });
  }
  if (b.axis) row('axis', m.axis === b.axis, m.axis);
  if (b.north_deg !== undefined) row('north_deg', b.north_deg === m.north_deg, m.north_deg);
  for (const word of b.form ?? []) {
    const keys: Record<string, string[]> = { vault: ['single_curved_share', 'straight_ridge'], shell: ['single_curved_share', 'double_curved_share'],
      dome: ['rotational_fit', 'synclastic_share'], free: ['double_curved_share', 'straight_ridge', 'rotational_fit'],
      box: ['plan_fill', 'wall_share', 'flat_roof_share'], ring: ['handles', 'courtyard_m2'], lantern: ['top_share', 'lantern_drop_share'],
      low: ['height_over_sqrt_footprint'], tall: ['height_over_sqrt_footprint'] };
    if (m.form[word] === null) rows[`form.${word}`] = { unscored: word };
    else row(`form.${word}`, m.form[word] === true, Object.fromEntries((keys[word] ?? []).map(k => [k, m.form_values[k]])));
  }
  for (const o of b.openings ?? []) {
    const found = m.openings.find(x => x.id === o.id);
    const { id: _id, pass: _pass, ...measured } = found ?? {};
    const width = o.width_m ?? (o.kind === 'door' ? 0.9 : o.kind === 'window' ? 1.2 : 0.6);
    const height = o.height_m ?? (o.kind === 'door' ? 2.1 : o.kind === 'window' ? 1.2 : 0.6);
    row(`openings.${o.id}`, found?.pass === true, { ...measured,
      width_ratio: Number(((found?.clear_width_m ?? 0) / width).toFixed(3)), height_ratio: Number(((found?.clear_height_m ?? 0) / height).toFixed(3)) });
  }
  return rows;
}
export const api = { merge, plan, report, score: (doc: any) => architecture(doc, get('massing').api!.measure) };
export default { id: 'brief', kind: 'design-brief', version: 1, requires: ['massing'], init(dependency: typeof get) { get = dependency; }, api, probes: {} };
