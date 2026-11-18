import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDoc, registry } from '../../core/src/design.ts';
import type { Spec } from '../../core/src/model.ts';
import { gridDeviation } from '../../core/src/modules/panels/patch.ts';
import { standOff } from '../../core/src/modules/panels/cage.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign } from '../../../judge/lib/score.mjs';
import { teachingFix } from '../src/levers.ts';
import { root } from './helpers.ts';

// fs-fix26 (review s18 finding 2): the cage cell test reads what the judge's panel-surface-deviation reads. P130 of the full-height entrance at divisions [3,2,4] (the change its frame_set note
// names) is one cell on face y0-2-2 beside the opening: the normal component at its samples read 0.6 mm, the judge reads 11.4 mm off the skin.
const reg = await registry(), cage = reg.get('cage'), panelsApi = reg.get('panels').api!;
const sheet = 'AL5005-3.0-1500x3000', tolerance_m = 0.005;
const entrance = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 4], remove: ['bottom-*', 'y0-1-0', 'y0-1-1', 'y0-1-2'] };
const spec = { id: 'entrance-4', name: 'entrance-4', profile: 'robotic-forming', surface: entrance,
  frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 3, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.5 }, panels: { sheet } } as Spec;
const doc = buildDoc(spec, reg);
const faceIndex = (cage.api as any).cage(entrance).faces.findIndex((f: { id: string }) => f.id === 'y0-2-2');
const point = (face: string, u: number, v: number) => (cage.probes as any)['cage.point']({ surface: entrance, face, at: [u, v] });
const normal = (face: string, u: number, v: number) => (cage.probes as any)['cage.normal']({ surface: entrance, face, at: [u, v] });
/** P130 as the layout laid it before this package: the cell [0, 0, 1/3, 1] of face y0-2-2 (the full height of the face, a third of its width, its s = 0 side the opening's jamb), as a 5 x 5 forming grid. */
const whole = [0, 0, 1 / 3, 1] as [number, number, number, number];
const grid = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => point('y0-2-2', whole[2] * i / 4, j / 4)));
const cell = { id: 'P130', type: 'T1', kind: 'double', face: 'y0-2-2', uv: whole, grid, corners: [grid[0]![0], grid[4]![0], grid[4]![4], grid[0]![4]], developed: { width_m: 1, length_m: 1 }, area_m2: 1 };
const rowOf = async (items: unknown[]) => (await scoreDesign({ ...doc, panels: { ...doc.panels, items } } as any, loadContext({ root, profile: 'robotic-forming' }))).rows.find((r: any) => r.id === 'panel-surface-deviation');

const deps = { cage: (surface: unknown) => (cage.api as any).cage(surface), point: (surface: unknown, face: string, at: [number, number]) => point(face, ...at), normal: (surface: unknown, face: string, at: [number, number]) => normal(face, ...at) };
test('P130: the normal component read 0.65 mm, the judge reads 17.2 mm in its row, and the product now reads 11.4 mm, the nearest point of the whole skin, never more than the judge', async () => {
  const old = 1000 * gridDeviation(grid, whole, (u, v) => point('y0-2-2', u, v), (u, v) => normal('y0-2-2', u, v)), mine = 1000 * standOff(entrance, deps as any, 'y0-2-2', grid as any, whole), judge = (await rowOf([cell])).evidence.deviation_mm;
  assert.ok(Math.abs(old - 0.65) < 0.05, `normal component ${old} mm`);
  assert.ok(Math.abs(mine - 11.4) < 0.1, `product ${mine} mm`);
  assert.ok(judge >= mine && judge >= 17, `judge ${judge} mm`);
});

test('P130: the cage cell test fails the full-height cell on the tolerance, so the frame refines its edge class, and passes the cells of a face cut in two along its height', () => {
  const failures = (na: number, nb: number) => panelsApi.cageCheck(entrance, faceIndex, na, nb, tolerance_m);
  assert.deepEqual(failures(3, 1).map((f: any) => f.why), ['tolerance']);
  assert.deepEqual(failures(3, 2), [], 'two cells along the height read inside the tolerance');
});

test('the named change [3,2,4] ends accepted: every panel is within the tolerance by the judge, and the layout has split the cell', async () => {
  const items = doc.panels.items as any[], row = await rowOf(items);
  assert.equal(row.score, 1); assert.ok(row.evidence.deviation_mm <= 5, `${row.evidence.deviation_mm} mm`);
  const on = (face: string) => items.filter(p => p.face === face);
  assert.ok(!items.some(p => p.face === 'y0-2-2' && p.uv.every((x: number, i: number) => Math.abs(x - whole[i]!) < 1e-9)), 'P130\'s cell is not in the layout');
  for (const face of ['y0-2-2', 'y0-0-2']) assert.deepEqual([on(face).length, new Set(on(face).map(p => p.uv[0].toFixed(6))).size, new Set(on(face).map(p => p.uv[1].toFixed(6))).size], [8, 4, 2], `${face}: four across, two high`);
  assert.equal(items.length, 258);
  const card = await scoreDesign(doc as any, loadContext({ root, profile: 'robotic-forming' }));
  assert.equal(card.accepted, true, `total ${card.total}`);
});

test('the panel-surface-deviation fix on a cage names the frame spacing and the divisions, and keeps the judge\'s margin clause; other surfaces keep the judge\'s text', () => {
  const row = { id: 'panel-surface-deviation', score: 0.4, fix: 'P130 stands 11 mm off the surface; tolerance is 5 mm: use narrower panels across the curve or a curved panel kind; 1 past 5.5 mm (the margin) fail the design' };
  const said = teachingFix({ surface: { kind: 'cage' } } as any, row);
  assert.match(said, /^P130 stands 11 mm off the surface; tolerance is 5 mm: .*rib_spacing_m and purlin_spacing_m.*divisions.*; 1 past 5\.5 mm \(the margin\) fail the design$/);
  assert.ok(!/narrower panels|curved panel kind/.test(said));
  assert.equal(teachingFix({ surface: { kind: 'patch' } } as any, row), row.fix);
});
