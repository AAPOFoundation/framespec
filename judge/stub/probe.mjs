// STUB. Stands in for the product's probes until packages/core/src/modules/*/module.ts exist. It answers with the judge's
// own closed forms, so against it the oracle check must score 1. It is a test double for the judge, not product code.
import { closed, normaliseStub } from '../lib/oracle-methods.mjs';
export const probes = { ...closed, 'surface.normalise': i => normaliseStub(i.input) };
