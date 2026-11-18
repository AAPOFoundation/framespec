import test from 'node:test';
import assert from 'node:assert/strict';
import { call, jobsFile, workspace } from './helpers.ts';
import { CALL_LIMIT_S, overBudget } from '../../core/src/budget.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import { cageBudget } from '../src/common.ts';

// fs-fix19 (review s15 finding 1): cage calls are estimated before they are scored and refused over the budget with a change that was built again; fs-fix20: the estimate is refitted to the faster judge, so the three boxes of the review build.
const FREE: [string, any][] = jobsFile.jobs.find((j: any) => j.id === 'free').steps;
// Free's frame_set stands its patch on the perimeter (fs-fix30); the cage calls of the recipe omit `supports`.
const { supports: _supports, ...FREE_FRAME } = FREE[1]![1];
const FRAME = { ...FREE_FRAME, rib_spacing_m: 3, purlin_spacing_m: 1.5 };
const CLOSED = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1] }, GUIDE = { ...CLOSED, remove: ['bottom-*'] };
const SIDE = { kind: 'cage', box_m: [8, 5, 3], divisions: [4, 3, 2], remove: ['bottom-*', 'y0-1-0', 'y0-2-0'] }, ARCADE = { kind: 'cage', box_m: [20, 3, 2], divisions: [7, 1, 1], remove: ['bottom-*'] };
const fails = async (ws: string, tool: string, args: object) => { try { await call(ws, tool, args); } catch (error) { return (error as Error).message; } throw new Error(`${tool} did not refuse`); };

test('the closed box, the side-opening box and the arcade (refused at frame_set by fs-fix19) build whole inside the call limit, and design_score on each is inside it too', async () => {
  for (const [name, surface] of [['closed', CLOSED], ['side', SIDE], ['arcade', ARCADE]] as const) {
    const ws = workspace(); await call(ws, 'design_new', { ...FREE[0]![1], name, surface });
    for (const [tool, args] of [['frame_set', FRAME], ['panels_set', FREE[2]![1]], ['design_score', {}]] as [string, any][]) {
      // CPU time of this process, not wall time: the suite runs files side by side, and the budget is a figure of core time (budget.ts).
      const c0 = process.cpuUsage(), result = await call(ws, tool, args), used = process.cpuUsage(c0), cpu = (used.user + used.system) / 1e6;
      assert.ok(cpu < CALL_LIMIT_S / 2, `${name}: ${tool} took ${cpu.toFixed(1)} s of CPU`);
      if (tool === 'panels_set' && name === 'closed') assert.equal(result.score.accepted, 'yes', name);
    }
  }
});

test('the refusal path still runs when the estimate is over the budget: an estimate that reads 0.15 s a panel refuses the closed box with its figure and a change that was built and estimated again', async () => {
  const reg = await registry(), spec = { id: 'x', profile: 'robotic-forming', surface: CLOSED, frame: FRAME, panels: { joint_m: 0.01, ...FREE[2]![1] } } as any, doc = buildDoc(spec, reg);
  const perPanel = (d: any, _reg: unknown, scores: number) => d.panels.items.length * 0.15 * scores;
  assert.ok(overBudget(perPanel(doc, reg, 1)));
  let message = '';
  try { cageBudget(spec, doc, reg, { workspace: workspace(), tool: 'frame_set' }, perPanel); } catch (error) { message = (error as Error).message; }
  const figure = /^frame_set\.design: estimated call time (\d+\.\d) s exceeds the 20 s budget \((\d+) members, (\d+) panels/.exec(message);
  assert.ok(figure && overBudget(Number(figure[1])), message);
  assert.match(message, /re-run: \d+ members, \d+ panels, \d+\.\d s\)|no wider spacing or fewer divisions brings it under/, message);
  assert.ok(Buffer.byteLength(message) <= 300, message);
  // the same estimate counts both profiles under design_score: a design that fits one scoring (112 panels, 16.8 s) is refused there (33.6 s)
  const small = buildDoc({ ...spec, surface: { kind: 'cage', box_m: [4, 4, 4], divisions: [1, 1, 1], remove: ['bottom-*'] } }, reg);
  assert.equal(small.panels.items.length, 112);
  cageBudget(spec, small, reg, { workspace: workspace(), tool: 'frame_set' }, perPanel);
  assert.throws(() => cageBudget(spec, small, reg, { workspace: workspace(), tool: 'design_score' }, perPanel), /design_score\.design: estimated call time 33\.6 s/);
});
