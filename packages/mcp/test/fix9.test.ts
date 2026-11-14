// fs-fix9 (review s8 findings 2, 3, 5 and the live-pilot supports refusal), end to end through the tool handlers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call, root, workspace } from './helpers.ts';
import { definitions, instructions } from '../src/tools/index.ts';
import { CALL_LIMIT_S, formfindSeconds, gridMessage } from '../../core/src/budget.ts';

const rules = { rib_section: 'SHS75x75x4.0', rib_spacing_m: 1.2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 };
const sheet = 'AL5005-3.0-1500x3000';
const refusal = async (promise: Promise<unknown>) => { try { await promise; } catch (error) { return (error as Error).message; } assert.fail('expected a refusal'); };
const revolve = (profile: object) => ({ kind: 'revolve', profile });
const formfind = (grid: number[]) => ({ kind: 'formfind', plan: { size_m: [6, 6] }, grid, supports: { edges: ['u0', 'u1', 'v0', 'v1'], corners: [] },
  q_ratio: [1, 1], edge_q_ratio: 1, rise_m: 1, load_kpa: 1 });

test('the R 7.3 dome (10 mm off the axis) and the hemisphere split at a joint typed 4.95 (5.84 mm off) build through panels_set', async () => {
  for (const [name, profile] of [['dome-r73', { start: [4, 0], segments: [{ to: [0, 1.2], radius_m: 7.3, bulge: 'right' }] }],
    ['hemi-495', { start: [5, 0], segments: [{ to: [0.7112, 4.95], radius_m: 5, bulge: 'right' }, { to: [0, 5], radius_m: 5, bulge: 'right' }] }]] as const) {
    const ws = workspace();
    await call(ws, 'design_new', { name, surface: revolve(profile) });
    await call(ws, 'frame_set', rules);
    const panels = await call(ws, 'panels_set', { sheet });
    assert.equal(panels.status, 'frame and panels present', name);
  }
});

test('an arc 13 mm off the axis is refused at frame_set and again at panels_set, naming the offset and the centring radius, within 300 bytes', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'dome-r731', surface: revolve({ start: [4, 0], segments: [{ to: [0, 1.2], radius_m: 7.31, bulge: 'right' }] }) });
  for (const tool of ['frame_set', 'panels_set']) {
    const message = await refusal(call(ws, tool, { design: 'dome-r731', ...(tool === 'frame_set' ? rules : { sheet }) }));
    assert.ok(Buffer.byteLength(message) <= 300, message);
    assert.match(message, /\(arc 1 centre 13\.0 mm off the axis, over the 12\.5 mm limit\)/);
    assert.match(message, /set arc 1 radius_m 7\.267 to centre it, or lower the crown or end the profile at the ring$/);
  }
  // The radius the refusal names, (r^2 + h^2) / (2h) = (16 + 1.44) / 2.4, builds.
  await call(ws, 'design_new', { name: 'dome-r7267', surface: revolve({ start: [4, 0], segments: [{ to: [0, 1.2], radius_m: 7.267, bulge: 'right' }] }) });
  await call(ws, 'frame_set', { design: 'dome-r7267', ...rules });
  assert.equal((await call(ws, 'panels_set', { design: 'dome-r7267', sheet })).status, 'frame and panels present');
});

test('a closed revolve is refused at design_new with a teaching message, as a plain surface and inside a spec', async () => {
  const sphere = revolve({ start: [0, 0], segments: [{ to: [0, 10], radius_m: 5, bulge: 'right' }] });
  for (const args of [{ surface: sphere }, { spec: { surface: sphere, frame: rules } }]) {
    const message = await refusal(call(workspace(), 'design_new', args));
    assert.match(message, /^design_new\.(spec\.)?surface\.profile: both profile ends lie on the axis: a closed body, which is not supported; start the profile at the foot \(x > 0\) and end it on the axis at the top/);
    assert.ok(Buffer.byteLength(message) <= 300);
  }
});

test('a bowl and a funnel closed on the axis at the bottom are refused at design_new; the fix does not say the frame hangs, and a dome drawn from the top still builds', async () => {
  const bowl = revolve({ start: [0, 0], segments: [{ to: [5, 2], radius_m: 7.25, bulge: 'right' }] });
  const funnel = revolve({ start: [0, 0], segments: [{ to: [5, 3] }] });
  const reversedBowl = revolve({ start: [5, 2], segments: [{ to: [0, 0], radius_m: 7.25, bulge: 'left' }] });
  for (const surface of [bowl, funnel, reversedBowl]) {
    const message = await refusal(call(workspace(), 'design_new', { surface }));
    assert.match(message, /^design_new\.surface\.profile: the profile closes on the axis at its low end \(z 0 m, a bowl or funnel tip\), but only the top of a revolve may close there; give that end x > 0 for an open bottom, for example \[0\.4, 0\]/);
    assert.doesNotMatch(message, /hangs|lower the crown/);
    assert.ok(Buffer.byteLength(message) <= 300);
  }
  // Drawn from the top down, the same hemisphere is a dome and builds; so does the funnel with its tip opened.
  const ws = workspace();
  await call(ws, 'design_new', { name: 'dome-down', surface: revolve({ start: [0, 5], segments: [{ to: [5, 0], radius_m: 5, bulge: 'left' }] }) });
  await call(ws, 'frame_set', rules);
  assert.equal((await call(ws, 'panels_set', { sheet })).status, 'frame and panels present');
  await call(ws, 'design_new', { name: 'funnel-open', surface: revolve({ start: [0.4, 0], segments: [{ to: [5, 3] }] }) });
});

test('a form-found grid whose scoring is estimated over the call budget is refused at design_new at once, naming the grid', async () => {
  for (const [grid, fit] of [[[61, 61], '[50, 50]'], [[61, 40], '[59, 39]']] as const) {
    for (const wrap of [(surface: object) => ({ surface }), (surface: object) => ({ spec: { surface } })]) {
      const started = performance.now(), message = await refusal(call(workspace(), 'design_new', wrap(formfind([...grid]))));
      assert.ok(performance.now() - started < 2000, 'refused before any solving or scoring');
      assert.match(message, new RegExp(`^design_new\\.(spec\\.)?surface\\.grid: estimated call time (21|38) s exceeds the 20 s budget \\(scoring a ${grid[0]} x ${grid[1]} form-found net, ${grid[0]! * grid[1]!} cells\\); use a coarser grid such as ${fit.replace(/[[\]]/g, '\\$&')}`));
      assert.ok(Buffer.byteLength(message) <= 300);
    }
  }
  // The grid it names is inside the budget by the same estimate.
  assert.ok(formfindSeconds(50, 50) <= CALL_LIMIT_S && formfindSeconds(51, 51) > CALL_LIMIT_S);
  assert.match(gridMessage(61, 61), /about 20 s\)$/);
});

test('the form-found estimate is at or above every measured call from 576 cells up, and within 1.5 times at 1,024 cells and more', () => {
  // design_new wall seconds, fresh server per grid, Node 25.9 at a load of about 5 (fs-fix9; table in .agent-work/pr-body.md).
  const measured: [number, number, number][] = [[24, 24, 1.82], [30, 30, 3.38], [32, 32, 3.98], [40, 40, 8.33], [48, 48, 14.9], [50, 50, 18.0],
    [56, 56, 26.1], [61, 61, 36.2], [40, 24, 3.68], [24, 40, 3.78], [61, 12, 4.4], [12, 61, 4.29], [61, 20, 8.3], [61, 40, 17.8]];
  for (const [nu, nv, seconds] of measured) {
    const estimate = formfindSeconds(nu, nv);
    assert.ok(estimate >= seconds, `${nu} x ${nv}: estimate ${estimate.toFixed(1)} s below the measured ${seconds} s`);
    if (nu * nv >= 1024) assert.ok(estimate <= 1.5 * seconds, `${nu} x ${nv}: estimate ${estimate.toFixed(1)} s over 1.5 times ${seconds} s`);
  }
});

test('the supports parameter says in the contract and the guide that it applies only to patch and form-found surfaces', () => {
  const contract = JSON.stringify(definitions) + instructions;
  assert.ok(Buffer.byteLength(contract) <= 9000);
  const frame = definitions.find(d => d.name === 'frame_set')!.inputSchema as any;
  assert.match(frame.properties.supports.description, /^Patch\/formfind only; refused on extrude\/revolve\./);
  assert.match(readFileSync(join(root, 'docs/AGENT-GUIDE.md'), 'utf8'), /`supports` \(patch\/formfind only\): low default/);
});
