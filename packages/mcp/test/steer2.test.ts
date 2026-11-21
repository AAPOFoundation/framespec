import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = join(root, '.agent-work/fs-steer2');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'tests-'));
const workspace = () => mkdtempSync(join(run, 'ws-'));
const studio = { use: 'studio', area_m2: 40, headroom_m: 2.4, form: ['vault'],
  openings: [{ id: 'door', kind: 'door', side: 'n' }], site: { size_m: [10, 10] } };
const state = (ws: string) => readFileSync(join(ws, 'designs/design-1/state.json'));
const spec = (ws: string) => JSON.parse(state(ws).toString());
// Restart between calls: ownership and the brief must survive the agent's next session.
function rpc(ws: string, method: string, params?: object) {
  const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) + '\n', encoding: 'utf8', timeout: 600000,
  });
  assert.equal(child.error, undefined); assert.equal(child.status, 0, child.stderr); assert.equal(child.stderr, '');
  const reply = JSON.parse(child.stdout);
  assert.equal(reply.id, 1); assert.equal(reply.error, undefined);
  return reply.result;
}
function call(ws: string, name: string, args: object = {}, refused = false) {
  const result = rpc(ws, 'tools/call', { name, arguments: args });
  assert.equal(result.isError, refused ? true : undefined, result.content[0].text);
  return refused ? result.content[0].text : JSON.parse(result.content[0].text);
}
function set(ws: string, brief: object) {
  const reply = call(ws, 'brief_set', { brief });
  assert.equal(reply.score.accepted, 'yes'); assert.equal(reply.architecture.accepted, 'yes');
  return reply;
}

test('40 → 90 → 48 and 40 → 48 store exactly the same design as a direct 48 brief', () => {
  const steered = workspace(), direct = workspace(), fresh = workspace();
  set(steered, studio); set(steered, { area_m2: 90 });
  assert.equal(spec(steered).surface.profile.segments.length, 3);
  const before = state(steered);
  assert.match(call(steered, 'brief_set', { brief: { area_m2: 120 } }, true), /^brief_set\.brief\./);
  assert.deepEqual(state(steered), before, 'a planning refusal preserves every state byte');
  set(steered, { area_m2: 48 });
  set(direct, studio); set(direct, { area_m2: 48 });
  set(fresh, { ...studio, area_m2: 48 });
  assert.deepEqual(spec(steered), spec(direct));
  assert.deepEqual(spec(steered), spec(fresh));
  assert.deepEqual(state(steered), state(direct));
  assert.equal(spec(steered).surface.profile.segments.length, 1);
  assert.equal(spec(steered).surface.profile.segments[0].radius_m, 3.5);
});

test('height steering raises the arch 0.4 m and matches the same brief set directly', () => {
  const ws = workspace(), direct = workspace();
  const before = set(ws, studio), after = set(ws, { headroom_m: 2.8 });
  set(direct, { ...studio, headroom_m: 2.8 });
  assert.deepEqual(spec(ws), spec(direct));
  assert.ok(Math.abs(after.built.height_m - before.built.height_m - 0.4) < 1e-9);
  assert.deepEqual(after.built.plan_m, before.built.plan_m);
});

for (const tool of ['design_new', 'frame_set', 'panels_set']) test(`${tool} keeps hand-set steering and rules after restart`, () => {
  const ws = workspace(); set(ws, studio);
  const initial = spec(ws);
  const args = tool === 'design_new' ? { name: 'design-1', replace: true, keep: true,
    surface: { kind: 'extrude', arch: { span_m: 6.8, rise_m: 3.4 }, length_m: 8 } } :
    tool === 'frame_set' ? { ...initial.frame, rib_spacing_m: 2.5 } : { ...initial.panels, joint_m: 0.02 };
  call(ws, tool, args);
  const hand = spec(ws);
  set(ws, { headroom_m: 2.8 });
  const after = spec(ws);
  assert.deepEqual(after.frame, hand.frame); assert.deepEqual(after.panels, hand.panels);
  assert.equal(after.profile, hand.profile);
  assert.deepEqual(after.brief, { ...studio, headroom_m: 2.8 });
  // The existing manual path raises the old arch on legs, retaining its hand-set radius.
  assert.equal(after.surface.profile.segments.length, 3);
  assert.equal(after.surface.profile.segments[0].radius_m, undefined);
  assert.ok(Math.abs(after.surface.profile.segments[0].to[1] - 0.4) < 1e-9);
  assert.equal(after.surface.profile.segments[1].radius_m, tool === 'design_new' ? 3.4 : 3.5);
  set(ws, { area_m2: 48 });
  assert.deepEqual(spec(ws).surface.profile, after.surface.profile);
  assert.deepEqual(spec(ws).frame, hand.frame); assert.deepEqual(spec(ws).panels, hand.panels);
});

test('describe exposes the exact compact stored brief for percentage steering within the existing budget', () => {
  const ws = workspace(); set(ws, studio);
  const before = state(ws), described = call(ws, 'design_describe');
  const compact = '{use:studio,area_m2:40,headroom_m:2.4,form:[vault],openings:[door n],site:[10,10]}';
  assert.equal(described.summary.brief, compact);
  assert.ok(rpc(ws, 'initialize').instructions.endsWith(`\nStored: design-1 ${compact}`));
  assert.notEqual(described.summary.area_m2, 40, 'the skin area is a different measurement');
  assert.ok(Buffer.byteLength(JSON.stringify(described)) <= 2500);
  assert.deepEqual(state(ws), before, 'describe and initialize are read-only');
  const area = Number(/area_m2:(\d+)/.exec(described.summary.brief)![1]);
  set(ws, { area_m2: area * 1.2 });
  assert.equal(spec(ws).brief.area_m2, 48);
  assert.match(call(ws, 'design_describe').summary.brief, /area_m2:48/);
  const exported = call(ws, 'design_export', { format: 'json' });
  const doc = JSON.parse(readFileSync(join(ws, exported.files.find((f: any) => f.path.endsWith('/design.json')).path), 'utf8'));
  assert.equal(Object.hasOwn(doc.spec, 'brief_only'), false, 'ownership stays out of the portable spec');
});
