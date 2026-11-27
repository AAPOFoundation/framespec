import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { call, workspace } from './helpers.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import type { Spec } from '../../core/src/model.ts';
import { purlinLever, teachingFix } from '../src/levers.ts';

// fs-judge47: keep fs-judge43's geometries and follow the combined repair the first reply names.
// Independent measure-h oracle rows, aggregated by the judge, refuse every start and accept every first repair.
// 191734 names low supports with SHS100 ribs; 193103/195306 name low supports with CHS114 ribs.
// Both purlin rows then read 1, so the accepted reply names no further frame_set change.
// The frame-only screen stays native (191734 names RHS150 there); only named full-design remedies use retained totals.
// These are preliminary readings, not structural certification.
const root = fileURLToPath(new URL('../../../', import.meta.url));
const sheet = 'AL5005-3.0-1500x3000';
// R62 changes only the footed refusal prefixes; original totals and remedies stay pinned (.agent-work/MEASURE.md).
const PILOTS: { name: string; surface: object; frame: object; joint_m: number; total: number; after: number; limited: string | null; worst: RegExp; say?: string; earlySay?: string; follow?: object }[] = [
  // fs-judge43: independent frame maxima 1.571376 before / 0.627343 after the card's remedy; the frame-only reply takes the final rib section directly.
  { name: '191734', surface: { kind: 'cage', box_m: [8.5, 6, 2.5], divisions: [4, 3, 2], remove: ['bottom-*', 'y0-*'] },
    frame: { rib_section: 'SHS50x50x3.0', rib_spacing_m: 1.25, purlin_section: 'CHS114.3x4.5', purlin_spacing_m: 1.5 }, joint_m: 0.01, total: 0.6605, after: 0.9694, limited: null,
    say: 'supports low with rib_section SHS100x100x5.0 in place of SHS50x50x3.0', follow: { supports: 'low', rib_section: 'SHS100x100x5.0' },
    earlySay: 'supports low with rib_section RHS150x100x5.0 in place of SHS50x50x3.0',
    worst: /^top-1-1:s1 as an arch of 8\.50 m on pinned feet: over the interim limit of 0\.89 of the allowed deflection; preliminary: supports perimeter holds every node of the boundary loop, the opening's jambs and head included \(up to 2\.5 m above the lowest support\)/ },
  // fs-judge43: independent frame maxima 1.442813 before / 0.565499 after supports plus section; no next section is needed.
  { name: '193103', surface: { kind: 'cage', box_m: [8, 6, 2.5], divisions: [4, 3, 2], remove: ['bottom-*', 'y0-*'] },
    frame: { rib_section: 'SHS50x50x3.0', rib_spacing_m: 1, purlin_section: 'CHS114.3x4.5', purlin_spacing_m: 1.5 }, joint_m: 0.01, total: 0.6665, after: 0.9747, limited: null,
    say: 'supports low with rib_section CHS114.3x4.5 in place of SHS50x50x3.0', follow: { supports: 'low', rib_section: 'CHS114.3x4.5' },
    worst: /^top-1-1:s1 as an arch of 8\.00 m on pinned feet: over the interim limit of 0\.89 of the allowed deflection; preliminary: supports perimeter/ },
  // fs-judge43: measure-e2 SciPy maxima 1.135864 before / 0.365347 after the named rib remedy; both readings retain this flow.
  { name: '195306', surface: { kind: 'cage', box_m: [7.5, 5.5, 2], divisions: [3, 2, 2], remove: ['bottom-*', 'y0-*'] },
    frame: { rib_section: 'SHS50x50x3.0', rib_spacing_m: 0.6, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.5 }, joint_m: 0.012, total: 0.6339, after: 0.9677, limited: null,
    say: 'supports low with rib_section CHS114.3x4.5 in place of SHS50x50x3.0', follow: { supports: 'low', rib_section: 'CHS114.3x4.5' },
    worst: /^top-1-0:s4 as an arch of 7\.50 m on pinned feet: over the interim limit of 0\.89 of the allowed deflection; preliminary: supports perimeter holds every node of the boundary loop, the opening's jambs and head included \(up to 2 m above the lowest support\)/ },
];
const fixOf = (card: any, id: string) => card.checks.find((c: any) => c.id === id)?.fix as string | undefined;

for (const p of PILOTS) {
  test(`pilot ${p.name}: the purlin rows name supports low, built and judged accepted with its total, and following the reply gives that total`, async () => {
    const ws = workspace();
    await call(ws, 'design_new', { name: 'pavilion', profile: 'robotic-forming', surface: p.surface });
    // frame only: no total, so the change is named for the purlin rows it clears
    const framed = await call(ws, 'frame_set', { design: 'pavilion', ...p.frame, supports: 'perimeter' });
    const early = framed.score.worst.find((r: any) => r.id.startsWith('prelim-purlin-'));
    assert.ok(early, JSON.stringify(framed.score.worst));
    assert.match(early.fix, new RegExp(`Built from the design's own inputs and judged again \\(frame only, no panels laid: the purlin rows read 1 and no critical row falls to 0; panels_set gives the total\\): frame_set ${(p.earlySay ?? p.say ?? 'supports low').replace(/\./g, '\\.')}; keep perimeter only where those edges are physically supported$`));
    await call(ws, 'panels_set', { design: 'pavilion', sheet, joint_m: p.joint_m });
    const card = await call(ws, 'design_score', { design: 'pavilion' });
    assert.equal(card.total, p.total); assert.equal(card.accepted, 'no');
    const named = `Built from the design's own inputs and judged again: frame_set ${p.say ?? 'supports low'} (judged ${p.after}, accepted${p.limited ? `, limited by ${p.limited}` : ''}); keep perimeter only where those edges are physically supported`;
    const deflection = fixOf(card, 'prelim-purlin-deflection')!;
    assert.match(deflection, p.worst); assert.ok(deflection.endsWith(`rests on no rib. ${named}`), deflection);
    assert.doesNotMatch(deflection, /deeper section/);
    if (fixOf(card, 'prelim-purlin-bending')) assert.ok(fixOf(card, 'prelim-purlin-bending')!.endsWith(named));
    // The judge's own runner must read the same retained total on the exported accepted design.
    const checked = async (total: number, limited: string | null) => {
      const exported = await call(ws, 'design_export', { design: 'pavilion', format: 'json' }), file = join(ws, exported.files[0].path);
      assert.equal(exported.total, total); assert.equal(exported.accepted, 'yes'); assert.equal(exported.limited_by, limited);
      const run = JSON.parse(execFileSync(join(homedir(), 'Worktrees/framespec-scratch/testlock.sh'), [join(homedir(), 'Worktrees/framespec-scratch/bin/node25'), 'judge/check-run.mjs', '--suite', 'design', '--input', file, '--profile', 'robotic-forming', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, NODE_TEST_CONTEXT: undefined } }));
      const [report] = run.reports; assert.equal(report.total, total); assert.equal(report.accepted, true); assert.equal(report.limited_by, limited); assert.deepEqual(run.absolute, []);
    };
    // the agent follows the reply
    await call(ws, 'frame_set', { design: 'pavilion', ...p.frame, supports: 'low', ...p.follow });
    const after = await call(ws, 'design_score', { design: 'pavilion' });
    assert.equal(after.total, p.after); assert.equal(after.accepted, 'yes'); assert.equal(after.limited_by, p.limited);
    // Replace the obsolete early/then branches with stricter checks on this same accepted object.
    // Former early total/accepted/limited checks now establish both passing rows and no further named change.
    assert.equal(after.checks.find((r: any) => r.id === 'prelim-purlin-deflection')?.score, 1);
    assert.equal(after.checks.find((r: any) => r.id === 'prelim-purlin-bending')?.score, 1);
    assert.doesNotMatch(JSON.stringify(after), /frame_set/);
    // The former then advice and last-stage checks now require the first repair to clear both fixes and retain preliminary rows.
    assert.equal(fixOf(after, 'prelim-purlin-deflection'), undefined);
    assert.equal(fixOf(after, 'prelim-purlin-bending'), undefined);
    assert.equal(after.checks.find((r: any) => r.id === 'prelim-purlin-deflection')?.preliminary, true);
    assert.equal(after.checks.find((r: any) => r.id === 'prelim-purlin-bending')?.preliminary, true);
    await checked(p.after, p.limited);
  });
}

test('no lever where it has nothing to answer: a cage whose purlin rows read 1, a surface that is not a cage, and a failing row with no candidate leave the judge\'s advice as it was', async () => {
  const reg = await registry(), p = PILOTS[0]!;
  const spec = { id: 'p', name: 'p', profile: 'robotic-forming', surface: p.surface, frame: { ...p.frame, supports: 'low' }, panels: { sheet, joint_m: p.joint_m } } as Spec;
  const doc = buildDoc(spec, reg);
  const passing = { rows: [{ id: 'prelim-purlin-deflection', status: 'ok', score: 1, evidence: {} }] };
  assert.equal(await purlinLever(doc, passing), null);
  assert.equal(await purlinLever({ ...doc, surface: { kind: 'patch' } } as never, passing), null);
  // supports already low and a ratio no catalogue section meets: no candidate is built, so none is named and the judge's fix stands
  const fix = 'y1-1-1:t1 deflects 9999 mm against 52 mm (preliminary) over a span of 12.92 m: shorten the span between the members that carry it or use a deeper section';
  const failing = { rows: [{ id: 'prelim-purlin-deflection', status: 'ok', score: 0.1, fix, evidence: { worst: 'y1-1-1:t1', deflection_mm: 9999, allowed_mm: 52 } }] };
  assert.equal(await purlinLever(doc, failing), null);
  assert.equal(teachingFix(doc, failing.rows[0], { 'prelim-purlin-deflection': null }), fix);
});

test('a deeper section is a candidate only when it meets the worst stretch\'s ratios, and is named only when the whole design built with it is accepted', async () => {
  const reg = await registry(), p = { surface: { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 2], remove: ['bottom-*', 'y0-*'] },
    frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 2.5, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 2 }, joint_m: 0.01 };
  // Keep this synthetic section-screen fixture at its original 6x4x3 m inputs, independently of the replacement pilots.
  // With supports low and SHS50 purlins, the native screen picks the lightest section meeting its supplied ratios
  // (CHS88.9x4.0, 8.38 kg/m, before SHS75x75x4.0 at 8.49); its native build reads 0.9119.
  // The named remedy is judged with the retained reading at 0.9743, with both purlin rows at 1.
  const spec = { id: 'q', name: 'q', profile: 'robotic-forming', surface: p.surface, frame: { ...p.frame, supports: 'low', purlin_section: 'SHS50x50x3.0' }, panels: { sheet, joint_m: p.joint_m } } as Spec;
  const doc = buildDoc(spec, reg);
  const card = { rows: [{ id: 'prelim-purlin-deflection', status: 'ok', score: 0.5, evidence: { worst: doc.frame.members.find(m => m.role === 'purlin')!.id, deflection_mm: 60, allowed_mm: 50 } }] };
  const text = await purlinLever(doc, card);
  assert.match(text!, /^\. Built from the design's own inputs and judged again: frame_set purlin_section CHS88\.9x4\.0 in place of SHS50x50x3\.0 \(judged 0\.9743, accepted\)$/);
  assert.doesNotMatch(text!, /supports low|perimeter/);
});

test('names none when no change built and judged is accepted, and stays silent where member-clearance already reads below 1 (the clash note owns that call\'s time)', async () => {
  const reg = await registry();
  // the first 195306 form: the opening runs the full height, so member-clearance reads 0 at its corner (28.6 to 31 degrees) and supports low cannot be accepted
  const spec = { id: 'g', name: 'g', profile: 'robotic-forming', surface: { kind: 'cage', box_m: [6.5, 4.5, 3.5], divisions: [4, 3, 2], remove: ['bottom-*', 'y0-1-0', 'y0-2-0', 'y0-1-1', 'y0-2-1'] },
    frame: { rib_section: 'CHS114.3x4.5', rib_spacing_m: 2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.5, supports: 'perimeter' }, panels: { sheet, joint_m: 0.012 } } as Spec;
  const doc = buildDoc(spec, reg);
  const purlin = { id: 'prelim-purlin-deflection', status: 'ok', score: 0.3, evidence: { worst: 'y1-2-1:t1', deflection_mm: 3335, allowed_mm: 68 } };
  assert.equal(await purlinLever(doc, { rows: [purlin, { id: 'member-clearance', status: 'ok', score: 0, evidence: {} }] }), null);
  const text = await purlinLever(doc, { rows: [purlin] });
  assert.ok(text!.startsWith(": supports perimeter holds every node of the boundary loop, the opening's jambs and head included (up to 3.5 m above the lowest support), so a purlin that ends there "
    + 'is held at its ends only and rests on no rib; '), text!);
  assert.ok(text!.endsWith('built and judged again, none is accepted (supports low: judged 0.5352, limited by member-clearance), so none is named: '
    + 'shorten the span between the members that carry it or use a deeper section; keep perimeter only where those edges are physically supported'), text!);
  assert.doesNotMatch(text!, /Built from/);
});
