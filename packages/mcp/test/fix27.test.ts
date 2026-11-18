import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { call, workspace } from './helpers.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import type { Spec } from '../../core/src/model.ts';
import { purlinLever, teachingFix } from '../src/levers.ts';

// fs-fix27: the three live pilots of the pavilion with a large entrance (cage-pavilion-B-191734, -193103, -195306) ended at 0.702, 0.704 and 0.699 on the preliminary purlin rows. Each removed a whole long
// wall or a block of cells reaching the ground, and asked for `supports: perimeter`, which then holds the opening's jambs and head too: the ring purlins end there, are held at their ends only and span 12.9 to
// 17.2 m round the walls. The reply now names `supports low`, built and judged again with the whole suite, with its total; the agent that follows it is accepted.
// fs-fix28: the judge reads the near-straight part of an arch stretch as a beam, so the 195306 roof purlins (6.14 m, SHS50x50x3.0) are simple spans under `supports low` too and it alone is refused (0.7131);
// the reply then names `supports low` with the section its ratios call for (CHS114.3x4.5, 0.9406), and the exported design, scored by judge/check-run.mjs --suite design, reads that total.
// fs-fix29: fs-judge33 reads every arch stretch by an in-plane analysis, so the roof lines of 195306 are no longer too long under `supports low` (CHS88.9x4.0 is the section its ratios call for, 0.9754) and the
// ribs that carry the landing lines of 191734 and 193103 are the stretches that remain below 1: `supports low` is accepted at 0.9119 and 0.9734, limited by prelim-purlin-deflection, and the reply on that card
// then names the rib section that clears the row (RHS100x50x4.0, 0.9734 and 0.9761). The frame-only reply of 191734 names that rib section with `supports low` at once.
const root = fileURLToPath(new URL('../../../', import.meta.url));
const sheet = 'AL5005-3.0-1500x3000';
const PILOTS: { name: string; surface: object; frame: object; joint_m: number; total: number; after: number; limited: string | null; worst: RegExp; say?: string; early?: { say: string; follow: object; total: number }; follow?: object; then?: { say: string; follow: object; total: number } }[] = [
  { name: '191734', surface: { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 2], remove: ['bottom-*', 'y0-*'] },
    frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 2.5, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 2 }, joint_m: 0.01, total: 0.7019, after: 0.9119, limited: 'prelim-purlin-deflection',
    early: { say: 'supports low with rib_section RHS100x50x4.0 in place of CHS88.9x4.0', follow: { supports: 'low', rib_section: 'RHS100x50x4.0' }, total: 0.9734 },
    then: { say: 'rib_section RHS100x50x4.0 in place of CHS88.9x4.0', follow: { rib_section: 'RHS100x50x4.0' }, total: 0.9734 },
    worst: /^y1-1-1:t1 deflects 620 mm against 52 mm \(preliminary\) over a span of 12\.92 m: supports perimeter holds every node of the boundary loop, the opening's jambs and head included \(up to 3 m above the lowest support\)/ },
  { name: '193103', surface: { kind: 'cage', box_m: [6, 4, 3], divisions: [4, 3, 2], remove: ['bottom-*', 'y0-*'] },
    frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 0.6, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.5 }, joint_m: 0.01, total: 0.7039, after: 0.9734, limited: 'prelim-purlin-deflection',
    then: { say: 'rib_section RHS100x50x4.0 in place of CHS88.9x4.0', follow: { rib_section: 'RHS100x50x4.0' }, total: 0.9761 },
    worst: /^y1-1-0:t2 deflects 514 mm against 53 mm \(preliminary\) over a span of 13\.25 m: supports perimeter/ },
  { name: '195306', surface: { kind: 'cage', box_m: [6.5, 4.5, 3.5], divisions: [4, 3, 3], remove: ['bottom-*', 'y0-1-0', 'y0-2-0', 'y0-1-1', 'y0-2-1'] },
    frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 2, purlin_section: 'SHS50x50x3.0', purlin_spacing_m: 1.5 }, joint_m: 0.012, total: 0.6833, after: 0.9754, limited: null,
    say: 'supports low with purlin_section CHS88.9x4.0 in place of SHS50x50x3.0', follow: { supports: 'low', purlin_section: 'CHS88.9x4.0' },
    worst: /^y1-2-1:t1 deflects 12435 mm against 69 mm \(preliminary\) over a span of 17\.19 m: supports perimeter holds every node of the boundary loop, the opening's jambs and head included \(up to 2\.33 m above the lowest support\)/ },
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
    assert.match(early.fix, new RegExp(`Built from the design's own inputs and judged again \\(frame only, no panels laid: the purlin rows read 1 and no critical row falls to 0; panels_set gives the total\\): frame_set ${(p.early?.say ?? p.say ?? 'supports low').replace(/\./g, '\\.')}; keep perimeter only where those edges are physically supported$`));
    await call(ws, 'panels_set', { design: 'pavilion', sheet, joint_m: p.joint_m });
    const card = await call(ws, 'design_score', { design: 'pavilion' });
    assert.equal(card.total, p.total); assert.equal(card.accepted, 'no');
    const named = `Built from the design's own inputs and judged again: frame_set ${p.say ?? 'supports low'} (judged ${p.after}, accepted${p.limited ? `, limited by ${p.limited}` : ''}); keep perimeter only where those edges are physically supported`;
    const deflection = fixOf(card, 'prelim-purlin-deflection')!;
    assert.match(deflection, p.worst); assert.ok(deflection.endsWith(`rests on no rib. ${named}`), deflection);
    assert.doesNotMatch(deflection, /deeper section/);
    if (fixOf(card, 'prelim-purlin-bending')) assert.ok(fixOf(card, 'prelim-purlin-bending')!.endsWith(named));
    // the agent follows the frame-only reply where it differs from the card's (191734): accepted at its total, and the judge's own runner reads the same
    const checked = async (total: number, limited: string | null) => {
      const exported = await call(ws, 'design_export', { design: 'pavilion', format: 'json' }), file = join(ws, exported.files[0].path);
      const run = JSON.parse(execFileSync('node', ['judge/check-run.mjs', '--suite', 'design', '--input', file, '--profile', 'robotic-forming', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, NODE_TEST_CONTEXT: undefined } }));
      const [report] = run.reports; assert.equal(report.total, total); assert.equal(report.accepted, true); assert.equal(report.limited_by, limited); assert.deepEqual(run.absolute, []);
    };
    if (p.early) {
      await call(ws, 'frame_set', { design: 'pavilion', ...p.frame, ...p.early.follow });
      const early = await call(ws, 'design_score', { design: 'pavilion' });
      assert.equal(early.total, p.early.total); assert.equal(early.accepted, 'yes'); assert.equal(early.limited_by, null); await checked(p.early.total, null);
    }
    // the agent follows the reply
    await call(ws, 'frame_set', { design: 'pavilion', ...p.frame, supports: 'low', ...p.follow });
    const after = await call(ws, 'design_score', { design: 'pavilion' });
    assert.equal(after.total, p.after); assert.equal(after.accepted, 'yes'); assert.equal(after.limited_by, p.limited);
    // the exported design, scored by the judge's own runner, reads the total the reply gave (checked, above)
    if (!p.then) { assert.equal(fixOf(after, 'prelim-purlin-deflection'), undefined); assert.equal(fixOf(after, 'prelim-purlin-bending'), undefined); await checked(p.after, p.limited); return; }
    await checked(p.after, p.limited);
    // 191734 and 193103 after the first change: the ribs that carry the landing lines still read above 1, and the reply names the next change, accepted, which the agent follows in turn
    assert.equal(fixOf(after, 'prelim-purlin-bending'), undefined);
    assert.ok(fixOf(after, 'prelim-purlin-deflection')!.endsWith(`Built from the design's own inputs and judged again: frame_set ${p.then.say} (judged ${p.then.total}, accepted)`), fixOf(after, 'prelim-purlin-deflection'));
    await call(ws, 'frame_set', { design: 'pavilion', ...p.frame, supports: 'low', ...p.follow, ...p.then.follow });
    const last = await call(ws, 'design_score', { design: 'pavilion' });
    assert.equal(last.total, p.then.total); assert.equal(last.accepted, 'yes');
    await checked(p.then.total, last.limited_by);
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
  const reg = await registry(), p = PILOTS[0]!;
  // the same pavilion held at the ground (supports low), with its purlins in SHS50x50x3.0 at 2 m: the screen picks the lightest section that meets the ratios (CHS88.9x4.0, 8.38 kg/m, before SHS75x75x4.0 at 8.49), and the design built with it is the pilot's own, accepted with its roof lines still at 1.25 (limited by prelim-purlin-deflection)
  const spec = { id: 'q', name: 'q', profile: 'robotic-forming', surface: p.surface, frame: { ...p.frame, supports: 'low', purlin_section: 'SHS50x50x3.0' }, panels: { sheet, joint_m: p.joint_m } } as Spec;
  const doc = buildDoc(spec, reg);
  const card = { rows: [{ id: 'prelim-purlin-deflection', status: 'ok', score: 0.5, evidence: { worst: doc.frame.members.find(m => m.role === 'purlin')!.id, deflection_mm: 60, allowed_mm: 50 } }] };
  const text = await purlinLever(doc, card);
  assert.match(text!, /^\. Built from the design's own inputs and judged again: frame_set purlin_section CHS88\.9x4\.0 in place of SHS50x50x3\.0 \(judged 0\.9119, accepted, limited by prelim-purlin-deflection\)$/);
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
