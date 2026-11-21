import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { Brief } from '../../core/src/model.ts';
import { registry } from '../../core/src/design.ts';
import { createSession } from '../src/server.ts';
import { openDesign, saveDesign } from '../src/store.ts';
import { definitions, instructions } from '../src/tools/index.ts';
import { call, root, tree, workspace } from './helpers.ts';

const studio: Brief = { use: 'studio', area_m2: 40, headroom_m: 2.4, form: ['vault'],
  openings: [{ id: 'door', kind: 'door', side: 'n' }], site: { size_m: [10, 10] } };
function seed(ws: string, id: string, brief?: Brief) {
  saveDesign(ws, 'brief_set', { id, profile: 'conventional-2026',
    surface: { kind: 'extrude', arch: { span_m: 7, rise_m: 3.5 }, length_m: 6 }, ...(brief ? { brief } : {}) });
}
async function initialize(ws: string): Promise<string> {
  const reply: any = await createSession(ws)({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  return reply.result.instructions;
}

test('brief_set refuses custom, skipped and mismatched opening ids before building or planning', async t => {
  const reg = await registry();
  const build = t.mock.method(reg.get('surface').api!, 'normalise', () => { throw Error('unexpected build'); });
  const plan = t.mock.method(reg.get('brief').api!, 'plan', () => { throw Error('unexpected plan'); });
  for (const kind of ['door', 'window', 'skylight']) {
    const side = kind === 'skylight' ? 'top' : 'n';
    for (const openings of [
      [{ id: 'custom', kind, side }],
      [{ id: `${kind}-2`, kind, side }],
      [{ id: kind, kind, side }, { id: 'custom', kind, side }],
      [{ id: kind === 'door' ? 'window' : 'door', kind, side }],
    ]) {
      const ws = workspace(), before = tree(ws), index = openings.length - 1;
      await assert.rejects(call(ws, 'brief_set', { brief: { openings } }), (error: Error) => {
        assert.match(error.message, new RegExp(`^brief_set\\.brief\\.openings\\[${index}\\]\\.id:`));
        assert.ok(error.message.includes(`use ${kind} (first ${kind}), ${kind}-2 (second)`));
        return true;
      });
      assert.deepEqual(tree(ws), before);
    }
  }
  const ws = workspace(); seed(ws, 'studio', studio);
  const before = tree(ws);
  await assert.rejects(call(ws, 'brief_set', { brief: { openings: [{ id: 'entry', kind: 'door', side: 'w' }] } }),
    /brief_set\.brief\.openings\[0\]\.id:.*use door \(first door\), door-2 \(second\)/);
  assert.deepEqual(tree(ws), before);
  assert.equal(build.mock.callCount(), 0); assert.equal(plan.mock.callCount(), 0);
});

test('canonical repeated ids reach planning unchanged for all three kinds', async t => {
  const api = (await registry()).get('brief').api!;
  const plan = t.mock.method(api, 'plan', () => { throw Error('brief_set.brief: planning reached; test sentinel'); });
  for (const kind of ['door', 'window', 'skylight']) {
    const side = kind === 'skylight' ? 'top' : 'n';
    const brief = { openings: [{ id: kind, kind, side }, { id: `${kind}-2`, kind, side }] };
    await assert.rejects(call(workspace(), 'brief_set', { brief }), /planning reached/);
    assert.deepEqual(plan.mock.calls.at(-1)!.arguments[0], brief);
  }
});

test('tools/list publishes the use vocabulary, including null clearing, within unchanged budgets', async () => {
  const ws = workspace(), receive = createSession(ws);
  const listed: any = await receive({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  const schema = listed.result.tools.find((d: any) => d.name === 'brief_set').inputSchema;
  assert.deepEqual(schema.properties.brief.properties.use.enum,
    ['studio', 'room', 'workshop', 'pavilion', 'shelter', 'kiosk', 'other', null]);
  await assert.rejects(call(ws, 'brief_set', { brief: { use: 'garden studio' } }),
    /brief_set\.brief\.use:.*use studio, room, workshop, pavilion, shelter, kiosk, other/);
  assert.deepEqual(readdirSync(ws), []);
  assert.ok(Buffer.byteLength(JSON.stringify(schema)) <= 1200);
  assert.ok(Buffer.byteLength(JSON.stringify(definitions) + instructions) <= 9000);
});

test('empty and unbriefed workspaces retain exactly the original initialize instructions without writes', async () => {
  const ws = workspace();
  assert.equal(await initialize(ws), instructions); assert.deepEqual(readdirSync(ws), []);
  seed(ws, 'unbriefed'); const before = tree(ws);
  assert.equal(await initialize(ws), instructions); assert.deepEqual(tree(ws), before);
});

test('brief_set publishes the form vocabulary and refuses other words before building or planning', async t => {
  const reg = await registry();
  const build = t.mock.method(reg.get('surface').api!, 'normalise', () => { throw Error('unexpected build'); });
  const plan = t.mock.method(reg.get('brief').api!, 'plan', () => { throw Error('brief_set.brief: planning reached; test sentinel'); });
  const ws = workspace(), receive = createSession(ws);
  const listed: any = await receive({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  const schema = listed.result.tools.find((d: any) => d.name === 'brief_set').inputSchema;
  const words = ['vault', 'shell', 'dome', 'free', 'box', 'ring', 'lantern', 'low', 'tall'];
  assert.deepEqual(schema.properties.brief.properties.form.items.enum, words);
  for (const stored of [false, true]) {
    if (stored) seed(ws, 'studio', studio);
    const before = tree(ws);
    for (const form of [['rounded'], ['vault', 'arched']]) {
      await assert.rejects(call(ws, 'brief_set', { brief: { form } }), (error: Error) => {
        assert.ok(error.message.startsWith(`brief_set.brief.form[${form.length - 1}]:`));
        assert.ok(error.message.includes(`use ${words.join(', ')}`));
        return true;
      });
      assert.deepEqual(tree(ws), before);
    }
  }
  assert.equal(build.mock.callCount(), 0); assert.equal(plan.mock.callCount(), 0);
  for (const word of words) {
    const brief = { form: [word] };
    await assert.rejects(call(workspace(), 'brief_set', { brief }), /planning reached/);
    assert.deepEqual(plan.mock.calls.at(-1)!.arguments[0], brief);
  }
});

test('initialize skips an unreadable state.json and still summarizes readable designs', async () => {
  const ws = workspace(); seed(ws, 'unreadable', studio);
  const state = join(ws, 'designs/unreadable/state.json'), before = tree(ws);
  chmodSync(state, 0o000);
  try {
    assert.throws(() => readFileSync(state), { code: 'EACCES' });
    assert.equal(await initialize(ws), instructions);
    seed(ws, 'studio', studio);
    assert.equal(await initialize(ws), instructions +
      '\nStored: studio {use:studio,area_m2:40,headroom_m:2.4,form:[vault],openings:[door n],site:[10,10]}');
    assert.throws(() => readFileSync(state), { code: 'EACCES' });
  } finally { chmodSync(state, 0o600); }
  assert.equal(tree(ws)['designs/unreadable/state.json'], before['designs/unreadable/state.json']);
});

test('initialize summarizes stored briefs by name with no sequence, without building or writing', async t => {
  const build = t.mock.method((await registry()).get('surface').api!, 'normalise', () => { throw Error('unexpected build'); });
  const ws = workspace(); seed(ws, 'zulu', { use: 'room' }); seed(ws, 'alpha', studio); seed(ws, 'unbriefed');
  const before = tree(ws);
  const expected = instructions + '\nStored: alpha {use:studio,area_m2:40,headroom_m:2.4,form:[vault],openings:[door n],site:[10,10]}' +
    '\nStored: zulu {use:room}';
  assert.equal(await initialize(ws), expected); assert.equal(await initialize(ws), expected);
  assert.deepEqual(tree(ws), before); assert.equal(build.mock.callCount(), 0);
});

test('initialize truncates all stored summary lines together to at most 300 UTF-8 bytes', async () => {
  const ws = workspace();
  for (const id of ['delta', 'charlie', 'bravo', 'alpha']) seed(ws, id, studio);
  const before = tree(ws), initialized = await initialize(ws), suffix = initialized.slice(instructions.length);
  assert.ok(Buffer.byteLength(suffix) <= 300); assert.ok(suffix.endsWith('…'));
  assert.ok(suffix.startsWith('\nStored: alpha ')); assert.ok(suffix.includes('\nStored: bravo '));
  assert.equal(await initialize(ws), initialized); assert.deepEqual(tree(ws), before);
});

test('B01 setup is visible after stdio restart and door steering keeps the exact brief and id', async () => {
  const ws = workspace(); await call(ws, 'brief_set', { design: 'studio', brief: studio });
  const before = tree(ws);
  const run = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }) + '\n', encoding: 'utf8', timeout: 10000,
  });
  assert.equal(run.error, undefined); assert.equal(run.status, 0, run.stderr); assert.equal(run.stderr, '');
  assert.equal(JSON.parse(run.stdout).result.instructions, instructions +
    '\nStored: studio {use:studio,area_m2:40,headroom_m:2.4,form:[vault],openings:[door n],site:[10,10]}');
  assert.deepEqual(tree(ws), before);
  const reply = await call(ws, 'brief_set', { brief: { openings: [{ id: 'door', side: 'w' }] } });
  assert.equal(reply.id, 'studio');
  assert.deepEqual(openDesign(ws, 'brief_set').brief, { ...studio, openings: [{ id: 'door', kind: 'door', side: 'w' }] });
  assert.match(await initialize(ws), /openings:\[door w\]/);
  await call(ws, 'brief_set', { brief: { use: null } });
  assert.equal(openDesign(ws, 'brief_set').brief!.use, undefined);
});
