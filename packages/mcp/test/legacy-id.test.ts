import test from 'node:test';
import assert from 'node:assert/strict';
import type { Brief } from '../../core/src/model.ts';
import { openDesign } from '../src/store.ts';
import { call, document, tree, workspace } from './helpers.ts';

const studio: Brief = { use: 'studio', area_m2: 40, headroom_m: 2.4, form: ['vault'],
  openings: [{ id: 'door', kind: 'door', side: 'n' }] };
const source = workspace();
await call(source, 'brief_set', { brief: studio });
const imported = openDesign(source, 'design_new', 'design-1');
imported.brief!.openings![0]!.id = 'entrance';

async function legacy() {
  const ws = workspace();
  const reply = await call(ws, 'design_new', { name: 'design-1', spec: imported });
  assert.equal(reply.score.accepted, 'yes');
  assert.deepEqual(openDesign(ws, 'brief_set', 'design-1').brief, imported.brief);
  return ws;
}

await test('imported entrance survives an unrelated headroom edit without renaming or changing stored rules', async () => {
  const ws = await legacy(), before = openDesign(ws, 'brief_set', 'design-1');
  const reply = await call(ws, 'brief_set', { brief: { headroom_m: 2.8 } });
  assert.equal(reply.score.accepted, 'yes');
  assert.equal(reply.architecture.accepted, 'yes');
  assert.equal(reply.fields.headroom_m.met, true);
  assert.equal(reply.fields['openings.entrance'].met, true);
  const after = openDesign(ws, 'brief_set', 'design-1');
  assert.deepEqual(after.brief, { ...before.brief, headroom_m: 2.8 });
  for (const key of ['profile', 'frame', 'panels'] as const) assert.deepEqual(after[key], before[key]);
  const doc = await document(ws);
  assert.deepEqual(doc.brief, after.brief);
  assert.deepEqual(doc.brief_measured.openings.map((o: { id: string }) => o.id), ['entrance', 'unasked-s']);
  assert.equal(doc.brief_measured.openings[0].pass, true);
});

await test('an explicit imported opening id matches and updates its stored opening', async () => {
  const ws = await legacy();
  const reply = await call(ws, 'brief_set', { brief: { openings: [{ id: 'entrance', side: 's' }] } });
  assert.equal(reply.score.accepted, 'yes');
  assert.equal(reply.architecture.accepted, 'yes');
  assert.equal(reply.fields['openings.entrance'].met, true);
  const after = openDesign(ws, 'brief_set', 'design-1');
  assert.deepEqual(after.brief, { ...imported.brief, openings: [{ id: 'entrance', kind: 'door', side: 's' }] });
  const doc = await document(ws);
  assert.deepEqual(doc.brief_measured.openings.map((o: { id: string }) => o.id), ['entrance', 'unasked-n']);
  assert.equal(doc.brief_measured.openings[0].id, 'entrance');
  assert.equal(doc.brief_measured.openings[0].side, 's');
  assert.equal(doc.brief_measured.openings[0].pass, true);
});

await test('new ids still require canonical names beside an imported opening, and a canonical retry succeeds', async () => {
  const ws = await legacy(), before = tree(ws);
  await assert.rejects(call(ws, 'brief_set', { brief: { openings: [{ id: 'side-entry', kind: 'door', side: 's' }] } }),
    /brief_set\.brief\.openings\[0\]\.id: noncanonical opening id; use door \(first door\), door-2 \(second\), door-3 \(third\)/);
  assert.deepEqual(tree(ws), before);
  const door = { id: 'door', kind: 'door', side: 's' };
  const reply = await call(ws, 'brief_set', { brief: { openings: [door] } });
  assert.equal(reply.score.accepted, 'yes');
  assert.equal(reply.architecture.accepted, 'yes');
  assert.equal(reply.fields['openings.entrance'].met, true);
  assert.equal(reply.fields['openings.door'].met, true);
  assert.deepEqual(openDesign(ws, 'brief_set', 'design-1').brief,
    { ...imported.brief, openings: [...imported.brief!.openings!, door] });
});
