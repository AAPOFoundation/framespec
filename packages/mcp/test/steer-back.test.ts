import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { Brief, Spec } from '../../core/src/model.ts';
import { registry } from '../../core/src/design.ts';
import { briefBudget } from '../src/brief-budget.ts';
import { call, root } from './helpers.ts';

const scratch = join(root, '.agent-work/steer-back');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'tests-'));
const workspace = () => mkdtempSync(join(run, 'ws-'));
const studio: Brief = { use: 'studio', area_m2: 40, headroom_m: 2.4, form: ['vault'],
  openings: [{ id: 'door', kind: 'door', side: 'n' }], site: { size_m: [10, 10] } };
const stateText = (ws: string, id = 'design-1') => readFileSync(join(ws, 'designs', id, 'state.json'), 'utf8');
const state = (ws: string, id = 'design-1'): Spec => JSON.parse(stateText(ws, id));
function wire(ws: string, tool: string, args: object) {
  const input = [
    { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'steer-back', version: '1' } } },
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } },
  ];
  const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input: input.map(m => JSON.stringify(m)).join('\n') + '\n', encoding: 'utf8', timeout: 20000, maxBuffer: 1 << 20,
  });
  assert.equal(child.error, undefined, `${tool} failed its 20 s deadline: ${child.error?.message}`);
  assert.equal(child.status, 0, child.stderr); assert.equal(child.stderr, '');
  const messages = child.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(messages.map(m => m.id), [0, 1]);
  assert.equal(messages[0].result.protocolVersion, '2025-06-18');
  assert.equal(messages[1].error, undefined);
  const reply = messages[1].result, text = reply.content[0].text;
  return reply.isError ? { error: text } : { result: JSON.parse(text) };
}

await test('stdio: 40 → 90 → 48 m2 accepts within 20 s; an impossible edit preserves the saved build', t => {
  const ws = workspace();
  const accepted = (tool: string, args: object) => {
    const reply = wire(ws, tool, args);
    assert.equal(reply.error, undefined, reply.error);
    return reply.result;
  };
  const setup = accepted('brief_set', { brief: studio });
  assert.equal(setup.score.accepted, 'yes'); assert.equal(setup.architecture.accepted, 'yes');
  const grown = accepted('brief_set', { brief: { area_m2: 90 } });
  assert.equal(grown.score.accepted, 'yes'); assert.equal(grown.architecture.accepted, 'yes');
  const before = stateText(ws), rules = state(ws);
  assert.equal(rules.surface.kind, 'extrude');
  assert.ok(rules.surface.kind === 'extrude' && rules.surface.profile!.segments.length > 1);
  const refused = wire(ws, 'brief_set', { brief: { area_m2: 120 } });
  assert.match(refused.error, /cannot meet site/);
  assert.equal(stateText(ws), before, 'both failed searches must leave saved bytes unchanged');

  const start = performance.now();
  const reply = wire(ws, 'brief_set', { brief: { area_m2: 48 } });
  const seconds = (performance.now() - start) / 1000;
  t.diagnostic(`48 m2 steer: ${seconds.toFixed(3)} s including fresh server startup (20 s call budget)`);
  assert.ok(seconds < 20, `48 m2 steer took ${seconds} s`);
  assert.equal(reply.error, undefined, reply.error);
  assert.equal(reply.result.score.accepted, 'yes'); assert.equal(reply.result.architecture.accepted, 'yes');
  for (const [field, row] of Object.entries(reply.result.fields) as [string, any][])
    if (field !== 'use') assert.equal(row.met, true, field);
  const after = state(ws);
  assert.deepEqual(after.brief, { ...studio, area_m2: 48 });
  for (const key of ['profile', 'frame', 'panels'] as const) assert.deepEqual(after[key], rules[key]);
  const exported = accepted('design_export', { format: 'json' });
  const doc = JSON.parse(readFileSync(join(ws, exported.files.find((f: any) => f.path.endsWith('design.json')).path), 'utf8'));
  assert.ok(Math.abs(doc.brief_measured.usable_m2 - 48) < 0.005);
  assert.equal(doc.brief_measured.form.vault, true);
  // This specific recovery must reach the feasible fresh witness without changing the merged brief.
  accepted('brief_set', { design: 'fresh', brief: { ...studio, area_m2: 48 } });
  assert.deepEqual(after, { ...state(ws, 'fresh'), id: after.id });
});

await test('fallback retains manually set frame, panel and fabrication-profile rules', async () => {
  const ws = workspace();
  await call(ws, 'brief_set', { brief: studio });
  await call(ws, 'brief_set', { brief: { area_m2: 90 } });
  const grown = state(ws);
  await call(ws, 'frame_set', { ...grown.frame, rib_spacing_m: 2.5 });
  await call(ws, 'panels_set', { ...grown.panels, joint_m: 0.02 });
  await call(ws, 'design_new', { name: 'design-1', replace: true, spec: { ...state(ws), profile: 'robotic-forming' } });
  const before = state(ws);
  const reply = await call(ws, 'brief_set', { brief: { area_m2: 48 } });
  assert.equal(reply.architecture.accepted, 'yes');
  const after = state(ws);
  assert.deepEqual(after.brief, { ...studio, area_m2: 48 });
  for (const key of ['profile', 'frame', 'panels'] as const) assert.deepEqual(after[key], before[key]);
});

await test('recovered extrusion charges both geometry evaluations to the existing planning budget', async () => {
  const reg = await registry(), api = reg.get('massing').api!;
  const setup = api.plan(studio), large = { ...studio, area_m2: 90 }, small = { ...studio, area_m2: 48 };
  const grown = api.plan(large, { id: 'studio', ...setup, brief: studio });
  assert.equal(grown.evaluations, 1, 'accepted existing-proportion search needs no retry');
  const recovered = api.plan(small, { id: 'studio', ...grown, brief: large });
  assert.deepEqual(recovered.unmet, []);
  assert.equal(recovered.evaluations, 2);
  assert.equal(briefBudget(recovered, reg).seconds, 1, 'both half-second planning allowances are charged');
});
