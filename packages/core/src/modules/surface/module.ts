import type { CurveApi, Surface } from './types.ts';
import { normalise } from './validate.ts';
import { point, normal, curvature, area, isoLine } from './geometry.ts';
import { bounds, summary } from './summary.ts';
import { basis, patchJet } from './patch.ts';
import { patchCurvature } from './math.ts';
export type { Surface, Extrude, Revolve, Patch, ControlPoint, Vec3, Curvature, Summary } from './types.ts';

let dependency: CurveApi | undefined;
function curve(): CurveApi {
  if (!dependency) throw new Error('surface.init: curve dependency is missing; call init(get) with a curve module');
  return dependency;
}
// Surfaces this module has already normalised are canonical, so evaluating them again skips the
// validation (an O(control net) copy plus an area test for every single point).
const canonical = new WeakSet<object>();
function normalised(input: unknown, c: CurveApi): Surface {
  if (input !== null && typeof input === 'object' && canonical.has(input)) return input as Surface;
  const surface = normalise(input, c);
  canonical.add(surface);
  return surface;
}
function evaluate<T>(method: string, input: unknown, run: (s: Surface, c: CurveApi) => T): T {
  try {
    const c = curve();
    return run(normalised(input, c), c);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const detail = error.message.replace(/^surface\./, '').replace(new RegExp(`^${method}(?=[:.])\\.?`), '');
    throw new Error(`surface.${method}${detail.startsWith(':') ? '' : '.'}${detail}`, { cause: error });
  }
}
export const api = {
  basis, patchJet, patchCurvature,
  normalise: (input: unknown) => { const s = normalise(input, curve()); canonical.add(s); return s; },
  point: (s: unknown, u: number, v: number) => evaluate('point', s, (s, c) => point(s, u, v, c)),
  normal: (s: unknown, u: number, v: number) => evaluate('normal', s, (s, c) => normal(s, u, v, c)),
  curvature: (s: unknown, u: number, v: number) => evaluate('curvature', s, (s, c) => curvature(s, u, v, c)),
  area: (s: unknown) => evaluate('area', s, area),
  isoLine: (s: unknown, dir: 'u' | 'v', t: number, samples: number) => evaluate('isoLine', s, (s, c) => isoLine(s, dir, t, samples, c)),
  summary: (s: unknown) => evaluate('summary', s, summary),
  bounds: (s: unknown) => evaluate('bounds', s, bounds),
};
export const probes = {
  'surface.point': ({ surface, at }: { surface: Surface; at: [number, number] }) => api.point(surface, at[0], at[1]),
  'surface.normal': ({ surface, at }: { surface: Surface; at: [number, number] }) => api.normal(surface, at[0], at[1]),
  'surface.summary': ({ surface }: { surface: Surface }) => {
    const { area_m2, curvature } = api.summary(surface);
    return { area_m2, curvature };
  },
  'surface.normalise': ({ input }: { input: unknown }) => api.normalise(input),
  'surface.area': ({ surface }: { surface: Surface; analytic?: unknown }) => api.area(surface),
  'surface.curvature': ({ surface, at }: { surface: Surface; at: [number, number] }) => {
    const c = api.curvature(surface, at[0], at[1]);
    return { gauss_per_m2: c.gauss_per_m2 };
  },
};

export default { id: 'surface', kind: 'surface', version: 1, requires: ['curve'],
  init(get: (id: string) => { api: CurveApi }) { dependency = get('curve').api; }, api, probes };
