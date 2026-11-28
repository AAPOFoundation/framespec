import type { Brief, Document, Get } from './types.ts';
import { headroom } from './types.ts';
import { measure } from './measure.ts';
import { plan } from './plan.ts';
import type { Spec } from '../../model.ts';
import { canonical } from '../../model.ts';
export type { Brief, Measured, Plan } from './types.ts';
let dependencies: Get;
const measurements = new Map<string, ReturnType<typeof measure>>();
export const api = {
  measure: (doc: Document, brief: Brief) => {
    // Only these inputs affect measurement; area targets and inferred form words must not force a second reading of the same skin.
    const { form = [] } = brief, north = brief.north_deg ?? doc.north_deg ?? doc.brief_measured?.north_deg ?? 0;
    const key = canonical([doc.surface, headroom(brief), brief.site, brief.openings, north, Boolean(brief.diameter_m)]);
    const held = measurements.get(key);
    if (!held || form.some(word => !Object.hasOwn(held.form, word))) {
      measurements.set(key, measure(doc, { ...brief, form: [...new Set([...Object.keys(held?.form ?? {}), ...form])] }, dependencies));
      while (measurements.size > 8) measurements.delete(measurements.keys().next().value!);
    }
    const measured = structuredClone(measurements.get(key)!);
    measured.form = Object.fromEntries(form.map(word => [word, measured.form[word]!]));
    // Disclose a ceiling-lowered default without changing existing records for stated or ordinary headroom.
    if (brief.headroom_m === undefined && headroom(brief) < headroom({ ...brief, height_max_m: undefined }))
      measured.headroom_m = headroom(brief);
    return measured;
  },
  plan: (brief: Brief, previous?: Spec) => plan(brief, dependencies, previous, (doc, brief) => api.measure(doc, brief)),
};
export default { id: 'massing', kind: 'design-planner', version: 1, requires: ['curve', 'surface', 'cage', 'formfind', 'catalog', 'profiles'],
  init(get: Get) { dependencies = get; }, api, probes: {} };
