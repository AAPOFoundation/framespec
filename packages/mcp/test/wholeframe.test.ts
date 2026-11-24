import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign, wholeFrameWork, withWholeFrameCache } from '../../../judge/lib/score.mjs';
import { wholeFrameSeconds } from '../../core/src/budget.ts';
import { candidateScore, exportReadings, remedyScore, samePanelInputs } from '../src/scoring.ts';
import { buildDoc, registry } from '../../core/src/design.ts';

const doc = (name: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../judge/pilot/wholeframe-fixtures/${name}.json`, import.meta.url)), 'utf8'));
const ctx = () => loadContext({ profile: 'robotic-forming' });

test('retained rows accept the connected frame while candidate screens retain the beam refusal', async () => {
  const d = doc('hbox10'), context = ctx();
  await withWholeFrameCache(async () => {
    const native = await scoreDesign(d, context, { reading: 'beam' });
    assert.equal(native.accepted, false);
    const size = wholeFrameWork(d, context);
    assert.strictEqual(wholeFrameWork(structuredClone(d), context), size, 'unchanged frames share their preparation within a call');
    const changed = structuredClone(d); changed.loads.roof_live_kpa += 1;
    assert.notStrictEqual(wholeFrameWork(changed, context), size, 'changed load is separately accounted');
    const retained = await scoreDesign(d, context);
    assert.equal(retained.accepted, true);
    const row = retained.rows.find((r: any) => r.id === 'prelim-purlin-deflection');
    assert.equal(row.evidence.reading, 'whole-frame');
    assert.match(row.fix, /connected crossings.*bolted crossing joints/);
    const record = exportReadings(d, retained);
    assert.equal(record.reading['prelim-purlin-deflection'], 'whole-frame');
    assert.equal(record.whole_frame_maximum_ratio['prelim-purlin-deflection'], row.evidence.whole_frame_maximum_ratio);
    assert.equal((await scoreDesign(d, context, { reading: 'beam' })).total, native.total);
  });
});

test('the cold retained allowance counts preparation once and gates on free DOFs times band', () => {
  assert.equal(wholeFrameSeconds({ dofs: 42234, band: 329 }), 2.03 + 0.38 * 13.894986);
  assert.equal(wholeFrameSeconds({ dofs: 22191, band: 431 }), 2.03 + 0.38 * 9.564321);
  assert.equal(wholeFrameSeconds({ dofs: 50000, band: 280 }), 2.03 + 0.38 * 14);
  assert.equal(wholeFrameSeconds({ dofs: 50001, band: 280 }), 0);
  assert.equal(wholeFrameSeconds(null), 0);
});

test('a cage section/support remedy reuses only unchanged panel readings and matches a full native score', async () => {
  const reg = await registry(), spec = doc('hbox10').spec;
  const source = buildDoc(spec, reg), made = buildDoc({ ...spec, frame: { ...spec.frame, supports: 'low', rib_section: 'CHS114.3x4.5' } }, reg);
  assert.equal(samePanelInputs(source, made), true);
  assert.deepEqual(await remedyScore(made, source, await candidateScore(source)), await scoreDesign(made, ctx(), { reading: 'beam' }));
  const changed = structuredClone(made);
  changed.panels.joint_m += 0.001;
  assert.equal(samePanelInputs(source, changed), false);
  const moved = structuredClone(made);
  moved.frame.members[0]!.start![0] += 0.01;
  assert.equal(samePanelInputs(source, moved), false);
});
