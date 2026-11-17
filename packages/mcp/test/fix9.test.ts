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

test('a form-found grid whose scoring is estimated over the call budget is refused at design_new, naming the grid', async () => {
  // 61 x 61: over the budget on any net, refused before any solving. 61 x 40 on two supported edges fits a 16 x 16 net: its estimate needs the net's controls (a grid brings
  // its own net since fs-fix15), so it is refused after the fit (0.1 to 4 s) and before the scoring (up to 50 s), with the controls in the message (fs-fix16).
  const pavilion = (grid: number[]) => ({ kind: 'formfind', plan: { size_m: [12, 8] }, grid, supports: { edges: ['v0', 'v1'], corners: [] }, q_ratio: [1, 1.5], rise_m: 2.5, load_kpa: 0.5 });
  for (const [grid, surface, controls] of [[[61, 61], formfind([61, 61]), false], [[61, 40], pavilion([61, 40]), true]] as const) {
    for (const wrap of [(surface: object) => ({ surface }), (surface: object) => ({ spec: { surface } })]) {
      const started = performance.now(), message = await refusal(call(workspace(), 'design_new', wrap(surface)));
      assert.ok(performance.now() - started < (controls ? CALL_LIMIT_S * 1000 : 2000), controls ? 'refused after the fit, not after scoring' : 'refused before any solving or scoring');
      const says = message.match(new RegExp(`^design_new\\.(spec\\.)?surface\\.grid: estimated call time (\\d+) s exceeds the 20 s budget \\(scoring a ${grid[0]} x ${grid[1]} form-found net, ` +
        `${grid[0]! * grid[1]!} cells${controls ? ' fitted as (\\d+) x \\3 controls' : '()()'}\\); use a coarser grid such as \\[(\\d+), (\\d+)\\] \\(about (\\d+) s\\)$`));
      assert.ok(says, message);
      // The grid it names is inside the budget by the same estimate, for the same net.
      assert.ok(formfindSeconds(Number(says![4]), Number(says![5]), controls ? Number(says![3]) ** 2 : undefined) <= CALL_LIMIT_S, message);
      assert.ok(Buffer.byteLength(message) <= 300);
    }
  }
  assert.ok(formfindSeconds(50, 50) <= CALL_LIMIT_S && formfindSeconds(61, 61) > CALL_LIMIT_S);
  assert.match(gridMessage(61, 61), /about 20 s\)$/);
});

test('the form-found estimate reads each call timed within the spread it states, from 8 x 8 to 24 x 24 controls', () => {
  // design_new and frame_set seconds: 14 from fs-fix9 (8 x 8 nets, wall, load about 5; table in .agent-work/pr-body.md) and 28 from fs-fix16 (cpu, each divided by the load of its
  // moment, a fixed 8 x 8 design timed first in the same process). [nu, nv, controls, seconds].
  const measured: [number, number, number, number][] = [[24, 24, 64, 1.82], [30, 30, 64, 3.38], [32, 32, 64, 3.98], [40, 40, 64, 8.33], [48, 48, 64, 14.9], [50, 50, 64, 18.0],
    [56, 56, 64, 26.1], [61, 61, 64, 36.2], [40, 24, 64, 3.68], [24, 40, 64, 3.78], [61, 12, 64, 4.4], [12, 61, 64, 4.29], [61, 20, 64, 8.3], [61, 40, 64, 17.8],
    [8, 8, 64, 0.6], [16, 16, 100, 1.9], [20, 20, 100, 2.8], [20, 20, 144, 4.2], [30, 30, 144, 6.8], [30, 30, 256, 13.6], [40, 40, 144, 16.8],
    [40, 40, 256, 20.9], [40, 40, 400, 52.2], [48, 48, 256, 31.4], [48, 48, 576, 76.6], [24, 40, 256, 7.5], [61, 20, 256, 17.7], [56, 56, 256, 56.3], [12, 12, 64, 0.8], [16, 16, 100, 1.5],
    [16, 16, 100, 1.5], [30, 30, 144, 6.0], [30, 30, 144, 6.0], [40, 40, 256, 13.7], [12, 12, 64, 0.8], [16, 16, 100, 1.5], [16, 16, 100, 1.5], [30, 30, 144, 5.9], [30, 30, 144, 5.5],
    [12, 12, 64, 0.7], [12, 12, 64, 0.7], [40, 40, 256, 15.9]];
  let within = 0;
  for (const [nu, nv, controls, seconds] of measured) {
    const estimate = formfindSeconds(nu, nv, controls), ratio = estimate / seconds;
    assert.ok(ratio > 0.55 && ratio < 1.7, `${nu} x ${nv} on ${controls} controls: estimate ${estimate.toFixed(1)} s against ${seconds} s`);
    if (ratio >= 0.75 && ratio <= 1.25) within++;
    // A call that finished well inside the budget is admitted and one that ran well past it is refused.
    if (seconds <= CALL_LIMIT_S / 1.7) assert.ok(estimate <= CALL_LIMIT_S, `${nu} x ${nv} on ${controls} controls admitted`);
    if (seconds > CALL_LIMIT_S * 1.7) assert.ok(estimate > CALL_LIMIT_S, `${nu} x ${nv} on ${controls} controls refused`);
  }
  assert.ok(within >= 30, `${within} of ${measured.length} within 0.75 to 1.25`);
});

test('the supports parameter says in the contract and the guide that it applies only to patch, form-found and cage surfaces', () => {
  const contract = JSON.stringify(definitions) + instructions;
  assert.ok(Buffer.byteLength(contract) <= 9000);
  const frame = definitions.find(d => d.name === 'frame_set')!.inputSchema as any;
  // D4 (fs-cage-ops) reworded the description with the same content: the five kinds are extrude, revolve, patch, formfind and cage, so "not extrude/revolve" is "patch, form-found and cage only".
  assert.match(frame.properties.supports.description, /^Not extrude\/revolve\. low: ends within 0\.05 m of the perimeter minimum \(cage: lowest node\); perimeter: boundary ends \(cage: needs an opening\)\.$/);
  assert.match(readFileSync(join(root, 'docs/AGENT-GUIDE.md'), 'utf8'), /`supports` \(patch\/formfind\/cage only\): low default/);
});
