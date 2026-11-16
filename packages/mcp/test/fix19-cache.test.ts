import test from 'node:test';
import assert from 'node:assert/strict';
import { call, jobsFile, workspace } from './helpers.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import { context, scored, warm } from '../src/common.ts';
import { scoreDesign } from '../../../judge/lib/score.mjs';

// fs-fix19 (review s15 finding 1): cage calls are estimated before they are scored, refused over the budget with a change that was built again, and read the member row once.
const FREE: [string, any][] = jobsFile.jobs.find((j: any) => j.id === 'free').steps;
const FRAME = { ...FREE[1]![1], rib_spacing_m: 3, purlin_spacing_m: 1.5 };
const CLOSED = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1] }, GUIDE = { ...CLOSED, remove: ['bottom-*'] };
const SIDE = { kind: 'cage', box_m: [8, 5, 3], divisions: [4, 3, 2], remove: ['bottom-*', 'y0-1-0', 'y0-2-0'] }, ARCADE = { kind: 'cage', box_m: [20, 3, 2], divisions: [7, 1, 1], remove: ['bottom-*'] };
const fails = async (ws: string, tool: string, args: object) => { try { await call(ws, tool, args); } catch (error) { return (error as Error).message; } throw new Error(`${tool} did not refuse`); };

test('the guide recipe is not refused, its second step finds the member row held, and the card is the judge\'s own to the last byte', async () => {
  const ws = workspace(), reg = await registry();
  await call(ws, 'design_new', { ...FREE[0]![1], name: 'guide-box', surface: GUIDE });
  const framed = await call(ws, 'frame_set', FRAME);
  assert.ok(framed.members > 0);
  const spec = { id: 'guide-box', profile: 'robotic-forming', surface: GUIDE, frame: FRAME, panels: { joint_m: 0.01, ...FREE[2]![1] } } as any;
  const doc = buildDoc(spec, reg);
  assert.equal(warm(doc), true, 'frame_set read the member row for these members; the panels added by panels_set do not change them');
  assert.equal(warm(buildDoc({ ...spec, frame: { ...FRAME, rib_spacing_m: 6, purlin_spacing_m: 3 } }, reg)) && warm(buildDoc({ ...spec, surface: CLOSED }, reg)), false, 'another frame or surface reads it again');
  const shared = await scored(doc), own = await scoreDesign(doc, context('robotic-forming'));
  assert.equal(JSON.stringify(shared), JSON.stringify(own));
  const other = await scored(doc, 'conventional-2026'), ownOther = await scoreDesign(doc, context('conventional-2026'));
  assert.equal(JSON.stringify(other), JSON.stringify(ownOther));
});

