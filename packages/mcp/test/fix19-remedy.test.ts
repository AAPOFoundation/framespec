import test from 'node:test';
import assert from 'node:assert/strict';
import { call, jobsFile, workspace } from './helpers.ts';
import { CALL_LIMIT_S, overBudget } from '../../core/src/budget.ts';

// fs-fix19 (review s15 finding 1): cage calls are estimated before they are scored, refused over the budget with a change that was built again, and read the member row once.
const FREE: [string, any][] = jobsFile.jobs.find((j: any) => j.id === 'free').steps;
const FRAME = { ...FREE[1]![1], rib_spacing_m: 3, purlin_spacing_m: 1.5 };
const CLOSED = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1] }, GUIDE = { ...CLOSED, remove: ['bottom-*'] };
const SIDE = { kind: 'cage', box_m: [8, 5, 3], divisions: [4, 3, 2], remove: ['bottom-*', 'y0-1-0', 'y0-2-0'] }, ARCADE = { kind: 'cage', box_m: [20, 3, 2], divisions: [7, 1, 1], remove: ['bottom-*'] };
const fails = async (ws: string, tool: string, args: object) => { try { await call(ws, tool, args); } catch (error) { return (error as Error).message; } throw new Error(`${tool} did not refuse`); };

test('the closed box, the side-opening box and the arcade are refused at frame_set before any scoring, with the estimate and a change that builds inside the budget', async () => {
  for (const [name, surface] of [['closed', CLOSED], ['side', SIDE], ['arcade', ARCADE]] as const) {
    const ws = workspace(); await call(ws, 'design_new', { ...FREE[0]![1], name, surface });
    const started = performance.now(), message = await fails(ws, 'frame_set', FRAME);
    assert.ok(performance.now() - started < 8000, `${name}: the refusal (with its remedy search) is core time only`);
    const figure = /^frame_set\.design: estimated call time (\d+\.\d) s exceeds the 20 s budget \((\d+) members/.exec(message);
    assert.ok(figure && overBudget(Number(figure[1])), `${name}: ${message}`);
    assert.ok(Buffer.byteLength(message) <= 300, message);
    // the change named was built and estimated again; apply it and run the whole flow inside the call limit
    const named = /start again with (?:box_m \[([\d., ]+)\])?(?: and divisions \[([\d, ]+)\])?(?: and )?(?:remove (\[[^\]]*\]))?[ (]/.exec(message);
    assert.ok(named && (named[1] || named[3]), `${name} names a change: ${message}`);
    const changed: any = { ...surface };
    if (named[1]) changed.box_m = named[1].split(',').map(Number); if (named[2]) changed.divisions = named[2].split(',').map(Number); if (named[3]) changed.remove = JSON.parse(named[3]);
    const again = workspace(); await call(again, 'design_new', { ...FREE[0]![1], name: `${name}-remedy`, surface: changed });
    for (const [tool, args] of [['frame_set', FRAME], ['panels_set', FREE[2]![1]]] as [string, any][]) {
      // CPU time of this process, not wall time: the suite runs files side by side, and the budget is a figure of core time (budget.ts).
      const c0 = process.cpuUsage(), result = await call(again, tool, args), used = process.cpuUsage(c0), cpu = (used.user + used.system) / 1e6;
      assert.ok(cpu < CALL_LIMIT_S, `${name}: ${tool} of the named change took ${cpu.toFixed(1)} s of CPU`);
      if (tool === 'panels_set') assert.equal(result.score.accepted, 'yes', name);
    }
  }
});

