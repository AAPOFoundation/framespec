import test from 'node:test';
import assert from 'node:assert/strict';
import { briefFault } from '../lib/brief.mjs';
for (const brief of [{ plan_m: [2, 2] }, { plan_m: [40, 10] }, { plan_m: [6.1, 3.66], axis: 'ns' }, { diameter_m: 7 }, { diameter_m: 22.5 }, { area_m2: 400 }]) {
  test(`stored brief accepts ${JSON.stringify(brief)}`, () => assert.equal(briefFault(brief), null));
}
for (const brief of [{ plan_m: [1.99, 4] }, { plan_m: [40.01, 4] }, { plan_m: [21, 20] }, { plan_m: [3] }, { plan_m: [3, 4, 5] }, { plan_m: ['3', 4] }, { diameter_m: 2 }, { diameter_m: 22.51 }, { plan_m: [4, 4], axis: 'ew' }]) {
  test(`stored brief refuses ${JSON.stringify(brief)}`, () => assert.notEqual(briefFault(brief), null));
}
for (const brief of [{ area_m2: 20, plan_m: [4, 5] }, { area_m2: 20, diameter_m: 7 }, { plan_m: [4, 5], diameter_m: 7 }]) {
  test(`stored size fields are exclusive ${JSON.stringify(brief)}`, () => assert.equal(briefFault(brief), 'brief.plan_m: sides and area both stored'));
}
