import test from 'node:test';
import assert from 'node:assert/strict';
import { call, jobsFile, workspace } from './helpers.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import { loadContext, runCheck } from '../../../judge/lib/api.mjs';
import { designChecks } from '../../../judge/lib/score.mjs';

// fs-fix20 (review s15 findings 4 and 5): ribs that meet at an opening's corner stop at the distance where their tubes clear; a form-found surface whose free edge bends too tightly is told the lever that clears it.
const FREE: [string, any][] = jobsFile.jobs.find((j: any) => j.id === 'free').steps;
const FRAME = { ...FREE[1]![1], rib_spacing_m: 3, purlin_spacing_m: 1.5 };
const GUIDE = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1], remove: ['bottom-*'] };
const SIDE = { kind: 'cage', box_m: [8, 5, 3], divisions: [4, 3, 2], remove: ['bottom-*', 'y0-1-0', 'y0-2-0'] };
const row = (card: any, id: string) => card.checks.find((c: any) => c.id === id);

test('the side-opening box lays no two ribs into each other: member-clearance reads 1, the ribs stopped short say so, and the connection, support and skin rows keep their readings', async () => {
  const ws = workspace(); await call(ws, 'design_new', { ...FREE[0]![1], name: 'side', surface: SIDE });
  const framed = await call(ws, 'frame_set', FRAME);
  assert.match(framed.notes.join(' '), /\d+ rib ends? stops? up to \d+ mm short of a cage vertex where the tubes would overlap beyond the joint/);
  assert.equal(framed.members, 238, 'trimming shortens ribs, it adds and removes none');
  await call(ws, 'panels_set', FREE[2]![1]);
  const card = await call(ws, 'design_score', {});
  // the row that was 0 (two ribs 13 mm into each other at the opening corner, review s15 finding 4); the rows a trimmed end could disturb are read too
  for (const id of ['member-clearance', 'connections-listed', 'load-path', 'panel-support', 'member-on-skin', 'member-claims', 'member-overlap', 'member-stock-length']) {
    const found = row(card, id); assert.ok(found, id); assert.equal(found.score, 1, `${id} reads ${found.score}`);
  }
});

test('a cage whose corners are clear has no rib stopped short: the guide box keeps its 101 members and no trim note', async () => {
  const ws = workspace(); await call(ws, 'design_new', { ...FREE[0]![1], name: 'guide', surface: GUIDE });
  const framed = await call(ws, 'frame_set', FRAME);
  assert.equal(framed.members, 101);
  assert.doesNotMatch(framed.notes.join(' '), /rib ends? stops?/);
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

test('a rib stopped short of a vertex that is also spliced for the stock length is cut at the same cells, and the judge reads the frame as it reads the unspliced one', async () => {
  const reg = await registry(), framing = reg.get('framing').api!, rules = { ...FRAME, rib_spacing_m: 3, purlin_spacing_m: 1.5 };
  const doc = buildDoc({ id: 'x', profile: 'robotic-forming', surface: SIDE, frame: rules } as any, reg), ctx = loadContext({ profile: 'robotic-forming' });
  const rows = async (stock_m: number) => {
    const frame = framing.frame(doc.surface as any, rules, { stock_length_m: stock_m, profile: reg.get('profiles').api!.get('robotic-forming') });
    const spliced = { ...doc, frame: { ...doc.frame, members: frame.members, supports: frame.supports, layout: frame.layout, counts: frame.counts }, connections: frame.connections };
    const read: Record<string, number> = {};
    for (const check of await designChecks()) if (['member-clearance', 'member-stock-length', 'connections-listed', 'load-path', 'member-on-skin', 'member-claims', 'member-overlap'].includes(check.id)) read[check.id] = (await runCheck(check, spliced, ctx)).score;
    return { read, ids: frame.members.map(m => m.id) };
  };
  const whole = await rows(12), cut = await rows(1.6);
  assert.ok(whole.ids.includes('E20-21') && cut.ids.includes('E20-21-s1') && cut.ids.includes('E20-21-s2') && cut.ids.includes('E21-35-s1'), 'the ribs stopped short are split at 1.6 m');
  for (const [name, read] of [['whole', whole.read], ['spliced', cut.read]] as const) for (const [id, score] of Object.entries(read)) assert.equal(score, 1, `${name}: ${id} reads ${score}`);
});
