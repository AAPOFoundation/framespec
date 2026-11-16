// The two live-pilot tasks of f9f1338 as end-to-end call sequences, with the calls that the old fixed 250000-sample budget refused.
// Call time is CPU seconds of this process (user + system), which parallel test files do not inflate the way wall time is;
// the limit is the budget's own stated call limit (src/budget.ts), measured on a machine under a load of about 6.
import test from 'node:test';
import assert from 'node:assert/strict';
import { call, workspace } from './helpers.ts';
import { CALL_LIMIT_S, CORE_LIMIT_S, panelCap } from '../../core/src/budget.ts';

async function timed(ws: string, tool: string, args: object) {
  const before = process.cpuUsage(), result = await call(ws, tool, args), used = process.cpuUsage(before);
  const cpu_s = (used.user + used.system) / 1e6;
  assert.ok(cpu_s < CALL_LIMIT_S, `${tool} ${JSON.stringify(args).slice(0, 80)} used ${cpu_s.toFixed(1)} s of CPU; the call limit is ${CALL_LIMIT_S} s`);
  return { result, cpu_s };
}
const refusal = async (promise: Promise<unknown>) => { try { await promise; } catch (error) { return (error as Error).message; } assert.fail('expected a refusal'); };

const pavilion = (grid: [number, number]) => ({ kind: 'formfind', plan: { size_m: [12, 8] }, grid, supports: { edges: ['v0', 'v1'], corners: [] },
  q_ratio: [1, 1.5], rise_m: 2.5, load_kpa: 0.5 });
const pavilionFrame = { rib_section: 'CHS88.9x4.0', rib_spacing_m: 2, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.5, supports: 'low' };
const sheet = 'AL5005-3.0-1200x2400';

test('pilot 1: design_new names which of surface and spec to keep', async () => {
  const ws = workspace(), surface = pavilion([9, 7]);
  const message = await refusal(call(ws, 'design_new', { name: 'pavilion-shell', surface, spec: { surface } }));
  // fs-fix16: the refusal shows the corrected call (the keys of the spec, the top-level surface dropped) instead of naming the rule.
  assert.equal(message, 'design_new.surface: surface and spec both given; resend {"name":"pavilion-shell","spec":{"surface":…}} (spec carries its own surface), or pass surface alone');
  assert.ok(Buffer.byteLength(message) <= 300);
});

test('pilot 1: the 12 x 8 m form-found pavilion on two long edges is accepted at the pilot\'s final bays', async () => {
  const ws = workspace(), times: Record<string, number> = {};
  const spec = { surface: pavilion([9, 7]), frame: pavilionFrame, panels: { sheet, joint_m: 0.01, max_length_m: 2.4, max_width_m: 0.8 } };
  const made = await timed(ws, 'design_new', { name: 'pavilion-shell', profile: 'robotic-forming', spec });
  times.design_new = made.cpu_s;
  assert.equal(made.result.score.accepted, 'yes');
  const exported = await timed(ws, 'design_export', { format: 'json', out: 'pavilion-shell-fab' });
  assert.equal(exported.result.accepted, 'yes');
  assert.ok(exported.result.files.length >= 1);
});

test('pilot 1: the panels_set calls at 0.5 and 0.4 m wide that the old budget refused now panel inside the call limit', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'pavilion-shell', profile: 'robotic-forming', surface: pavilion([25, 17]) });
  await call(ws, 'frame_set', { design: 'pavilion-shell', ...pavilionFrame });
  const counts: number[] = [];
  // fs-fix16: 0.4 m, not 0.3 m (276 panels on this 10 x 10 net, estimated 19.3 s, 16 to 22 s of CPU at the loads timed): the net's panels cost 0.0625 s each, so 0.3 m sits on the line.
  for (const max_width_m of [0.5, 0.4]) {
    const { result } = await timed(ws, 'panels_set', { design: 'pavilion-shell', sheet, joint_m: 0.01, max_width_m, max_length_m: 2.4 });
    assert.equal(result.status, 'frame and panels present');
    counts.push(result.panels);
    assert.ok(result.panels <= panelCap('patch'), 'inside the panel cap');
  }
  assert.ok(counts[1]! > counts[0]!, `narrower panels are more of them: ${counts.join(', ')}`);
});

test('pilot 1: panelling that truly exceeds the call limit is refused at once, with the estimate and the parameter', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'pavilion-shell', profile: 'robotic-forming', surface: pavilion([25, 17]) });
  await call(ws, 'frame_set', { design: 'pavilion-shell', ...pavilionFrame });
  const started = process.cpuUsage(), message = await refusal(call(ws, 'panels_set', { design: 'pavilion-shell', sheet, joint_m: 0.01, max_width_m: 0.2, max_length_m: 1 }));
  const used = process.cpuUsage(started);
  assert.ok((used.user + used.system) / 1e6 < CORE_LIMIT_S + 1, 'the refusal costs core time only');
  // fs-fix17 (review s13 finding 4): the refusal names a width that was re-run (fix17.test.ts builds it), never a ratio of panel areas. fs-fix18: this 10 x 10 net's panel costs 0.0625 s, not the least 0.05 s.
  assert.match(message, /^panels_set\.max_width_m: estimated call time (?:at least )?[\d.]+ s exceeds the 20 s budget \((?:at least )?[78]\d\d panels at about 0\.0625 s each when scored\); set max_width_m to [\d.]+: \d+ panels \(from (?:at least )?[78]\d\d\), 0 moulds, [\d.]+ s/);
  assert.doesNotMatch(message, /the panel area/);
  assert.ok(Buffer.byteLength(message) <= 300);
});

const shell = (grid: [number, number]) => ({ kind: 'formfind', plan: { size_m: [6, 6] }, grid, supports: { edges: [], corners: ['u0v0', 'u1v0', 'u0v1', 'u1v1'] },
  q_ratio: [1, 1], rise_m: 2, load_kpa: 1 });
const shellFrame = { rib_section: 'CHS88.9x4.0', rib_spacing_m: 1, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 0.75, supports: 'low' };

test('pilot 2: the 6 x 6 m shell on four corners panels at 0.81 x 1.22 m and at the pilot\'s 1.5 x 2.4 m, and the clash at its corners is named', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'garden-shell', profile: 'robotic-forming', surface: shell([8, 8]) });
  await call(ws, 'frame_set', { design: 'garden-shell', ...shellFrame });
  const fine = await timed(ws, 'panels_set', { design: 'garden-shell', sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01, max_width_m: 0.81, max_length_m: 1.22 });
  assert.equal(fine.result.status, 'frame and panels present');
  const { result } = await timed(ws, 'panels_set', { design: 'garden-shell', sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01, max_width_m: 1.5, max_length_m: 2.4 });
  // The pilot ended below the bar on member-clearance: the two free-edge members of each supported corner leave it about 4 degrees apart.
  assert.equal(result.score.accepted, 'no');
  assert.equal(result.score.limited_by, 'member-clearance');
  const worst = result.score.worst.find((w: { id: string }) => w.id === 'member-clearance');
  assert.match(worst.fix, /^(rib|purlin)-\d and (rib|purlin)-\d leave their joint \d degrees apart, so the tubes overlap beyond it for any section sizes; edit the form so members meet at 60 degrees or more/);
  const scored = await call(ws, 'design_score', { design: 'garden-shell' });
  assert.match(scored.checks.find((c: { id: string }) => c.id === 'member-clearance').fix, /degrees apart/);
});

test('pilot 2: supporting two edges instead of the corners clears the same frame and is accepted', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'garden-shell', profile: 'robotic-forming',
    surface: { ...shell([8, 8]), supports: { edges: ['v0', 'v1'], corners: [] }, edge_q_ratio: 2 } });
  await call(ws, 'frame_set', { design: 'garden-shell', ...shellFrame });
  const { result } = await timed(ws, 'panels_set', { design: 'garden-shell', sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01, max_width_m: 1.5, max_length_m: 2.4 });
  assert.equal(result.score.accepted, 'yes');
});

test('pilot 2: the 1063-panel call at 0.42 x 0.84 m, which scoring would take about 45 s to finish, is refused with its estimate', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'garden-shell', profile: 'robotic-forming', surface: shell([12, 12]) });
  await call(ws, 'frame_set', { design: 'garden-shell', ...shellFrame, rib_section: 'CHS114.3x4.5', rib_spacing_m: 0.5, purlin_spacing_m: 0.5 });
  const message = await refusal(call(ws, 'panels_set', { design: 'garden-shell', sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01, max_width_m: 0.42, max_length_m: 0.84 }));
  assert.match(message, /^panels_set\.max_width_m: estimated call time at least [\d.]+ s exceeds the 20 s budget \(at least \d+ panels at about 0\.05 s each when scored\); set max_width_m to [\d.]+: \d+ panels \(from at least \d+\), 0 moulds, [\d.]+ s/);
  assert.doesNotMatch(message, /the panel area/);
  assert.ok(Buffer.byteLength(message) <= 300);
});
