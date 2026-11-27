import test from 'node:test';
import assert from 'node:assert/strict';
import { call, workspace } from './helpers.ts';

// fs-fix30 (review s21 va4 and fr10, after fs-judge35): a rib of an arch that passes its deflection limit, and the purlins of a patch on its corners, are refused with a change that was built and judged
// again, and the agent that follows the reply reaches the total the reply gave. Both totals equal `node judge/check-run.mjs --suite design` on the export (read at fs-fix30: 1.000 and 0.927).
const sheet = 'AL5005-3.0-1500x3000';
const fixOf = (card: any, id: string) => card.checks.find((c: any) => c.id === id)?.fix as string | undefined;

test('a vault rib past its deflection limit: the reply names the section that was judged accepted, and following it gives that total', async () => {
  const ws = workspace(), surface = { kind: 'extrude', arch: { span_m: 10, rise_m: 5 }, length_m: 9 }, frame = { rib_section: 'SHS75x75x4.0', rib_spacing_m: 3, purlin_section: 'SHS50x50x3.0', purlin_spacing_m: 1.2 };
  await call(ws, 'design_new', { name: 'x', surface });
  await call(ws, 'frame_set', frame); await call(ws, 'panels_set', { sheet });
  const card = await call(ws, 'design_score', {});
  assert.equal(card.total, 0.7314); assert.equal(card.accepted, 'no'); assert.equal(card.limited_by, 'prelim-purlin-deflection');
  // R62 interim-margin wording; unchanged score and remedy measured in .agent-work/MEASURE.md.
  assert.match(fixOf(card, 'prelim-purlin-deflection')!, /^rib-2-1 as an arch of 10\.00 m on pinned feet: over the interim limit of 0\.89 of the allowed deflection; preliminary\. Built from the design's own inputs and judged again: frame_set rib_section RHS100x50x4\.0 in place of SHS75x75x4\.0 \(judged 0\.9998, accepted\)$/);
  await call(ws, 'frame_set', { ...frame, rib_section: 'RHS100x50x4.0' });
  const after = await call(ws, 'design_score', {});
  assert.equal(after.total, 0.9998); assert.equal(after.accepted, 'yes');
});

test('a 10 x 10 m patch on its corners: the reply names supports perimeter, judged accepted with its total, and following it gives that total', async () => {
  const ws = workspace(), surface = { kind: 'patch', size_m: [10, 10], heights_m: [[0, 1, 1, 0], [1, 3, 3, 1], [1, 3, 3, 1], [0, 1, 1, 0]] }, frame = { rib_section: 'CHS88.9x4.0', rib_spacing_m: 1.2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 };
  await call(ws, 'design_new', { name: 'fr10', profile: 'robotic-forming', surface });
  await call(ws, 'frame_set', frame); await call(ws, 'panels_set', { sheet });
  const card = await call(ws, 'design_score', {});
  assert.equal(card.total, 0.6019); assert.equal(card.accepted, 'no'); assert.equal(card.limited_by, 'prelim-purlin-deflection');
  assert.match(fixOf(card, 'prelim-purlin-deflection')!, /^purlin-5 deflects 320 mm against 40 mm \(preliminary\) as an arch of 10\.00 m with a roller end \(no thrust\)\. Built from the design's own inputs and judged again: frame_set supports perimeter \(judged 0\.9269, accepted, limited by prelim-span-depth\); keep perimeter only where those edges are physically supported$/);
  await call(ws, 'frame_set', { ...frame, supports: 'perimeter' });
  const after = await call(ws, 'design_score', {});
  assert.equal(after.total, 0.9269); assert.equal(after.accepted, 'yes');
});
