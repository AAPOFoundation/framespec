import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDoc, registry } from '../../core/src/design.ts';
import type { Spec } from '../../core/src/model.ts';
import { gridDeviation } from '../../core/src/modules/panels/patch.ts';
import { BudgetBlocked, overBudget, panelCountMessage, RetryRejected, ToleranceRemedy } from '../../core/src/budget.ts';
import { nearest, remedyText } from '../../core/src/remedy.ts';
import type { Levers, Trial } from '../../core/src/remedy.ts';
import { REFUSAL_BYTES, translate } from '../src/validate.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign } from '../../../judge/lib/score.mjs';
import { root } from './helpers.ts';

// fs-fix18 (review s14 findings 2, 3 and 4): the product's tolerance test reads the cell-edge midpoints and bilinear centres that the judge's panel-surface-deviation reads, in every bay;
// a remedy builds only when nothing is left unformable; the panel-width remedy tries the widths nearest the request first.
const reg = await registry(), surfaceApi = reg.get('surface').api!;
const sheet = 'AL5005-3.0-1500x3000';
type UV = [number, number, number, number];

/** The judge's reading of the panels, in mm: the worst figure of its panel-surface-deviation row (to 0.1 mm), scored through the judge's own API. */
async function judged(doc: any, items: unknown[]): Promise<number> {
  const card = await scoreDesign({ ...doc, panels: { ...doc.panels, items } }, loadContext({ root, profile: doc.profile }));
  return card.rows.find((r: { id: string }) => r.id === 'panel-surface-deviation').evidence.deviation_mm;
}
/** The product's figure of one cell of the design's surface laid as a 5 x 5 forming grid (the panel a bay of that cell would be), in mm, and that panel. */
function cellPanel(doc: any, uv: UV) {
  const s = surfaceApi.normalise(doc.surface), [a, b, c, d] = uv;
  const grid = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => surfaceApi.point(s, a + (c - a) * i / 4, b + (d - b) * j / 4)));
  return { product: 1000 * gridDeviation(grid, uv, (u, v) => surfaceApi.point(s, u, v), (u, v) => surfaceApi.normal(s, u, v)),
    panel: { id: 'P1', type: 'T1', kind: 'double', grid, uv, developed: { width_m: 1, length_m: 1 }, area_m2: 1 } };
}
const area = (uv: UV) => (uv[2] - uv[0]) * (uv[3] - uv[1]);
const inside = (p: UV, cell: UV) => p[0] >= cell[0] - 1e-9 && p[1] >= cell[1] - 1e-9 && p[2] <= cell[2] + 1e-9 && p[3] <= cell[3] + 1e-9;

/**
 * Each cell is a panel of the layout fs-fix17 built (0cf0fdf's tolerance test read 4.05 and 4.57 mm of them) that the judge reads over 5 mm. The product's figure of the cell is now
 * the judge's within 0.1 mm; the cell is not in the layout, the panels that replace it cover it exactly, and every panel of the layout is within the tolerance by the judge's own
 * reading (the worst of them, through the judge's API) and by the product's figure.
 */
async function pinned(spec: Spec, cells: UV[], panels: number, moulds: number) {
  const doc = buildDoc(spec, reg), items = doc.panels.items as any[];
  assert.deepEqual([items.length, doc.panels.moulds?.length ?? 0, reg.get('rationalise').api!.report(doc.panels)?.unformable.length ?? 0], [panels, moulds, 0]);
  for (const cell of cells) {
    const { product, panel } = cellPanel(doc, cell), judge = await judged(doc, [panel]);
    assert.ok(judge > 5, `the cell reads ${judge} mm by the judge`);
    assert.ok(Math.abs(product - judge) <= 0.1, `product ${product} mm, judge ${judge} mm`);
    assert.ok(!items.some(p => p.uv.every((x: number, i: number) => Math.abs(x - cell[i]!) < 1e-12)), 'the cell is split');
    const within = items.filter(p => inside(p.uv, cell));
    assert.ok(within.length >= 2);
    assert.ok(Math.abs(within.reduce((n, p) => n + area(p.uv), 0) - area(cell)) < 1e-9, 'the panels that replace the cell cover it');
  }
  assert.ok(await judged(doc, items) <= 5, 'every panel of the layout is within the tolerance by the judge');
  for (const p of items) if (p.kind === 'double') assert.ok(cellPanel(doc, p.uv).product <= 5, `${p.id} by the product`);
  return doc;
}

test('pilot 2 (two supported edges): P3 and P56, which the judge read 5.82 mm off, are split; the product reads them as the judge does', async () => {
  const shell = { kind: 'formfind', plan: { size_m: [6, 6] }, grid: [8, 8], supports: { edges: ['v0', 'v1'], corners: [] }, q_ratio: [1, 1], rise_m: 2, load_kpa: 1, edge_q_ratio: 2 };
  const frame = { rib_section: 'CHS88.9x4.0', rib_spacing_m: 1, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 0.75, supports: 'low' };
  const spec = { id: 'garden-shell', name: 'garden-shell', profile: 'robotic-forming', surface: shell, frame, panels: { sheet, joint_m: 0.01, max_width_m: 1.5, max_length_m: 2.4 } } as Spec;
  await pinned(spec, [[0, 0.0773704914649974, 0.27334679245141386, 0.16479841158149322], [0.7266532075485848, 0.8352015884185071, 1, 0.9226295085350029]], 60, 0);
});

const heightsH = [[0, 1, 1, 0], [1, 4, 4, 1], [1, 4, 4, 1], [0, 1, 1, 0]];
const chs = { rib_section: 'CHS88.9x4.0', purlin_section: 'CHS88.9x4.0' };
const hSpec = (profile: string) => ({ id: 'h', name: 'h', profile, surface: { kind: 'patch', size_m: [8, 5], heights_m: heightsH }, frame: { ...chs, rib_spacing_m: 1.5, purlin_spacing_m: 1.5 }, panels: { sheet } }) as Spec;
test('h 8 x 5 m, heights 0-1-4, 1.5 m frame, robotic-forming: P10 and P57, which the judge read 5.68 mm off, are split', async () => {
  await pinned(hSpec('robotic-forming'), [[0.12486310730171389, 0.1615284647612569, 0.2649403495535201, 0.37304174541613505], [0.7350596504464799, 0.626958254583864, 0.8751368926982862, 0.8384715352387425]], 68, 0);
});
test('the same patch under conventional-2026 splits the same two cells', async () => {
  await pinned(hSpec('conventional-2026'), [[0.12486310730171389, 0.1615284647612569, 0.2649403495535201, 0.37304174541613505], [0.7350596504464799, 0.626958254583864, 0.8751368926982862, 0.8384715352387425]], 68, 26);
});

// The widths nearest the request first. A trial is a width's panels, moulds and estimated seconds; `cost` is the estimate a width gets here.
const widths = [0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.75, 0.9, 1, 1.16];
const trialOf = (cost: (w: number) => number) => (w: number): Trial | null => ({ panels: Math.round(84 / w), moulds: 0, seconds: cost(w), unformable: 0 });
test('the width search names the nearest width that fits, in at most four trials, without a trial of the widest unless nothing narrower fits', () => {
  for (const [k, answer] of [[3, 0.3], [5, 0.3], [8.1, 0.45], [13.5, 0.75], [19, 1.16]] as [number, number][]) {
    const trial = trialOf(w => 2 + k / w), ran: number[] = [], found = nearest(widths, w => { ran.push(w); return trial(w); })!;
    assert.deepEqual([found.value, found.ok], [answer, true], `k ${k}`);
    assert.equal(found.value, widths.find(w => !overBudget(trial(w)!.seconds)), 'the same width a scan from the nearest would name');
    assert.ok(ran.length <= 4, `${ran.length} trials: ${ran.join(', ')}`);
    assert.equal(ran.includes(1.16), answer === 1.16, `k ${k}: the widest is run only when it is the answer: ${ran.join(', ')}`);
  }
});
test('when the allowance ends before anything fits the widest is run anyway, and a search where nothing fits reports the widest', () => {
  const trial = trialOf(w => 2 + 17 / w), graced: boolean[] = [];
  let left = 1; const stopped = nearest(widths, (w, grace) => { left--; graced.push(!!grace); return trial(w); }, () => left <= 0)!;
  assert.deepEqual([stopped.value, stopped.ok, graced], [1.16, true, [false, true]], 'the first width run (0.5 m) is over the budget, so the widest is run past the allowance and named');
  const none = nearest(widths, trialOf(() => 30))!;
  assert.deepEqual([none.ok, none.why, none.value], [false, 'budget', 1.16]);
});
test('a width whose trial left no estimate (over the panel cap) counts as one that does not fit', () => {
  const trial = trialOf(w => 2 + 8.1 / w), ran: number[] = [], found = nearest(widths, w => { ran.push(w); return w < 0.6 ? null : trial(w); })!;
  assert.equal(found.value, 0.6);
  assert.ok(ran.length <= 4, ran.join(', '));
});

// Finding 3: a remedy builds only when its re-run leaves nothing unformable.
const checker = [[0, 3, 0, 3], [3, 0, 3, 0], [0, 3, 0, 3], [3, 0, 3, 0]];
const checkerSpec = (spacing: number, profile = 'conventional-2026') => ({ id: 'checker', name: 'checker', profile, surface: { kind: 'patch', size_m: [4, 4], heights_m: checker },
  frame: { ...chs, rib_spacing_m: spacing, purlin_spacing_m: spacing }, panels: { sheet } }) as Spec;
const unformable = (doc: any) => reg.get('rationalise').api!.report(doc.panels)?.unformable.length ?? 0;
test('the frame remedy of a refusal is the finest-bay-first build with nothing unformable: 0.75 m leaves two panels unformable, so 0.5 m is named', () => {
  assert.equal(unformable(buildDoc(checkerSpec(0.75), reg)), 2, 'the remedy this refusal named before (re-run: 54 panels) is no build');
  let message = '';
  try { buildDoc(checkerSpec(1), reg); } catch (error) { message = (error as Error).message; }
  const named = /frame_set rib_spacing_m and purlin_spacing_m to ([\d.]+) \(re-run: (\d+) panels\)$/.exec(message);
  assert.ok(named, message);
  const remedy = buildDoc(checkerSpec(Number(named[1])), reg);
  assert.deepEqual([named[1], remedy.panels.items.length, unformable(remedy)], ['0.5', 72, 0]);
});

test('panelise skips a remedy bay that leaves panels unformable and records it; when none forms, the refusal carries them', () => {
  const panels = reg.get('panels').api!, profile = reg.get('profiles').api!.get('conventional-2026');
  const surface = surfaceApi.normalise({ kind: 'patch', size_m: [4, 4], heights_m: checker }), bays = { rib_spacing_m: 1, purlin_spacing_m: 1 };
  const asked: number[][] = [];
  const first = (schedule: any, ids?: string[]) => { asked.push([schedule.items.length, ids?.length ?? 0]); if (asked.length === 1) throw new RetryRejected('a panel cannot be formed', 2); };
  assert.throws(() => panels.panelise(surface, { sheet }, bays, profile, first), (error: any) => error instanceof ToleranceRemedy && error.m === 0.5);
  assert.ok(asked.every(([n, ids]) => n === ids), 'every panel of a remedy is asked about, not only retried ones');
  const never = (schedule: any) => { throw new RetryRejected('a panel cannot be formed', 3); };
  assert.throws(() => panels.panelise(surface, { sheet }, bays, profile, never), (error: any) => error instanceof BudgetBlocked && error.tried.length === 0 &&
    error.unformable.map((u: any) => u.m).join() === '0.75,0.5,0.35' && error.unformable.every((u: any) => u.count === 3) && /leaves 3 panels unformable/.test(error.message));
});

test('a refusal whose frame remedies all leave panels unformable names the profile that forms it at the current frame', () => {
  const run = (change: { profile?: string }): Trial | null => change.profile === 'robotic-forming' ? { panels: 45, moulds: 0, seconds: 12.3, unformable: 0 } : null;
  const levers = { usable_width_m: 1.46, max_width_m: undefined, bay_m: null, net: { controls: 16, spread: 1 }, blocked: { m: 0.75, bays: true, unformable: true }, other_profile: 'robotic-forming', weights: false, run } as Levers;
  const text = remedyText({ panels: 54, seconds: 0, at: 'bays of 0.75 m', unformable: 41 }, levers);
  assert.equal(text, 'bays of 0.75 m leave 41 panels unformable: robotic-forming at the current frame forms 45 panels (from 54), 0 moulds, 12.3 s');
  assert.equal(remedyText({ panels: 54, seconds: 0, at: 'bays of 0.75 m', unformable: 41 }, { ...levers, run: () => null }), 'bays of 0.75 m leave 41 panels unformable: no other profile forms it either');
});

// The shape of the review's w 4 x 4 m case, found by search: robotic-forming builds at the 1 m frame (a bay laid again along v is carried and formable), conventional-2026 refuses it, and the
// 0.75 m frame its refusal named leaves 40 of 43 panels unformable (the review's w left 41 of 45).
const found = [[4, 2, 1, 4], [4, 1, 1, 4], [2, 2, 3, 1], [4, 3, 2, 2]];
const foundSpec = (spacing: number, profile: string) => ({ id: 'found', name: 'found', profile, surface: { kind: 'patch', size_m: [4, 4], heights_m: found }, frame: { ...chs, rib_spacing_m: spacing, purlin_spacing_m: spacing }, panels: { sheet } }) as Spec;
test('a refusal whose frame remedy leaves panels unformable names the profile that builds at the frame in force, and that build exists (review s14 finding 3)', () => {
  const text = (() => { try { buildDoc(foundSpec(1, 'conventional-2026'), reg); } catch (error) { return (error as Error).message; } return assert.fail('expected a refusal'); })();
  const named = /; bays of ([\d.]+) m leave (\d+) panels unformable: robotic-forming at the current frame forms (\d+) panels \(from \d+\), 0 moulds, [\d.]+ s$/.exec(text);
  assert.ok(named, text);
  const old = buildDoc(foundSpec(Number(named[1]), 'conventional-2026'), reg);
  assert.equal(unformable(old), Number(named[2]), 'the frame this refusal named before fs-fix18 leaves those panels unformable');
  const robotic = buildDoc(foundSpec(1, 'robotic-forming'), reg);
  assert.deepEqual([robotic.panels.items.length, robotic.panels.moulds?.length ?? 0, unformable(robotic)], [Number(named[3]), 0, 0]);
});

// Finding 4: the panel-count refusal's per-panel figure is the net's own; the width remedy is the nearest one that builds.
test('the cap message prints the net-scaled per-panel time and the estimate that follows from it', () => {
  assert.match(panelCountMessage('patch', 378, true, 'x', { controls: 100, spread: 1 }), /^panels\.max_width_m: estimated call time at least 25\.6 s exceeds the 20 s budget \(at least 378 panels at about 0\.0625 s each when scored\); x$/);
  assert.match(panelCountMessage('patch', 378, true, 'x', { controls: 16, spread: 1 }), /at least 20\.9 s .* at about 0\.05 s each/);
});
const pavilion = (profile: string, max_width_m: number, max_length_m = 2.4) => ({ id: 'pavilion', name: 'pavilion', profile, frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 2, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.5, supports: 'low' },
  surface: { kind: 'formfind', plan: { size_m: [12, 8] }, grid: [25, 17], supports: { edges: ['v0', 'v1'], corners: [] }, q_ratio: [1, 1.5], rise_m: 2.5, load_kpa: 0.5 },
  panels: { sheet: 'AL5005-3.0-1200x2400', joint_m: 0.01, max_width_m, max_length_m } }) as Spec;
const message = (spec: Spec) => { try { buildDoc(spec, reg); } catch (error) { return (error as Error).message; } return assert.fail('expected a refusal'); };
test('the 25 x 17 conventional pavilion refused at 0.22 x 1.5 m names 0.6 m, which builds, and 0.5 m, the next width nearer, is over the budget (0.75 m before fs-fix18, review s14 finding 4)', () => {
  const named = /at about 0\.0625 s each when scored\); set max_width_m to ([\d.]+): (\d+) panels \(from \d+\), (\d+) moulds, ([\d.]+) s/.exec(message(pavilion('conventional-2026', 0.22, 1.5)));
  assert.ok(named);
  assert.deepEqual([named[1], named[2], named[3]], ['0.6', '184', '16']);
  const built = buildDoc(pavilion('conventional-2026', 0.6, 1.5), reg);
  assert.deepEqual([built.panels.items.length, built.panels.moulds?.length], [184, 16]);
  assert.match(message(pavilion('conventional-2026', 0.5, 1.5)), /^panels\.max_width_m: estimated call time 2\d\.\d s exceeds the 20 s budget \(208 panels, 1\d moulds/);
});

// The two refusal forms that fs-fix18 adds fit the tool's limit with the longest fault clause (two-digit cell numbers), as fix17.test.ts checks the others.
test('the remedy forms for panels left unformable are not cut at the tool\'s limit', () => {
  const fault = 'cell u 12 of 14, v 11 of 13 (0.87 x 4.59 m): halved 12 times along u, never along v, it leaves 18.7595 mm off the surface against 5 mm';
  for (const remedy of ['bays of 0.75 m leave 41 panels unformable: robotic-forming at the current frame forms 45 panels (from 54), 0 moulds, 12.3 s',
    'bays of 0.35 m leave 14 panels unformable: no other profile forms it either (search stopped at its 3 s limit)',
    'bays of 0.35 m take 22.3 s on 41 moulds: robotic-forming with frame_set bays of 0.5 m forms 156 panels on 0 moulds in 9.8 s']) {
    let shown = '';
    try { translate('panels_set', new Error(`panels.max_width_m: ${fault}; ${remedy}`)); } catch (error) { shown = (error as Error).message; }
    assert.ok(Buffer.byteLength(shown) <= REFUSAL_BYTES && shown.endsWith(remedy), shown);
  }
});

// A frame the first profile cannot form is skipped, so the blocked bay a refusal names can differ from the bay the other profile is run at: the refusal says which.
const checker5 = [[0, 3, 0, 3, 0], [3, 0, 3, 0, 3], [0, 3, 0, 3, 0], [3, 0, 3, 0, 3], [0, 3, 0, 3, 0]];
const checker5Spec = (spacing: number, profile: string) => ({ id: 'c5', name: 'c5', profile, surface: { kind: 'patch', size_m: [6, 6], heights_m: checker5 }, frame: { ...chs, rib_spacing_m: spacing, purlin_spacing_m: spacing }, panels: { sheet } }) as Spec;
test('a refusal that names the other profile says the bay that profile is run at when it is not the blocked bay, and that build exists', () => {
  const text = message(checker5Spec(2, 'conventional-2026')), named = /bays of ([\d.]+) m take [\d.]+ s on \d+ moulds: robotic-forming(?: with frame_set bays of ([\d.]+) m)? forms (\d+) panels on 0 moulds/.exec(text);
  assert.ok(named, text);
  const robotic = buildDoc(checker5Spec(Number(named[2] ?? named[1]), 'robotic-forming'), reg);
  assert.deepEqual([robotic.panels.items.length, robotic.panels.moulds?.length ?? 0, unformable(robotic)], [Number(named[3]), 0, 0]);
});
