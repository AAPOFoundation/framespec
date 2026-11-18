import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { call, workspace } from './helpers.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import type { Spec } from '../../core/src/model.ts';
import { REFUSAL_BYTES, translate } from '../src/validate.ts';

// fs-fix17 (owner delegation of 16 Nov 2026, review s13 findings 3 and 4): a bay of steep cells is laid again along v where the call would otherwise be refused, and
// the layout stands only when every retried panel is carried by the frame and can be formed; the remedy of a refusal blocked by time runs the other profile at the
// blocked bounds; the panel-count refusal names a width it re-ran. Each refusal is built once and shared by the tests that read it.
const sheet = 'AL5005-3.0-1500x3000';
const chs = { rib_section: 'CHS88.9x4.0', purlin_section: 'CHS88.9x4.0' };
const frame = (spacing: number) => ({ ...chs, rib_spacing_m: spacing, purlin_spacing_m: spacing });
const reg = await registry();
const refusals = new Map<string, string>();
function refused(name: string, spec: Spec): string {
  if (!refusals.has(name)) { try { buildDoc(spec, reg); } catch (error) { refusals.set(name, (error as Error).message); } }
  return refusals.get(name) ?? assert.fail(`${name}: expected a refusal`);
}

test('a form refused today builds when the retried bays stay carried and formable: panel-support 1, nothing unformable', async () => {
  // 8 x 5 m patch standing on its perimeter (on its corners the judge reads the arch ribs past their deflection limit: fs-judge35), 1.5 m frame, robotic-forming: refused at 0cf0fdf ("halved 7 times along u, never along v"); laid again along v, every panel has its four corners on frame lines.
  const ws = workspace();
  await call(ws, 'design_new', { name: 'gentle', profile: 'robotic-forming', surface: { kind: 'patch', size_m: [8, 5], heights_m: [[0, 1, 1, 0], [1, 3, 3, 1], [1, 3, 3, 1], [0, 1, 1, 0]] } });
  await call(ws, 'frame_set', { ...frame(1.5), supports: 'perimeter' });
  const built = await call(ws, 'panels_set', { sheet });
  assert.deepEqual([built.panels, built.rationalised.moulds, built.rationalised.unformable], [48, 0, 0]);
  const card = await call(ws, 'design_score', {}), score = (id: string) => card.checks.find((c: { id: string }) => c.id === id).score;
  for (const id of ['panel-support', 'panel-formable', 'kink-angle', 'divergence', 'panel-coverage', 'panel-overlap', 'panel-surface-deviation']) assert.equal(score(id), 1, id);
  assert.equal(card.accepted, 'yes');
});

const steep = { kind: 'patch', size_m: [6, 6], heights_m: [[0, 4, 4, 0], [4, 9, 9, 4], [4, 9, 9, 4], [0, 4, 4, 0]] };
const steepSpec = { id: 'steep', name: 'steep', profile: 'robotic-forming', surface: steep, frame: frame(1.2), panels: { sheet } } as Spec;
test('a steep patch whose retried bays would lack carried edges stays refused, with the refusal and finer frame of 0cf0fdf', () => {
  const message = refused('steep', steepSpec);
  assert.match(message, /^panels\.max_width_m: cell u 4 of 9, v 5 of 9 \(1\.07 x 1\.05 m\): halved 7 times along u, never along v, it leaves 5\.00954 mm off the surface against 5 mm; the 8\.4 mm strip is under the 10 mm joint; frame_set rib_spacing_m and purlin_spacing_m to 0\.75 \(re-run: 200 panels\)$/);
});

// A layout that builds today is laid exactly as before: the halving along v enters only for a bay that would end the call in a refusal. These are panel
// kinds, processes, moulds and uv rectangles of calls that build with the halving along u alone, recorded at 0cf0fdf (before this package).
const heights: Record<string, number[][]> = { a: [[0, 1, 1, 0], [1, 3, 3, 1], [1, 3, 3, 1], [0, 1, 1, 0]], b: [[0, 2, 2, 0], [2, 5, 5, 2], [2, 5, 5, 2], [0, 2, 2, 0]],
  c: [[0, 0, 0, 0], [0, 2, 2, 0], [0, 2, 2, 0], [0, 0, 0, 0]], d: [[0, 1, 2, 3], [1, 2, 3, 4], [2, 3, 4, 5], [3, 4, 5, 6]] };
const pinned: [string, number, number, number | undefined, string, number, number, string][] = [
  ['a', 6, 1.2, undefined, 'robotic-forming', 40, 0, 'b6bbbc8a22a27066'], ['a', 6, 1.2, undefined, 'conventional-2026', 40, 12, '3738ce86aa272cc3'],
  ['b', 6, 1.2, undefined, 'robotic-forming', 64, 0, 'c207664fb8d57725'], ['c', 4, 1, 0.8, 'conventional-2026', 92, 21, '59c8869d792e1bea'],
  ['d', 6, 2, undefined, 'robotic-forming', 32, 0, '6c528b92600ddbdb'], ['d', 8, 1.5, undefined, 'conventional-2026', 36, 0, '573f4e31cadd75f3'],
];
test('layouts that build with the halving along u alone come out identical: panel count, uv rectangles, processes and moulds', () => {
  for (const [h, size, spacing, width, profile, panels, moulds, hash] of pinned) {
    const doc = buildDoc({ id: 'x', name: 'x', profile, surface: { kind: 'patch', size_m: [size, size], heights_m: heights[h]! }, frame: frame(spacing),
      panels: { sheet, ...(width ? { max_width_m: width, max_length_m: width } : {}) } } as Spec, reg);
    const seen = createHash('sha256').update(JSON.stringify(doc.panels.items.map((p: any) => [p.kind, p.process ?? null, p.mould ?? null, p.uv ?? null]))).digest('hex').slice(0, 16);
    assert.deepEqual([doc.panels.items.length, doc.panels.moulds?.length ?? 0, seen], [panels, moulds, hash], `${h} ${size} ${spacing} ${width} ${profile}`);
  }
});

const rational = (w: number) => ({ kind: 'patch', control: [[[-3, -3, 0, 1], [-3, -1, 1, 1], [-3, 1, 1, 1], [-3, 3, 0, 1]], [[-1, -3, 1, 1], [-1, -1, 3, w], [-1, 1, 3, w], [-1, 3, 1, 1]],
  [[1, -3, 1, 1], [1, -1, 3, w], [1, 1, 3, w], [1, 3, 1, 1]], [[3, -3, 0, 1], [3, -1, 1, 1], [3, 1, 1, 1], [3, 3, 0, 1]]] });
const blockedSpec = { id: 'rat', name: 'rat', profile: 'conventional-2026', surface: rational(12), panels: { sheet } } as Spec;
test('a refusal blocked by time runs the other profile at the blocked bounds and names both; that build exists (review s13 finding 3)', () => {
  // Conventional-2026, weights 12, no frame: every bound that meets the tolerance costs more than the budget in moulds. Robotic-forming has no moulds, and at the
  // blocked bound builds; at main's one-lever follow-up (the width alone) it left panels unformable, which is why the remedy carries both bounds.
  const message = refused('blocked', blockedSpec);
  const named = /; panel bounds of ([\d.]+) m take \d\d\.\d s on \d+ moulds \(weights 12:1: [\d.]+ s of each\): robotic-forming forms (\d+) panels on 0 moulds in [\d.]+ s$/.exec(message);
  assert.ok(named, message);
  assert.match(message, /halved \d+ times along u, never along v/);
  const robotic = buildDoc({ id: 'rat', name: 'rat', profile: 'robotic-forming', surface: rational(12), panels: { sheet, max_width_m: Number(named[1]), max_length_m: Number(named[1]) } } as Spec, reg);
  assert.deepEqual([robotic.panels.items.length, robotic.panels.moulds?.length ?? 0, reg.get('rationalise').api!.report(robotic.panels)?.unformable.length], [Number(named[2]), 0, 0]);
});

const heightsA = heights.a!;
const capSpec = (width: number) => ({ id: 'cap', name: 'cap', profile: 'robotic-forming', surface: { kind: 'patch', size_m: [6, 6], heights_m: heightsA },
  frame: frame(1.2), panels: { sheet, max_width_m: width, max_length_m: 0.2 } }) as Spec;
test('the panel-count refusal names a max_width_m that was re-run, never a ratio of panel areas (review s13 finding 4)', () => {
  const message = refused('cap', capSpec(0.2));
  const named = /^panels\.max_width_m: estimated call time at least [\d.]+ s exceeds the 20 s budget \(at least (\d+) panels at about 0\.05 s each when scored\); set max_width_m to ([\d.]+): (\d+) panels \(from at least \1\), 0 moulds, ([\d.]+) s/.exec(message);
  assert.ok(named, message);
  assert.doesNotMatch(message, /panel area/);
  // The named width builds exactly the panels it states, inside the budget.
  const built = buildDoc(capSpec(Number(named[2])), reg);
  assert.equal(built.panels.items.length, Number(named[3]));
  assert.ok(Number(named[4]) <= 20 && Number(named[3]) <= 360);
});

// What a refusal's remedy reads like at the tool (validate.ts translate keeps a refusal's first clause and its last, the remedy, within REFUSAL_BYTES, and cuts the remedy at a word
// when the fault clause is long). `toolText` is the text the designer reads for a core message.
const toolText = (core: string): string => { try { translate('panels_set', new Error(core)); } catch (error) { return (error as Error).message; } return assert.fail('translate returned'); };
test('no refusal\'s remedy is cut at the tool\'s limit: the refusals as built, and each remedy form behind the longest fault clause (two-digit cell numbers)', () => {
  const built: [string, Spec][] = [['steep', steepSpec], ['blocked', blockedSpec], ['cap', capSpec(0.2)]];
  const remedies = new Map<string, string>(built.map(([name, spec]) => [name, refused(name, spec).split('; ').at(-1)!]));
  for (const [name, spec] of built) {
    const core = refused(name, spec), shown = toolText(core);
    assert.ok(Buffer.byteLength(shown) <= REFUSAL_BYTES && shown.endsWith(remedies.get(name)!), `${name}: ${shown}`);
  }
  // The same remedies behind a fault clause with two-digit cell numbers (a frame of 12 or more bays along each side) and a strip clause where the refusal has one.
  const fault = 'cell u 12 of 14, v 11 of 13 (0.87 x 4.59 m): halved 12 times along u, never along v, it leaves 18.7595 mm off the surface against 5 mm';
  const strip = 'the 10.5 mm strip is under the 10 mm joint';
  for (const [name, remedy] of remedies) {
    const core = `panels.max_width_m: ${name === 'cap' ? 'estimated call time at least 38.9 s exceeds the 20 s budget (at least 738 panels at about 0.05 s each when scored)' : [fault, ...(name === 'steep' ? [strip] : [])].join('; ')}; ${remedy}`;
    const shown = toolText(core);
    assert.ok(shown.endsWith(remedy), `${name}: the remedy is cut: ${shown}`);
  }
});
