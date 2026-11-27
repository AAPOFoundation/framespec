import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadContext, runCheck } from '../../../judge/lib/api.mjs';
import { scoreDesign } from '../../../judge/lib/score.mjs';
const { applyOps } = await import(new URL('../../../judge/lib/cases.mjs', import.meta.url).href);
const { beams } = await import(new URL('../../../judge/lib/prelim.mjs', import.meta.url).href);
const { default: check } = await import(new URL('../../../judge/checks/design/prelim-purlin-deflection.mjs', import.meta.url).href);
const { mutantsOf } = await import(new URL('../../../judge/mutate.mjs', import.meta.url).href);
const { wholeFrameRows } = await import(new URL('../../../judge/lib/wholeframe.mjs', import.meta.url).href);
import { registry } from '../../core/src/design.ts';
import { DEFLECTION_MARGIN } from '../../core/src/deflection-margin.ts';
import { candidateScore, scored } from '../src/scoring.ts';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const cases = read('../../../judge/fixtures/design/prelim-purlin-deflection.cases.json');
const context = () => loadContext({ data: new URL('../../../judge/fixtures/data', import.meta.url).pathname });
const document = (c: any) => applyOps(read(`../../../judge/fixtures/design/base/${c.base}.json`), c.ops);
const ratio = (doc: any, ctx: any) => Math.max(...beams(doc, ctx).filter((b: any) => b.arch && b.kind === 'span' &&
  (!b.landing || b.one_way) && b.ends.every((e: string) => e === 'support')).map((b: any) => b.deflection / b.allowed));

for (const id of ['bad-fj35-vault-rib-just-within-limit', 'bad-fj36-vault-gable-ribs-within-limit']) {
  test(`R62: unchanged ${id} is refused; reverting to 1 misses it`, async () => {
    const c = cases.find((c: any) => c.id === id), doc = document(c), ctx = context();
    assert.ok(ratio(doc, ctx) > 0.89 && ratio(doc, ctx) <= 1, '.agent-work/MEASURE.md interval');
    const row = await runCheck(check, doc, ctx), card = await scoreDesign(doc, ctx);
    assert.equal(row.status, 'ok'); assert.equal(row.score, c.score); assert.equal(row.evidence.footed_over, 2);
    if (id.includes('fj36')) assert.equal(row.evidence.one_way_over, 2);
    assert.equal(card.accepted, false); assert.match(row.fix, /over the interim limit of 0\.89 of the allowed deflection; preliminary/);
    const reverted = structuredClone(ctx.thresholds); reverted.checks[check.id].params.footed_hard_ratio = 1;
    assert.equal((await runCheck(check, structuredClone(doc), { ...ctx, thresholds: reverted })).score, 1);
  });
}

test('R62: new 0.8890384055 footed control stays accepted and reads the parameter', async () => {
  const c = cases.find((c: any) => c.id === 'good-r62-footed-just-under-interim-limit'), doc = document(c), ctx = context();
  assert.ok(Math.abs(ratio(doc, ctx) - 0.8890384055) < 1e-9);
  assert.equal((await runCheck(check, doc, ctx)).score, 1); assert.equal((await scoreDesign(doc, ctx)).accepted, true);
  const tighter = structuredClone(ctx.thresholds); tighter.checks[check.id].params.footed_hard_ratio = 0.88;
  assert.ok((await runCheck(check, structuredClone(doc), { ...ctx, thresholds: tighter })).score < 0.5);
});

test('R62: an arch-only frame in the margin band is refused instead of n/a', async () => {
  const doc = read('../../../judge/fixtures/design/base/rationalise-s21-va5.json'), ctx = context();
  doc.frame.members = doc.frame.members.filter((m: any) => m.shape === 'arc');
  assert.ok(ratio(doc, ctx) > 0.89 && ratio(doc, ctx) < 1);
  const row = await runCheck(check, doc, ctx);
  assert.equal(row.status, 'ok'); assert.equal(row.score, 0.2); assert.equal(row.evidence.beams, 0);
  assert.equal(row.evidence.footed_over, 2); assert.match(row.fix, /interim limit/);
});

test('R62: ordinary beam and landed roller ramp readings are unchanged', async () => {
  for (const id of ['good-vault', 'graded-fj36-landed-cage-head-keeps-ramp', 'graded-fj35-roller-arch-keeps-ramp']) {
    const c = cases.find((c: any) => c.id === id), ctx = context(), doc = document(c);
    const reverted = structuredClone(ctx.thresholds); reverted.checks[check.id].params.footed_hard_ratio = 1;
    assert.deepEqual(await runCheck(check, doc, ctx), await runCheck(check, doc, { ...ctx, thresholds: reverted }));
  }
});

test('R62: product and shared check-run scoring agree on unchanged product documents', async () => {
  const doc = read('../../../judge/fixtures/design/base/rationalise-s21-va5.json');
  const ctx = loadContext({ profile: doc.profile ?? 'conventional-2026' });
  assert.deepEqual(await candidateScore(doc, ctx.profile.id), await scoreDesign(doc, ctx, { reading: 'beam' }));
  assert.deepEqual(await scored(doc, ctx.profile.id), await scoreDesign(doc, ctx));
});

test('R62: limit-revert mutant is registered and turns the seeded refusal into a missed fault', async () => {
  const source = readFileSync(new URL('../../../judge/checks/design/prelim-purlin-deflection.mjs', import.meta.url), 'utf8');
  const mutant = mutantsOf(source).find((m: any) => m.kind === 'footed-limit-revert');
  assert.ok(mutant); assert.equal(mutant.to, '1');
  const text = mutant.text.replaceAll("'../../lib/", `'${new URL('../../../judge/lib/', import.meta.url).href}`);
  const reverted = (await import('data:text/javascript;base64,' + Buffer.from(text).toString('base64'))).default;
  const c = cases.find((c: any) => c.id === 'bad-fj35-vault-rib-just-within-limit');
  assert.equal((await runCheck(reverted, document(c), context())).score, 1);
  assert.equal((await runCheck(check, document(c), context())).score, c.score);
});

test('R62: each export notice contains the exact margin once, without changing the input document', async () => {
  const reg = await registry(), api = reg.get('export').api!, doc = read('../../../judge/fixtures/design/base/vault-good.json');
  const before = JSON.stringify(doc), expected = "Purlin and rib deflection use an interim margin: footed members are refused above 0.89 of the allowed deflection, pending an engineer's figure (preliminary).";
  assert.equal(DEFLECTION_MARGIN, expected);
  assert.equal(api.formats.schedule(doc).map((f: any) => f.text).join('\n').split(expected).length - 1, 1, 'once in the whole schedule pack');
  const files = [...api.formats.json(doc), ...api.formats.schedule(doc).filter((f: any) => f.name === 'members.csv'),
    ...api.formats.dxf(doc), ...api.formats.svg(doc), api.preview(doc, { total: 1, accepted: true, bar: 0.8, problems: {} })];
  for (const f of files) {
    const text = f.text.replaceAll('&apos;', "'").replaceAll('&#39;', "'");
    assert.equal(text.split(expected).length - 1, 1, f.name);
  }
  assert.equal(JSON.parse(api.formats.json(doc)[0].text).interim_deflection_margin, expected);
  assert.equal(JSON.stringify(doc), before);
});

const wholeFrameCases = read('../../../judge/fixtures/design/_suite.cases.json')
  .filter((c: any) => c.id.startsWith('r62-whole-frame-'));
const wholeFrameContext = (c: any) => loadContext({
  data: new URL(`../../../judge/fixtures/${c.data}/`, import.meta.url).pathname, profile: c.profile,
});

for (const c of wholeFrameCases) {
  test(`R62: ${c.id} matches the measured whole-frame boundary`, async () => {
    const doc = document(c), ctx = wholeFrameContext(c), raw = await runCheck(check, doc, ctx);
    const card = await scoreDesign(doc, ctx), row = card.rows.find((r: any) => r.id === check.id);
    assert.equal(raw.evidence.footed_over, 9);
    assert.equal(card.total, c.score, '.agent-work/MEASURE.md whole-frame margin');
    assert.equal(card.accepted, c.kind === 'good');
    const maximum = row.evidence.whole_frame_maximum_ratio, hardRatio = ctx.thresholds.checks[check.id].params.footed_hard_ratio;
    if (c.kind === 'bad') {
      assert.ok(maximum > hardRatio && maximum < 1);
      assert.equal(row.score, raw.score); assert.equal(row.evidence.reading, null);
      assert.equal(row.fix, raw.fix);
      const relaxed = structuredClone(ctx.thresholds); relaxed.checks[check.id].params.footed_hard_ratio = 1;
      assert.equal(wholeFrameRows(doc, { ...ctx, thresholds: relaxed }, [raw])[0].score, 1);
    } else {
      assert.ok(maximum > hardRatio - 0.002 && maximum < hardRatio);
      assert.equal(row.score, 1); assert.equal(row.evidence.reading, 'whole-frame');
      const tighter = structuredClone(ctx.thresholds); tighter.checks[check.id].params.footed_hard_ratio = 0.88;
      assert.equal(wholeFrameRows(doc, { ...ctx, thresholds: tighter }, [raw])[0].score, raw.score);
    }
  });
}

test('R62: the unchanged cage capture retains its passing whole-frame reading', async () => {
  const c = wholeFrameCases[0], doc = document({ ...c, ops: [] }), ctx = loadContext({ profile: c.profile });
  const card = await scoreDesign(doc, ctx), row = card.rows.find((r: any) => r.id === check.id);
  assert.ok(Math.abs(ratio(doc, ctx) - 0.9963829102001798) < 1e-12);
  assert.equal(row.evidence.footed_over, 5);
  assert.equal(row.evidence.whole_frame_maximum_ratio, 0.24868230945412126);
  assert.equal(row.evidence.reading, 'whole-frame'); assert.equal(card.total, 0.9759); assert.equal(card.accepted, true);
  assert.deepEqual(await scored(doc, ctx.profile.id), card);
});

test('R62: whole-frame bending and deflection rows without footed-over members keep limit 1', async () => {
  const c = wholeFrameCases.find((c: any) => c.kind === 'bad'), doc = document(c), ctx = wholeFrameContext(c);
  const card = await scoreDesign(doc, ctx, { reading: 'beam' }), raw = card.rows.find((r: any) => r.id === check.id);
  const ordinary = { ...raw, evidence: { ...raw.evidence, footed_over: 0 } };
  const thresholds = structuredClone(ctx.thresholds); thresholds.checks[check.id].params.footed_hard_ratio = 0.01;
  assert.equal(wholeFrameRows(doc, { ...ctx, thresholds }, [ordinary])[0].score, 1);
  const bending = card.rows.find((r: any) => r.id === 'prelim-purlin-bending');
  assert.deepEqual(wholeFrameRows(doc, { ...ctx, thresholds }, [bending]), wholeFrameRows(doc, ctx, [bending]));
});

test('R62: whole-frame limit-revert mutant restores the seeded fault promotion', async () => {
  const source = readFileSync(new URL('../../../judge/lib/wholeframe.mjs', import.meta.url), 'utf8');
  const mutant = mutantsOf(source).find((m: any) => m.kind === 'footed-limit-revert');
  assert.ok(mutant); assert.equal(mutant.to, '1');
  const text = mutant.text.replaceAll("from './", `from '${new URL('../../../judge/lib/', import.meta.url).href}`);
  const reverted = await import('data:text/javascript;base64,' + Buffer.from(text).toString('base64'));
  const c = wholeFrameCases.find((c: any) => c.kind === 'bad'), doc = document(c), ctx = wholeFrameContext(c);
  const raw = await runCheck(check, doc, ctx);
  assert.equal(wholeFrameRows(doc, ctx, [raw])[0].score, raw.score);
  assert.equal(reverted.wholeFrameRows(doc, ctx, [raw])[0].score, 1);
});
