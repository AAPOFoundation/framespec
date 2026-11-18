import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call, document, jobsFile, root, workspace } from './helpers.ts';

// fs-cage-skin through the tools: the cage recipe (docs/RECIPES.md, beside the guide) is replayed as written, a closed torus follows the same calls, and both export in every format.
const guide = readFileSync(join(root, 'docs/RECIPES.md'), 'utf8');
const SURFACE = JSON.parse(guide.match(/^### Cage:[^\n]*\n```json\n([\s\S]*?)^```/m)![1]);
const GUIDE_TOTALS = guide.match(/^### Cage:[\s\S]*?^Totals: (.+)\.$/m)![1].split(', ').map(Number);
const FREE: [string, any][] = jobsFile.jobs.find((j: any) => j.id === 'free').steps, TORUS = { kind: 'cage', torus_m: [4, 1], divisions: [6, 4] };
const fails = async (ws: string, tool: string, args: object) => { try { await call(ws, tool, args); } catch (error) { return (error as Error).message; } throw new Error(`${tool} did not refuse`); };
const FORMATS = ['json', 'schedule', 'dxf', 'svg'];
const read = (ws: string, file: { path: string }) => readFileSync(join(ws, file.path), 'utf8');
// Free's frame_set stands its patch on the perimeter (fs-fix30); a cage takes no `supports` there, so the recipe's cage calls omit it.
const cageFrame = ({ supports, ...rest }: any) => rest;
/** Free's five calls with a cage in place of its surface and the guide's spacings (the recipe states ribs 3 m and purlins 1.5 m). */
async function flow(surface: object, name: string) {
  const ws = workspace(), results: any[] = [];
  for (const [tool, args] of FREE) {
    const given = tool === 'design_new' ? { ...args, name, surface } : tool === 'frame_set' ? { ...cageFrame(args), rib_spacing_m: 3, purlin_spacing_m: 1.5 } : args;
    results.push(await call(ws, tool, given));
  }
  return { ws, results };
}
const once = <T>(run: () => Promise<T>) => { let value: Promise<T> | undefined; return () => (value ??= run()); };
const guideBox = once(() => flow(SURFACE, 'guide-box')), torus = once(() => flow(TORUS, 'ring'));

test('the guide recipe: design_new reports a stage score only, then every later call is accepted under robotic-forming at the totals the guide prints', async () => {
  const { results } = await guideBox(), [made, frame, panels, score, exported] = results;
  assert.equal(made.score.stage_score !== undefined, true); assert.equal(made.score.accepted, undefined); assert.equal(made.next, 'frame_set');
  assert.deepEqual([frame, panels, score, exported].map(r => Number((r.score ?? r).total.toFixed(4))), GUIDE_TOTALS);
  assert.deepEqual([frame.score.accepted, panels.score.accepted, score.accepted, exported.accepted], ['no', 'yes', 'yes', 'yes']);
  assert.equal(score.profile, 'robotic-forming'); assert.equal(score.limited_by, null);
  assert.equal(score.profiles['conventional-2026'].accepted, 'no'); assert.equal(score.profiles['conventional-2026'].limited_by, 'member-shape-allowed');
  const counts = guide.match(/^### Cage:[\s\S]*?^Frame: (.+)$/m)![1];
  assert.equal(counts, `${frame.members} members, ${frame.unique_types} types, ${frame.mass_kg.toFixed(2)} kg. Panels: ${panels.panels}, ${panels.unique_types} types. conventional-2026: ${score.profiles['conventional-2026'].total}, not accepted (member-shape-allowed).`);
  assert.ok(frame.members > 0 && panels.panels > 0); assert.deepEqual(panels.measurements.openings, 1);
});

test('the guide recipe exports every format, and no export says surface only', async () => {
  const { ws } = await guideBox();
  for (const format of FORMATS) {
    const exported = await call(ws, 'design_export', { format });
    assert.equal(exported.accepted, 'yes', format); assert.ok(exported.files.length >= 1 && exported.files.every((f: any) => f.bytes > 0), format);
    assert.doesNotMatch(JSON.stringify(exported), /surface only|run frame_set/, format);
  }
  const doc = await document(ws), schedule = await call(ws, 'design_export', { format: 'schedule' }), dxf = await call(ws, 'design_export', { format: 'dxf' });
  const panels = read(ws, schedule.files.find((f: any) => f.path.endsWith('panels.csv'))).trim().split('\n');
  assert.equal(panels[0]!.split(',').slice(0, 2).join(','), 'mark,face'); assert.equal(panels.length - 1, doc.panels.items.length);
  const faces = new Set(doc.surface.cage.faces.map((f: any) => f.id));
  assert.ok(doc.panels.items.every((p: any) => faces.has(p.face) && p.uv.length === 4)); assert.ok(doc.frame.members.every((m: any) => m.shape === 'spline' && (m.edge?.length === 2 || m.line?.dir)));
  assert.match(read(ws, dxf.files.find((f: any) => f.path.endsWith('forming.csv'))).split('\n')[0]!, /panels/);
});

test('a closed torus takes the same calls and is accepted under robotic-forming with every cell on a face and every panel edge matched', async () => {
  const { ws, results } = await torus(), [made, frame, panels, score] = results;
  assert.equal(made.measurements.closed, true); assert.equal(made.measurements.openings, 0); assert.equal(frame.score.accepted, 'no');
  assert.deepEqual([panels.score.accepted, score.accepted, score.profile, score.limited_by], ['yes', 'yes', 'robotic-forming', null]);
  assert.equal(score.checks.find((r: any) => r.id === 'cage-watertight').score, 1); assert.equal(score.checks.find((r: any) => r.id === 'panel-coverage').score, 1);
  assert.equal(panels.panels, 288); assert.equal(frame.members, 192);
  const doc = await document(ws); assert.equal(doc.frame.supports.length > 0, true);
});

test('a closed torus exports every format with the short measurements', async () => {
  const { ws } = await torus();
  for (const format of FORMATS) {
    const exported = await call(ws, 'design_export', { format });
    assert.equal(exported.accepted, 'yes', format); assert.ok(exported.files.every((f: any) => f.bytes > 0), format); assert.equal(exported.measurements.closed, true);
    assert.doesNotMatch(JSON.stringify(exported), /surface only|run frame_set/, format);
  }
});

test('supports: perimeter on a closed cage is refused with the remedy, and low is accepted', async () => {
  const ws = workspace(), frame = { ...FREE[1]![1], rib_spacing_m: 3, purlin_spacing_m: 1.5 };
  await call(ws, 'design_new', { name: 'ring', surface: TORUS });
  const refusal = await fails(ws, 'frame_set', { ...frame, supports: 'perimeter' });
  assert.match(refusal, /^frame_set\.supports: .*closed.*use low/); assert.ok(Buffer.byteLength(refusal) <= 300);
  assert.ok((await call(ws, 'frame_set', { ...frame, supports: 'low' })).members > 0);
});

test('design_new in spec form builds a cage with its frame and panels in one call and says what is next', async () => {
  const frame = { ...cageFrame(FREE[1]![1]), rib_spacing_m: 3, purlin_spacing_m: 1.5 }, panels = FREE[2]![1], ws = workspace();
  const built = await call(ws, 'design_new', { spec: { surface: TORUS, frame, panels }, name: 'one-call' });
  // fs-fix20: this torus is below the bar under the default profile (conventional-2026 cannot form it), so the result points at design_score; the robotic profile accepts it and points at design_export.
  assert.equal(built.score.accepted, 'no'); assert.equal(built.next, 'design_score'); assert.ok(built.score.total > 0 && built.score.stage_score === undefined);
  const robotic = await call(workspace(), 'design_new', { spec: { profile: 'robotic-forming', surface: TORUS, frame, panels }, name: 'one-call-robotic' });
  assert.equal(robotic.score.accepted, 'yes'); assert.equal(robotic.next, 'design_export');
  const framed = await call(ws, 'design_new', { spec: { surface: TORUS, frame }, name: 'framed' });
  assert.equal(framed.next, 'panels_set');
  const alone = await call(ws, 'design_new', { spec: { surface: TORUS }, name: 'alone' });
  assert.equal(alone.next, 'frame_set'); assert.ok(alone.score.stage_score !== undefined);
});
