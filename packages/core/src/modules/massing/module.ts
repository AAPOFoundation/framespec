import type { Brief, Document, Get } from './types.ts';
import { measure } from './measure.ts';
import { plan } from './plan.ts';
import type { Spec } from '../../model.ts';
export type { Brief, Measured, Plan } from './types.ts';
let dependencies: Get;
const measurements = new Map<string, ReturnType<typeof measure>>();
export const api = {
  measure: (doc: Document, brief: Brief) => {
    const key = JSON.stringify([doc.surface, brief, doc.north_deg ?? doc.brief_measured?.north_deg ?? 0]);
    if (!measurements.has(key)) {
      measurements.set(key, measure(doc, brief, dependencies));
      while (measurements.size > 8) measurements.delete(measurements.keys().next().value!);
    }
    return structuredClone(measurements.get(key)!);
  },
  plan: (brief: Brief, previous?: Spec) => plan(brief, dependencies, previous),
};
export default { id: 'massing', kind: 'design-planner', version: 1, requires: ['curve', 'surface', 'cage', 'formfind'],
  init(get: Get) { dependencies = get; }, api, probes: {} };
