import type { CatalogApi, Report, SurfaceApi } from './types.ts';
import { rationalise } from './plan.ts';
import type { Deps, Schedule } from './plan.ts';
import { PROVENANCE, limitsOf } from './limits.ts';
export type { Report, Unformable } from './types.ts';

let deps: Deps | undefined;
// What each rationalised schedule measured, kept by the schedule object (weakly) so a tool can report it without measuring twice.
const reports = new WeakMap<object, Report>();
function run(surface: unknown, schedule: Schedule, profile: { id: string } & Record<string, unknown>): Schedule {
  if (!deps) throw new Error('rationalise.init: dependencies are missing; call init(get) first');
  const out = rationalise(deps, { surface, schedule, profile });
  if (out.report) reports.set(out.schedule, out.report);
  return out.schedule;
}
export const api = { rationalise: run, report: (schedule: object): Report | null => reports.get(schedule) ?? null, limits: limitsOf, provenance: PROVENANCE };
export default { id: 'rationalise', kind: 'rationalise', version: 1, requires: ['catalog', 'surface'],
  init(get: (id: string) => { api?: unknown }) {
    const surface = get('surface').api as SurfaceApi, catalog = get('catalog').api as CatalogApi;
    const ok = typeof surface?.point === 'function' && typeof surface?.curvature === 'function' && typeof surface?.normalise === 'function' &&
      typeof catalog?.limit === 'function' && typeof catalog?.sheet === 'function';
    if (!ok) throw new Error('rationalise.init: surface and catalog are required');
    deps = { surface, catalog };
  }, api };
