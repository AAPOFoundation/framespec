import test from 'node:test';
import assert from 'node:assert/strict';
import { call, jobsFile, workspace } from './helpers.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import { CALL_LIMIT_S, cageSeconds, overBudget } from '../../core/src/budget.ts';

// fs-fix19 (review s15 finding 1): cage calls are estimated before they are scored, refused over the budget with a change that was built again, and read the member row once.
const FREE: [string, any][] = jobsFile.jobs.find((j: any) => j.id === 'free').steps;
const FRAME = { ...FREE[1]![1], rib_spacing_m: 3, purlin_spacing_m: 1.5 };
const CLOSED = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1] }, GUIDE = { ...CLOSED, remove: ['bottom-*'] };
const SIDE = { kind: 'cage', box_m: [8, 5, 3], divisions: [4, 3, 2], remove: ['bottom-*', 'y0-1-0', 'y0-2-0'] }, ARCADE = { kind: 'cage', box_m: [20, 3, 2], divisions: [7, 1, 1], remove: ['bottom-*'] };
const fails = async (ws: string, tool: string, args: object) => { try { await call(ws, tool, args); } catch (error) { return (error as Error).message; } throw new Error(`${tool} did not refuse`); };

test('the estimate: no timed call over 20 s is estimated at or under 20 s, the guide box and the torus are inside the budget, and cages whose corner edges are equal cost next to nothing', async () => {
  const reg = await registry(), O = ['bottom-*'];
  const box = (b: number[], d: number[], remove?: string[]) => ({ kind: 'cage', box_m: b, divisions: d, ...(remove ? { remove } : {}) });
  // [name, surface, rib, purlin, seconds timed for the whole call (member row + other rows), 15 and 16 Nov 2026, one 10-core Mac at a load of 5 to 9; .agent-work/fix19/v/fit-data*.jsonl]
  const timed: [string, any, number, number, number][] = [['closed', CLOSED, 3, 1.5, 28.7], ['closed 7 x 4 x 3', box([7, 4, 3], [3, 2, 1]), 3, 1.5, 38.5], ['side opening', SIDE, 3, 1.5, 58.2], ['arcade 20 m', ARCADE, 3, 1.5, 68.5],
    ['guide box', GUIDE, 3, 1.5, 15.4], ['closed at 2 / 1 m', CLOSED, 2, 1, 41.1], ['open 10 x 6 x 3', box([10, 6, 3], [3, 2, 1], O), 2, 1.5, 43.6], ['open 8 x 5 x 3', box([8, 5, 3], [4, 3, 2], O), 3, 1.5, 22.2],
    ['open 8 x 6 x 4', box([8, 6, 4], [3, 2, 2], O), 3, 1.5, 39.6], ['torus 4 / 1', { kind: 'cage', torus_m: [4, 1], divisions: [6, 4] }, 3, 1.5, 10.3], ['cube 4 open', box([4, 4, 4], [1, 1, 1], O), 3, 1.5, 6.3],
    ['cube 4', box([4, 4, 4], [2, 2, 2]), 3, 1.5, 6.6], ['cube 3', box([3, 3, 3], [3, 3, 3]), 1.5, 1.5, 3.3], ['equal edges 6 x 4 x 2', box([6, 4, 2], [3, 2, 1]), 3, 1.5, 2.9], ['equal edges 8 x 4 x 2', box([8, 4, 2], [4, 2, 1]), 3, 1.5, 7.4],
    ['arcade 12 m', box([12, 3, 2], [5, 1, 1], O), 3, 1.5, 52.8]];
  for (const [name, surface, rib, purlin, seconds] of timed) {
    const frame = { rib_section: 'CHS88.9x4.0', rib_spacing_m: rib, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: rib === 0 ? 0 : purlin };
    const doc = buildDoc({ id: 'x', profile: 'robotic-forming', surface, frame, panels: { joint_m: 0.01, sheet: 'AL5005-3.0-1500x3000' } } as any, reg), framed = buildDoc({ id: 'x', profile: 'robotic-forming', surface, frame } as any, reg);
    const work = (d: any) => reg.get('cage').api!.work(d.surface, d.frame.members), full = cageSeconds(work(doc), doc.panels.items.length), frameStage = cageSeconds(work(framed), 0);
    if (seconds > CALL_LIMIT_S) assert.ok(overBudget(full) && overBudget(frameStage), `${name}: timed ${seconds} s, estimated ${full.toFixed(1)} s with panels and ${frameStage.toFixed(1)} s framed`);
    if (name === 'guide box' || name.startsWith('torus')) assert.ok(!overBudget(full), `${name}: ${full.toFixed(1)} s`);
    if (name.startsWith('equal edges')) assert.ok(full < 10 && work(doc).face === 0 && work(doc).face2 === 0, `${name}: ${full.toFixed(1)} s`);
    assert.ok(full / seconds < 2.4 && full / seconds > 0.4, `${name}: estimate ${full.toFixed(1)} s against ${seconds} s`);
  }
});

test('a panel-count refusal names the count the layout settles at and the layout it is for, the same at every spacing the tolerance governs', async () => {
  const ws = workspace(), OPEN_TORUS = { kind: 'cage', torus_m: [5, 1.5], divisions: [8, 4], remove: ['ring-0-*'] };
  await call(ws, 'design_new', { ...FREE[0]![1], name: 'open-torus', surface: OPEN_TORUS });
  const counts = new Set<string>();
  for (const [rib, purlin] of [[3, 1.5], [6, 3], [12, 6]]) {
    const message = await fails(ws, 'frame_set', { ...FRAME, rib_spacing_m: rib, purlin_spacing_m: purlin });
    const found = /call for (\d+) panels, over the limit of 400 that can be scored in one call \(ribs ([\d.]+) m, purlins ([\d.]+) m\)/.exec(message);
    assert.ok(found, message); assert.deepEqual([Number(found[2]), Number(found[3])], [rib, purlin]); counts.add(found[1]!);
  }
  assert.deepEqual([...counts], ['504'], 'the tolerance governs these three spacings, so one count');
  const bays = await fails(ws, 'panels_set', FREE[2]![1]);
  assert.match(bays, /call for \d+ panels, over the limit of 400 that can be scored in one call \(bays of 1\.46 m\)/, 'a panels_set with no frame lays the sheet\'s own bays and says so');
});
