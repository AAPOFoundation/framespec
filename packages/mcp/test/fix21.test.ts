import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call, jobsFile, root, workspace } from './helpers.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import { CAGE_PANEL_CEILING, CAGE_REMEDY_S, cageSeconds, overBudget } from '../../core/src/budget.ts';

// fs-fix21 (review s16 findings 3 and 4): a cage is limited by the time of the call that scores it, not by 400 panels; a refusal names a change that was built and estimated again;
// every reply that returns a cage states the size of its limit body beside the input.
const FREE: [string, any][] = jobsFile.jobs.find((j: any) => j.id === 'free').steps;
const SECTIONS = { rib_section: 'CHS88.9x4.0', purlin_section: 'CHS88.9x4.0' }, FRAME = { ...SECTIONS, rib_spacing_m: 3, purlin_spacing_m: 1.5 };
const fails = async (ws: string, tool: string, args: object) => { try { await call(ws, tool, args); } catch (error) { return (error as Error).message; } throw new Error(`${tool} did not refuse`); };
const WIDE = { kind: 'cage', box_m: [12, 8, 4], divisions: [3, 2, 2], remove: ['bottom-*'] };

test('the estimate reads the larger cages the cap of 400 kept out (timed at a load of 5 to 14, .agent-work/fix21): 0.6 to 2.0 times the call that built and scored one profile', async () => {
  const reg = await registry(), O = ['bottom-*'];
  const torus = (d: number[]) => ({ kind: 'cage', torus_m: [3.5, 1.5], divisions: d }), box = (b: number[], d: number[], remove?: string[]) => ({ kind: 'cage', box_m: b, divisions: d, ...(remove ? { remove } : {}) });
  // [name, surface, rib, purlin, seconds timed for panels_set (build and the judge's score of one profile)]
  const timed: [string, any, number, number, number][] = [['ring 8 x 2, 768 panels', torus([8, 4]), 1.4, 0.7, 7.8], ['ring 8 x 2, 1,024 panels', torus([8, 4]), 0.8, 0.4, 9.4], ['guide box, 696 panels', box([6, 4, 3], [3, 2, 1], O), 0.8, 0.4, 7.5],
    ['12 x 8 x 4, 720 panels', box([12, 8, 4], [4, 3, 2]), 2, 1, 6.9], ['12 x 8 x 4, 1,152 panels', box([12, 8, 4], [4, 3, 2]), 1.4, 0.7, 12.6], ['12 x 8 x 4, 1,536 panels', box([12, 8, 4], [4, 3, 2]), 1, 0.5, 20.6]];
  for (const [name, surface, rib, purlin, seconds] of timed) {
    const frame = { ...SECTIONS, rib_spacing_m: rib, purlin_spacing_m: purlin }, doc = buildDoc({ id: 'x', profile: 'robotic-forming', surface, frame, panels: { joint_m: 0.01, sheet: 'AL5005-3.0-1500x3000' } } as any, reg);
    const work = reg.get('cage').api!.work(doc.surface, doc.frame.members), est = cageSeconds(work, doc.panels.items.length);
    assert.ok(est / seconds > 0.6 && est / seconds < 2.0, `${name}: ${doc.panels.items.length} panels, estimated ${est.toFixed(1)} s against ${seconds} s`);
  }
});

test('a cage the cap of 400 refused is laid out now, and one past what any call can score is refused with the count and what sets it', async () => {
  const reg = await registry(), doc = buildDoc({ id: 'x', profile: 'robotic-forming', surface: WIDE, frame: FRAME, panels: { joint_m: 0.01, sheet: 'AL5005-3.0-1500x3000' } } as any, reg);
  assert.ok(doc.panels.items.length > 400 && doc.panels.items.length < CAGE_PANEL_CEILING, `${doc.panels.items.length} panels`);
  assert.ok(!overBudget(cageSeconds(reg.get('cage').api!.work(doc.surface, doc.frame.members), doc.panels.items.length, 1)), 'one scoring of it is inside the budget');
  const ws = workspace();
  await call(ws, 'design_new', { ...FREE[0]![1], name: 'wide', surface: WIDE });
  const message = await fails(ws, 'frame_set', { ...SECTIONS, rib_spacing_m: 0.4, purlin_spacing_m: 0.3 });
  const found = /layout needs at least (\d+) panels, over the 20 s call budget \(the spacings set the count; spacings alone give (\d+)\); rib_spacing_m ([\d.]+) and purlin_spacing_m ([\d.]+) \(re-run: (\d+) members, ([\d.]+) s\)/.exec(message);
  assert.ok(found, message);
  assert.ok(Number(found[1]) > CAGE_PANEL_CEILING && Number(found[2]) > Number(found[1]) && Number(found[6]) <= CAGE_REMEDY_S);
  // the remedy builds, with the members it said
  const built = await call(ws, 'frame_set', { ...SECTIONS, rib_spacing_m: Number(found[3]), purlin_spacing_m: Number(found[4]) });
  assert.equal(built.members, Number(found[5]));
});

test('a refusal that spacings cannot change says the tolerance sets the count and names no spacing', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { ...FREE[0]![1], name: 'huge', surface: { kind: 'cage', torus_m: [40, 12], divisions: [12, 12] } });
  const message = await fails(ws, 'frame_set', { ...SECTIONS, rib_spacing_m: 12, purlin_spacing_m: 6 });
  assert.match(message, /layout needs at least \d+ panels, over the 20 s call budget \(the surface tolerance sets the count; spacings alone give \d+\); /);
  assert.doesNotMatch(message.split('); ')[1] ?? '', /rib_spacing_m|increase/);
  assert.ok(!/increase/.test(message), message);
});

test('every reply that returns a cage states its limit body beside the input: a box fills box_m, a torus is smaller than torus_m draws, by factors the reply gives', async () => {
  const ws = workspace();
  const made = await call(ws, 'design_new', { ...FREE[0]![1], name: 'ring', surface: { kind: 'cage', torus_m: [3, 1], divisions: [8, 4] } });
  assert.deepEqual(made.body.asked, { torus_m: [3, 1] });
  assert.deepEqual(made.body.limit_body_m, [6.617, 6.617, 1.333]);
  assert.deepEqual([made.body.outer_diameter_m, made.body.tube_thickness_m], [6.617, 1.333]);
  assert.deepEqual(made.body.limit_over_cage, { outer_diameter: 0.827, tube_thickness: 0.667 });
  assert.match(made.body.note, /r = T \/ \(2 x tube_thickness\)/);
  const framed = await call(ws, 'frame_set', FRAME), sized = await call(ws, 'panels_set', { sheet: 'AL5005-3.0-1500x3000' }), scored = await call(ws, 'design_score', {}), described = await call(ws, 'design_describe', {});
  for (const reply of [framed, sized, scored, described]) assert.deepEqual(reply.body.limit_body_m, [6.617, 6.617, 1.333]);
  // the asked ring, 8 m across and 2 m thick, takes torus_m [3.5, 1.5] at 8 and 4 divisions
  const asked = await call(ws, 'design_new', { ...FREE[0]![1], name: 'ring-asked', surface: { kind: 'cage', torus_m: [3.5, 1.5], divisions: [8, 4] } });
  assert.deepEqual(asked.body.limit_body_m, [8.121, 8.121, 2]);
  const box = await call(ws, 'design_new', { ...FREE[0]![1], name: 'box', surface: { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1], remove: ['bottom-*'] } });
  assert.deepEqual(box.body.limit_body_m, [6, 4, 3]);
});

test('docs/RECIPES.md states the two pilot cages as they build: the ring at its asked size is accepted, the pavilion ends below the bar at member-clearance', async () => {
  const recipes = readFileSync(join(root, 'docs/RECIPES.md'), 'utf8'), SHEET = { sheet: 'AL5005-3.0-1500x3000' }, calls = async (name: string, surface: object) => {
    const ws = workspace(); await call(ws, 'design_new', { ...FREE[0]![1], name, surface }); const frame = await call(ws, 'frame_set', FRAME);
    return { frame, panels: await call(ws, 'panels_set', SHEET) };
  };
  const ring = await calls('ring', JSON.parse(recipes.match(/^### Sizing a cage[^\n]*\n[\s\S]*?```json\n([\s\S]*?)^```/m)![1]));
  assert.ok(recipes.includes(`(body ${ring.panels.body.limit_body_m[0]} x ${ring.panels.body.limit_body_m[1]} x ${ring.panels.body.limit_body_m[2]} m)`));
  assert.ok(recipes.includes(`${ring.frame.members} members, ${ring.panels.panels} panels, ${ring.panels.score.total.toFixed(4)} accepted.`) && ring.panels.score.accepted === 'yes');
  const pavilion = await calls('pavilion', { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1], remove: ['bottom-*', 'y0-1-0'] });
  assert.ok(recipes.includes(`${pavilion.frame.members} members, ${pavilion.panels.panels} panels, ${pavilion.panels.score.total.toFixed(3)} below the bar, limited by member-clearance`), 'the pavilion line');
  assert.deepEqual([pavilion.panels.score.accepted, pavilion.panels.score.limited_by], ['no', 'member-clearance']);
});
