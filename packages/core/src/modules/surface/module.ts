import type { CurveApi, Surface } from './types.ts';
import { normalise } from './validate.ts';
import { point, normal, curvature, area, isoLine } from './geometry.ts';
import { summary } from './summary.ts';
export type { Surface, Extrude, Revolve, Patch, ControlPoint, Vec3, Curvature, Summary } from './types.ts';

let dependency: CurveApi | undefined;
function curve(): CurveApi {
  if (!dependency) throw new Error('surface.init: curve dependency is missing; call init(get) with a curve module');
  return dependency;
}
export const api = {
  normalise: (input: unknown) => normalise(input, curve()),
  point: (s: Surface, u: number, v: number) => point(s, u, v, curve()),
  normal: (s: Surface, u: number, v: number) => normal(s, u, v, curve()),
  curvature: (s: Surface, u: number, v: number) => curvature(s, u, v, curve()),
  area: (s: Surface) => area(s, curve()),
  isoLine: (s: Surface, dir: 'u' | 'v', t: number, samples: number) => isoLine(s, dir, t, samples, curve()),
  summary: (s: Surface) => summary(s, curve()),
};
export const probes = {
  'surface.area': ({ surface }: { surface: Surface; analytic?: unknown }) => api.area(surface),
  'surface.curvature': ({ surface, at }: { surface: Surface; at: [number, number] }) => {
    const c = api.curvature(surface, at[0], at[1]);
    return { gauss_per_m2: c.gauss_per_m2 };
  },
};

export default { id: 'surface', kind: 'surface', version: 1, requires: ['curve'],
  init(get: (id: string) => { api: CurveApi }) { dependency = get('curve').api; }, api, probes };
