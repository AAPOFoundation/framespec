import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import site from '../checks/architecture/brief-site.mjs';
import area from '../checks/architecture/brief-floor-area.mjs';
import { briefPlanCases, planDocument, planOracles } from '../fixtures/brief/plan-cases.mjs';
import { mutantsOf } from '../mutate.mjs';
const thresholds = JSON.parse(readFileSync(new URL('../thresholds.json', import.meta.url)));
const ctx = { params: thresholds.checks['brief-site'].params }, oracle = planOracles()[0];
test('R69 known-goods, seeded faults and independent hull-width oracles', async () => {
  const rows = await briefPlanCases();
  assert.equal(rows.length, 17);
  assert.deepEqual(rows.filter(r => !r.ok), []);
});
test('plan error is two-sided and graded only between the fixed half-grain and 0.1 m', () => {
  assert.equal(ctx.params.plan_full_m, 0.005);
  assert.equal(ctx.params.plan_zero_m, 0.1);
  for (const sign of [-1, 1]) for (const [error, expected] of [[0.004, 1], [0.005, 1], [0.0525, 0.5], [0.1, 0], [0.2, 0]]) {
    const d = planDocument({ ...oracle, shape: { sides_m: [3.66, 6.1 + sign * error] } });
    const row = site.run(d, ctx);
    assert.ok(Math.abs(row.score - expected) < 1e-12, `${sign * error}: ${row.score}`);
  }
});
test('an unstated plan contributes no part and area applicability stays unchanged', () => {
  const d = planDocument({ ...oracle, brief: { area_m2: 3.66 * 6.1 } });
  assert.equal(area.applies(d), true);
  const row = site.run(d, ctx);
  assert.equal(row.score, 1); assert.equal(Object.hasOwn(row.evidence, 'plan'), false);
  for (const brief of [{ plan_m: [3.66, 6.1] }, { diameter_m: 7 }, { plan_m: [3.66, 6.1], area_m2: 20 }]) assert.equal(area.applies({ brief }), false);
});
test('plan part has an explicit drop mutant', () => {
  const source = readFileSync(new URL('../checks/architecture/brief-site.mjs', import.meta.url), 'utf8');
  const mutants = mutantsOf(source).filter(m => m.kind === 'brief-plan-drop');
  assert.equal(mutants.length, 1);
  assert.match(mutants[0].text, /if \(false\) parts\.push\(plan\);/);
});
