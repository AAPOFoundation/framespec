import type { Brief, Document, Get } from './types.ts';
import { measure } from './measure.ts';
import { plan } from './plan.ts';
export type { Brief, Measured, Plan } from './types.ts';
let dependencies: Get;
export const api = {
  measure: (doc: Document, brief: Brief) => measure(doc, brief, dependencies),
  plan: (brief: Brief) => plan(brief, dependencies),
};
export default { id: 'massing', kind: 'design-planner', version: 1, requires: ['curve', 'surface', 'cage', 'formfind'],
  init(get: Get) { dependencies = get; }, api, probes: {} };
