// fs-fix16: the recurring "surface and spec both given" refusal. In five of seven live pilots an agent passed surface and a spec that holds its own
// surface; the schema and the description named the rule ("surface XOR spec") but not how a spec call is shaped. The rule is unchanged: both inputs are
// still refused. What changed is the schema text an agent reads before the call and the refusal it reads after.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSession } from '../src/server.ts';
import { definitions, instructions } from '../src/tools/index.ts';
import { call, root, workspace } from './helpers.ts';

const request = (id: number, method: string, params?: any) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
const guide = readFileSync(join(root, 'docs/AGENT-GUIDE.md'), 'utf8'), reference = readFileSync(join(root, 'docs/DESIGN-DOC.md'), 'utf8');
const oneCall = JSON.parse(reference.match(/^```json\n(\{"name":"vault-one"[\s\S]*?)^```/m)![1]);
const refusal = async (promise: Promise<unknown>) => { try { await promise; } catch (error) { return (error as Error).message; } assert.fail('expected a refusal'); };

test('the design_new schema tells an agent that surface and spec are alternatives and what a spec holds', () => {
  const { description, inputSchema } = definitions.find(d => d.name === 'design_new')! as any;
  assert.match(description, /surface or spec, never both/);
  assert.match(inputSchema.properties.surface.description, /Omit if spec given/);
  assert.match(inputSchema.properties.spec.description, /Instead of surface: holds surface, frame\?, panels\?$/);
  assert.deepEqual(inputSchema.properties.spec.required, ['surface']);
  assert.ok(Buffer.byteLength(JSON.stringify(definitions) + instructions) <= 9000);
});

test('the refusal shows the corrected call, and that call builds the whole design', async () => {
  const ws = workspace(), mistaken = { ...oneCall, surface: oneCall.spec.surface };
  const message = await refusal(call(ws, 'design_new', mistaken));
  assert.equal(message, 'design_new.surface: surface and spec both given; resend {"name":"vault-one","spec":{"surface":…,"frame":…,"panels":…}} (spec carries its own surface), or pass surface alone');
  // The call it shows: the same keys, the top-level surface dropped.
  const { surface, ...corrected } = mistaken;
  const built = await call(ws, 'design_new', corrected);
  assert.equal(built.id, 'vault-one'); assert.equal(built.next, 'design_export'); assert.equal(built.score.accepted, 'yes');
  // Replace, profile and a spec id are named too, and the message stays inside the interface's 300 bytes at the longest name.
  const longest = await refusal(call(ws, 'design_new', { ...mistaken, name: 'n'.repeat(40), replace: true, profile: 'robotic-forming',
    spec: { ...mistaken.spec, id: 'q', profile: 'robotic-forming' } }));
  assert.match(longest, /resend \{"name":"n{40}","replace":…,"profile":…,"spec":\{"surface":…,"frame":…,"panels":…,"id":…,"profile":…\}\}/);
  assert.ok(Buffer.byteLength(longest) <= 300, longest);
  const differs = await refusal(call(ws, 'design_new', { ...mistaken, surface: { ...mistaken.surface, length_m: 10 } }));
  assert.match(differs, /^design_new\.surface: surface and spec both given \(they differ\); resend /);
});

test('over the stdio session the mistaken call is refused without a write, then the corrected call and the surface-alone call build', async () => {
  const receive = createSession(workspace()), mistaken = { ...oneCall, surface: oneCall.spec.surface };
  const refused: any = await receive(request(1, 'tools/call', { name: 'design_new', arguments: mistaken }));
  assert.equal(refused.result.isError, true); assert.match(refused.result.content[0].text, /both given; resend \{"name":"vault-one","spec":\{/);
  const { surface, ...corrected } = mistaken;
  const built: any = await receive(request(3, 'tools/call', { name: 'design_new', arguments: corrected }));
  assert.equal(built.result.isError, undefined, JSON.stringify(built));
  const alone: any = await receive(request(4, 'tools/call', { name: 'design_new', arguments: { name: 'vault-two', surface } }));
  assert.equal(alone.result.isError, undefined, JSON.stringify(alone));
});

test('the references document the one-call spec form and its call finishes accepted', async () => {
  assert.match(guide, /`surface` or `spec` \(surface, frame, panels inside; see DESIGN-DOC\), never both/);
  assert.match(reference, /design_new takes `surface` alone, or `spec` alone, never both/);
  const ws = workspace(), built = await call(ws, 'design_new', oneCall);
  assert.equal(built.score.accepted, 'yes'); assert.equal(built.next, 'design_export');
  const exported = await call(ws, 'design_export', { format: 'schedule' });
  assert.equal(exported.accepted, 'yes');
});

// The call-time estimate on form-found nets above 8 x 8 (fs-fix16). cpu seconds of panels_set and frame_set calls on form-found designs (14 designs: nets of 8 x 8, 10 x 10,
// 12 x 12 and 16 x 16 controls on grids of 12 to 40 cells a side, robotic-forming and conventional-2026), each divided by the load of its moment (a fixed 8 x 8 design timed first
// in the same process); table and method in .agent-work/pr-body.md. [controls, panels, moulds, panels_set s, grid, frame_set s]. Estimates before this package: 0.38 to 1.02 of
// the panels_set time (the 16 x 16 conventional pavilion read 9.4 s against 24.9 s) and 0.3 to 0.6 of the frame_set time on grids of 30 cells and more.
import { callSeconds, formfindSeconds, overBudget } from '../../core/src/budget.ts';
const timed: [number, number, number, number, [number, number], number][] = [[64, 102, 0, 7.1, [12, 12], 1.4], [100, 102, 0, 8.8, [16, 16], 2.2], [100, 178, 0, 11.6, [16, 16], 2.6],
  [144, 104, 0, 8.7, [30, 30], 5.8], [144, 313, 0, 23.5, [30, 30], 8.1], [256, 116, 0, 15.4, [40, 40], 15.7], [64, 174, 0, 10.5, [12, 12], 1.7], [100, 102, 13, 13.9, [16, 16], 2.3],
  [100, 178, 12, 15.6, [16, 16], 2.9], [144, 104, 8, 15.4, [30, 30], 6.2], [144, 172, 9, 20.3, [30, 30], 6.9], [64, 102, 16, 11.0, [12, 12], 1.6], [64, 174, 14, 13.1, [12, 12], 1.9],
  [256, 116, 9, 24.9, [40, 40], 15.5]];
test('panels_set and frame_set estimates read each form-found call timed within the margin they state, from 8 x 8 to 16 x 16 controls', () => {
  for (const [controls, panels, moulds, seconds, grid, frame] of timed) {
    const estimate = callSeconds('patch', panels, moulds, { controls, spread: 1 }), ratio = estimate / seconds;
    assert.ok(Math.abs(ratio - 1) <= 0.2, `${controls} controls, ${panels} panels, ${moulds} moulds: ${estimate.toFixed(1)} s against ${seconds} s`);
    // frame_set pays the form finding's scoring and about a second for the frame; the estimate reads 0.82 to 1.51 of it (the 40 x 40 grid on 16 x 16 controls is the high end).
    const framing = formfindSeconds(grid[0], grid[1], controls) + 1, readsAs = framing / frame;
    assert.ok(readsAs > 0.8 && readsAs < 1.55, `${controls} controls on ${grid.join(' x ')}: frame_set ${framing.toFixed(1)} s against ${frame} s`);
    // Calls that ran well inside the limit are admitted and calls that ran well past it are refused.
    if (seconds <= 20 / 1.2) assert.ok(!overBudget(estimate), `${seconds} s call refused`);
    if (seconds > 20 * 1.2) assert.ok(overBudget(estimate), `${seconds} s call admitted`);
  }
});

test('the per-panel and per-mould time grow with the net above 8 x 8 and are unchanged at or below it', () => {
  const at = (controls: number, panels: number, moulds = 0) => callSeconds('patch', panels, moulds, { controls, spread: 1 });
  assert.equal(at(16, 100), at(64, 100)); assert.equal(at(64, 100), 2 + 100 * 0.05);
  assert.equal(at(64, 100, 10), 2 + 100 * 0.05 + 10 * (0.05 + 0.002 * 64));
  assert.ok(at(100, 100) > at(64, 100) && at(256, 100) > at(144, 100));
  assert.ok(Math.abs(at(256, 100) - (2 + 100 * 0.1)) < 1e-9);
});

test('a refusal bounds its own remedy search: no more candidates are built once the allowance of panels is spent', async () => {
  const { REMEDY_PANELS, REMEDY_LIMIT_S } = await import('../../core/src/budget.ts');
  assert.ok(REMEDY_PANELS * 0.006 <= REMEDY_LIMIT_S + 0.01 && REMEDY_LIMIT_S <= 3);
  const { remedyText } = await import('../../core/src/remedy.ts');
  const run = () => null;
  const text = remedyText({ panels: 332, moulds: 41, seconds: 27 }, { usable_width_m: 1.16, max_width_m: 0.25, bay_m: null, net: { controls: 100, spread: 1 }, other_profile: undefined,
    weights: false, run, stopped: () => true });
  assert.match(text, /search stopped at its 3 s limit/);
});
