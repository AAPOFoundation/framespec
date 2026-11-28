import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareBrief } from './brief-score.mjs';
import { sameCommissionBrief } from './score-session.mjs';
const thresholds = JSON.parse(readFileSync(new URL('../thresholds.json', import.meta.url)));
for (const compare of [compareBrief, sameCommissionBrief]) {
  const ok = (stored, expected) => { const r = compare(stored, expected); return typeof r === 'boolean' ? r : r.ok; };
  test(`${compare.name}: unordered plan and diameter use the shared half-grain band`, () => {
    assert.equal(ok({ plan_m: [6.1, 3.66] }, { plan_m: [3.66, 6.1] }), true);
    assert.equal(ok({ plan_m: [6.104, 3.66] }, { plan_m: [3.66, 6.1] }), true);
    assert.equal(ok({ plan_m: [6.106, 3.66] }, { plan_m: [3.66, 6.1] }), false);
    assert.equal(ok({ diameter_m: 7.005 }, { diameter_m: 7 }), true);
    assert.equal(ok({ diameter_m: 6.994 }, { diameter_m: 7 }), false);
    assert.equal(ok({ diameter_m: 7, height_max_m: 4 }, { diameter_m: 7 }), false);
  });
}
test('label plan tolerance is read from thresholds; other lengths keep their old band', () => {
  const custom = structuredClone(thresholds); custom.checks['brief-site'].params.plan_full_m = 0.002;
  assert.equal(compareBrief({ plan_m: [6.104, 3.66] }, { plan_m: [3.66, 6.1] }, custom).ok, false);
  assert.equal(compareBrief({ height_max_m: 4.004 }, { height_max_m: 4 }).ok, false);
  assert.equal(sameCommissionBrief({ headroom_m: 2.4001 }, { headroom_m: 2.4 }), false);
});
