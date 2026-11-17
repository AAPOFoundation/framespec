import test from 'node:test';
import assert from 'node:assert/strict';
import { call, jobsFile, workspace } from './helpers.ts';

// fs-fix20 (review s15 findings 4 and 5): a clash of two ribs at an opening's corner is named in the frame_set note and not trimmed; a form-found surface whose free edge bends too tightly is told the lever that clears it.
const FREE: [string, any][] = jobsFile.jobs.find((j: any) => j.id === 'free').steps;
const FRAME = { ...FREE[1]![1], rib_spacing_m: 3, purlin_spacing_m: 1.5 };
const GUIDE = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1], remove: ['bottom-*'] };
const SIDE = { kind: 'cage', box_m: [8, 5, 3], divisions: [4, 3, 2], remove: ['bottom-*', 'y0-1-0', 'y0-2-0'] };
const row = (card: any, id: string) => card.checks.find((c: any) => c.id === id);

test('a clash at an opening corner is named in the frame_set note and the frame is left as laid out: no rib end is shortened, member-clearance reads 0', async () => {
  const ws = workspace(); await call(ws, 'design_new', { ...FREE[0]![1], name: 'side', surface: SIDE });
  const framed = await call(ws, 'frame_set', FRAME);
  assert.equal(framed.members, 238);
  const note = framed.notes.find((n: string) => n.startsWith('Member clearance:'));
  assert.match(note, /^Member clearance: E20-21 and E21-35 at cage vertex 21 overlap beyond their joint, 13 mm at the deepest of 2 pairs; /, framed.notes.join(' | '));
  assert.doesNotMatch(framed.notes.join(' '), /stops? short|stop short/);
  await call(ws, 'panels_set', FREE[2]![1]);
  assert.equal(row(await call(ws, 'design_score', {}), 'member-clearance').score, 0);
});

test('a cage whose corners are clear carries no clearance note: the guide box keeps its 101 members and its two notes', async () => {
  const ws = workspace(); await call(ws, 'design_new', { ...FREE[0]![1], name: 'guide', surface: GUIDE });
  const framed = await call(ws, 'frame_set', FRAME);
  assert.equal(framed.members, 101);
  assert.equal(framed.notes.length, 2); assert.doesNotMatch(framed.notes.join(' '), /Member clearance/);
});

// A form-found net on two supported edges whose free edges v0 and v1 sag, below the bar for other rows as well (a 12 x 10 m net, rise 3 m, edge_q_ratio 0.8: the sagging free edge bends a panel to 0.28 m).
const NET = (edge_q_ratio: number) => ({ kind: 'formfind', plan: { size_m: [12, 10] }, grid: [12, 10], supports: { edges: ['u0', 'u1'], corners: [] }, q_ratio: [1, 1], edge_q_ratio, rise_m: 3, load_kpa: 1 });
const NET_FRAME = { rib_section: 'CHS88.9x4.0', rib_spacing_m: 1, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1 };

// The pilot-1 pavilion of pilot-fix8.test.ts (12 x 8 m on edges v0 and v1) with its free edges at edge_q_ratio 0.8: the bend radius of a panel on the free edge u1 limits the total, and the three lowest rows are others.
const PAVILION = (edge_q_ratio: number) => ({ profile: 'robotic-forming', surface: { kind: 'formfind', plan: { size_m: [12, 8] }, grid: [9, 7], supports: { edges: ['v0', 'v1'], corners: [] }, q_ratio: [1, 1.5], edge_q_ratio, rise_m: 2.5, load_kpa: 0.5 },
  frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 2, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.5, supports: 'low' }, panels: { sheet: 'AL5005-3.0-1200x2400', joint_m: 0.01, max_length_m: 2.4, max_width_m: 0.8 } });

test('the row that limits a form-found design is in the reply of the call that built it, with the lever that was re-run, though three other rows score lower', async () => {
  const ws = workspace(), made = await call(ws, 'design_new', { name: 'pavilion', spec: PAVILION(0.8) });
  assert.equal(made.score.limited_by, 'panel-bend-radius');
  const bend = made.score.worst.find((w: any) => w.id === 'panel-bend-radius');
  assert.ok(bend, JSON.stringify(made.score.worst));
  assert.doesNotMatch(bend.fix, /crown ring/); assert.ok(Buffer.byteLength(bend.fix) <= 300, bend.fix);
  assert.equal(row(await call(ws, 'design_score', {}), 'panel-bend-radius').fix, bend.fix, 'design_score names the same lever');
  const named = /along the free edge u1, a curve of the surface itself: raise edge_q_ratio from 0\.8 to ([\d.]+) in design_new \(replace true\), then frame_set and panels_set \(re-run: panel-bend-radius clears, \d+ panels\)/.exec(bend.fix);
  assert.ok(named, bend.fix);
  const fixed = await call(workspace(), 'design_new', { name: 'pavilion', spec: PAVILION(Number(named![1])) });
  assert.notEqual(fixed.score.limited_by, 'panel-bend-radius'); assert.ok(fixed.score.total > made.score.total, `${fixed.score.total} against ${made.score.total}`);
});

test('design_new, frame_set and panels_set offer design_export only to a design that is accepted', async () => {
  const ws = workspace();
  const made = await call(ws, 'design_new', { name: 'guide', spec: { profile: 'robotic-forming', surface: GUIDE, frame: FRAME, panels: { joint_m: 0.01, ...FREE[2]![1] } } });
  assert.equal(made.score.accepted, 'yes'); assert.equal(made.next, 'design_export');
  const below = await call(workspace(), 'design_new', { name: 'net', spec: { profile: 'robotic-forming', surface: NET(0.8), frame: NET_FRAME, panels: { joint_m: 0.01, sheet: 'AL5005-3.0-1500x3000' } } });
  assert.equal(below.score.accepted, 'no'); assert.equal(below.next, 'design_score');
});

// The second live pilot (12 x 8 m on edges v0 and v1, grid 24 x 16, rise 2.2 m, 1.5 kPa) framed with supports perimeter: every rib and purlin is then a supported line, no purlin rests on a rib, and purlin-2 spans 11.13 m.
const SHELL = { kind: 'formfind', plan: { size_m: [12, 8] }, grid: [24, 16], supports: { edges: ['v0', 'v1'], corners: ['u0v0', 'u1v0', 'u0v1', 'u1v1'] }, q_ratio: [1, 2.5], edge_q_ratio: 2, rise_m: 2.2, load_kpa: 1.5 };
const SHELL_FRAME = (supports: string) => ({ rib_section: 'CHS88.9x4.0', rib_spacing_m: 1.5, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1, supports });

test('a purlin that deflects because supports perimeter holds every line at its ends is told supports low, re-run, and the named frame clears the row', async () => {
  const ws = workspace(), spec = { profile: 'robotic-forming', surface: SHELL, frame: SHELL_FRAME('perimeter'), panels: { joint_m: 0.01, sheet: 'AL5005-3.0-1500x3000' } };
  const made = await call(ws, 'design_new', { name: 'shell', spec });
  const deflection = made.score.worst.find((w: any) => w.id === 'prelim-purlin-deflection');
  assert.ok(deflection, JSON.stringify(made.score.worst)); assert.equal(made.score.accepted, 'no'); assert.equal(made.next, 'design_score');
  assert.match(deflection.fix, /^purlin-\d+ deflects \d+ mm against \d+ mm \(preliminary\) over a span of [\d.]+ m: supports perimeter holds every rib and purlin at its ends, so no purlin rests on a rib; frame_set supports low \(re-run: prelim-purlin-deflection clears\); keep perimeter only where the free edges are physically supported$/, deflection.fix);
  assert.equal(row(await call(ws, 'design_score', {}), 'prelim-purlin-deflection').fix, deflection.fix, 'design_score names the same lever');
  const fixed = await call(workspace(), 'design_new', { name: 'shell', spec: { ...spec, frame: SHELL_FRAME('low') } });
  assert.equal(fixed.score.accepted, 'yes'); assert.equal(fixed.next, 'design_export');
  assert.ok(!fixed.score.worst.some((w: any) => w.id === 'prelim-purlin-deflection'), 'the row clears');
  assert.ok(fixed.score.total > made.score.total + 0.2, `${fixed.score.total} against ${made.score.total}`);
});
