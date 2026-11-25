import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { registry } from '../../core/src/design.ts';
import { scoreArchitecture } from '../../../judge/lib/score.mjs';
import { loadContext } from '../../../judge/lib/api.mjs';
import { definitions, instructions, load } from '../src/tools/index.ts';
import { measures } from '../src/steering.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = join(root, '.agent-work/fs-steer');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'tests-'));
const briefs: [string, any][] = [
  ['b01', { use: 'studio', area_m2: 40, headroom_m: 2.4, form: ['vault'], openings: [{ id: 'door', kind: 'door', side: 'n' }] }],
  ['b02', { use: 'shelter', area_m2: 18, headroom_m: 2.1, form: ['vault'], site: { size_m: [5, 8], long_axis: 'ns' }, openings: [{ id: 'door', kind: 'door', side: 's' }] }],
  ['b06', { use: 'studio', area_m2: 50, headroom_m: 2.4, height_max_m: 4, form: ['shell'], openings: [{ id: 'door', kind: 'door', side: 's' }] }],
  ['b09', { use: 'room', area_m2: 30, headroom_m: 2.4, form: ['dome'], openings: [{ id: 'door', kind: 'door', side: 'e' }, { id: 'skylight', kind: 'skylight', side: 'top' }] }],
  ['b16', { use: 'pavilion', height_max_m: 4, site: { size_m: [8, 6] }, openings: [{ id: 'door', kind: 'door', side: 's' }, { id: 'window', kind: 'window', side: 'e' }] }],
  ['b17', { use: 'room', area_m2: 20, headroom_m: 2.4, height_max_m: 3.5, form: ['box'],
    openings: [{ id: 'door', kind: 'door', side: 's' }, { id: 'window', kind: 'window', side: 'e' }, { id: 'window-2', kind: 'window', side: 'w' }] }],
];
const reg = await registry();
const workspace = () => mkdtempSync(join(run, 'ws-'));
async function call(ws: string, tool: string, args: any) {
  const result: any = await (await load[tool]!()).default(args, { workspace: ws, tool });
  assert.ok(!(result instanceof Error), result.message);
  assert.equal(result.isError, undefined, JSON.stringify(result));
  return result;
}
async function exported(ws: string, out: string) {
  const reply = await call(ws, 'design_export', { format: 'json', out });
  const path = join(ws, reply.files.find((f: any) => f.path.endsWith('design.json')).path);
  return { reply, path, doc: JSON.parse(readFileSync(path, 'utf8')) };
}
const effectiveHeadroom = (b: any) => b.headroom_m ?? (['pavilion', 'shelter', 'kiosk'].includes(b.use) ? 2.1 : 2.4);
const size = (reply: any) => Buffer.byteLength(JSON.stringify(reply));
const near = (a: number, b: number, label: string) => assert.ok(Math.abs(a - b) <= 0.05 * Math.abs(b) + 0.005, `${label}: ${a} against ${b}`);
const results: any[] = [], equality: any[] = [];
// The CLI's instrument selftest starts its own tests; retain the owner's concurrency bound there too.
const preload = join(run, 'concurrency.mjs');
writeFileSync(preload, `import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
for (const method of ['spawn', 'spawnSync']) {
  const spawn = cp[method];
  cp[method] = (file, args, options) => spawn(file, args?.includes('--test') && !args.some(a => a.startsWith('--test-concurrency')) ?
    ['--test-concurrency=2', '--test-timeout=600000', ...args] : args, options);
}
syncBuiltinESMExports();
`);

for (const [id, brief] of briefs) await test(`${id}: exported fabrication and architecture totals equal the independent CLI`, async t => {
  const ws = workspace(), reply = await call(ws, 'brief_set', { design: id, brief }), ex = await exported(ws, 'base');
  assert.ok(size(reply) <= 1500, `${id}: ${size(reply)} bytes`);
  const cli = spawnSync(process.execPath, ['--import', preload, 'judge/check-run.mjs', '--suite', 'design', '--input', ex.path, '--profile', ex.doc.profile, '--json'],
    { cwd: root, encoding: 'utf8', timeout: 600000, maxBuffer: 16 << 20, env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
  writeFileSync(join(run, `${id}-cli.json`), cli.stdout);
  assert.equal(cli.error, undefined); const judged = JSON.parse(cli.stdout);
  assert.equal(judged.selftest.intact, true, 'instrument intact');
  const fabrication = judged.reports[0], architecture = fabrication.architecture;
  writeFileSync(join(run, `${id}-reply.json`), JSON.stringify(reply, null, 2));
  assert.ok(architecture, JSON.stringify(fabrication).slice(-1000));
  assert.equal(reply.score.total, fabrication.total); assert.equal(reply.score.limited_by, fabrication.limited_by);
  assert.equal(reply.architecture.total, architecture.total, JSON.stringify(architecture));
  assert.equal(reply.architecture.limited_by, architecture.limited_by);
  assert.equal(ex.reply.architecture.total, architecture.total);
  equality.push({ id, bytes: size(reply), fabrication_product: reply.score.total, fabrication_judge: fabrication.total,
    architecture_product: reply.architecture.total, architecture_judge: architecture.total, lock_intact: judged.lock.intact, absolute: judged.absolute });
  writeFileSync(join(run, 'equality.json'), JSON.stringify(equality, null, 2));
  t.diagnostic(JSON.stringify(equality.at(-1)));
  assert.equal(judged.lock.intact, true, judged.absolute.join('; '));
  assert.equal(reply.score.accepted, fabrication.accepted ? 'yes' : 'no');
  assert.equal(reply.architecture.accepted, architecture.accepted ? 'yes' : 'no');
});

for (const [id, original] of briefs.filter(([id]) => ['b01', 'b02', 'b09', 'b16'].includes(id))) {
  let sequence: string | undefined;
  for (const edit of ['taller', 'west', 'larger']) await test(`${id}: one call makes it ${edit}, preserving the other requirements`, async t => {
    if (!sequence) {
      sequence = workspace();
      // B01/B09 have no site in section 8. Supply a roomy plot for the steering sequence's final growth sentence.
      const brief = structuredClone(original); if (!brief.site) brief.site = { size_m: [12, 12] };
      await call(sequence, 'brief_set', { design: id, brief });
    }
    const ws = sequence, before = (await exported(ws, `before-${edit}`)).doc, m = before.brief_measured, brief = before.brief;
    const patch = edit === 'taller' ? { headroom_m: Number((effectiveHeadroom(brief) + 0.4).toFixed(1)) } :
      edit === 'west' ? { openings: [{ id: 'door', side: 'w' }] } : { area_m2: Number(((brief.area_m2 ?? m.usable_m2) * 1.2).toFixed(2)) };
    const reply = await call(ws, 'brief_set', { brief: patch }), after = (await exported(ws, `after-${edit}`)).doc, a = after.brief_measured;
    const judged = await scoreArchitecture(after, loadContext({ root }));
    assert.equal(judged.rows.find((r: any) => r.id === 'brief-honest').score, 1, `${id} ${edit}: honest exported measurements`);
    assert.equal(reply.architecture.total, judged.total);
    assert.ok(size(reply) <= 1500, `${id} ${edit}: ${size(reply)} bytes`);
    const expected = reg.get('brief').api!.merge(brief, patch); assert.deepEqual(after.brief, expected);
    near(a.usable_m2, edit === 'larger' ? (patch as any).area_m2 : m.usable_m2, 'usable area');
    assert.equal(effectiveHeadroom(after.brief), edit === 'taller' ? (patch as any).headroom_m : effectiveHeadroom(brief));
    assert.ok(a.usable_m2 > 0); assert.ok(a.site_overrun_m <= 0.0005);
    if (brief.height_max_m) assert.ok(a.height_m <= brief.height_max_m + 0.0005);
    if (brief.axis) assert.equal(a.axis, brief.axis);
    for (const word of brief.form ?? []) assert.equal(a.form[word], m.form[word]);
    for (const opening of expected.openings) {
      const found = a.openings.find((o: any) => o.id === opening.id);
      assert.equal(found.pass, true, opening.id); assert.equal(found.side, opening.side);
    }
    assert.deepEqual(after.spec.frame, before.spec.frame); assert.deepEqual(after.spec.panels, before.spec.panels);
    const oldMeasures: any = measures(before.brief, m), newMeasures: any = measures(after.brief, a);
    for (const key of Object.keys(oldMeasures)) if (JSON.stringify(oldMeasures[key]) !== JSON.stringify(newMeasures[key]))
      assert.deepEqual(reply.changes[key], [oldMeasures[key], newMeasures[key]], key);
    const rerun = workspace();
    await call(rerun, 'design_new', { name: id, spec: before.spec });
    const repeated = await call(rerun, 'brief_set', { brief: patch });
    assert.deepEqual(repeated, reply, 'same starting state and sentence give the same reply');
    const repeatedDoc = (await exported(rerun, 'after')).doc; assert.deepEqual(repeatedDoc, after);
    results.push({ id, edit, patch, bytes: size(reply), area_m2: a.usable_m2, headroom_m: effectiveHeadroom(after.brief), door: a.openings[0].side,
      site_overrun_m: a.site_overrun_m, fabrication: reply.score.total, architecture: reply.architecture.total });
    writeFileSync(join(run, 'steering.json'), JSON.stringify(results, null, 2)); t.diagnostic(JSON.stringify(results.at(-1)));
  });
}

await test('keep remeasures a hand-shaped surface and exposes failed brief rows plus a working repair', async () => {
  const ws = workspace(), brief = briefs[0]![1];
  await call(ws, 'brief_set', { design: 'hand', brief });
  const before = (await exported(ws, 'before')).doc;
  const surface = { ...before.spec.surface, length_m: before.spec.surface.length_m * 0.8 };
  const kept = await call(ws, 'design_new', { name: 'hand', replace: true, keep: true, surface, brief });
  const after = (await exported(ws, 'after')).doc, judged = await scoreArchitecture(after, loadContext({ root }));
  assert.deepEqual(after.brief, brief); assert.deepEqual(after.spec.frame, before.spec.frame); assert.deepEqual(after.spec.panels, before.spec.panels);
  assert.equal(kept.score.architecture.total, judged.total); assert.equal(kept.score.architecture.limited_by, 'brief-floor-area');
  assert.equal(kept.score.architecture.accepted, 'no');
  const scored = await call(ws, 'design_score', {}); assert.equal(scored.architecture.total, judged.total);
  const repaired = await call(ws, 'brief_set', { brief: {} }); assert.equal(repaired.architecture.accepted, 'yes');
  const tampered = { ...after, brief_measured: { ...after.brief_measured, usable_m2: 999 } };
  assert.equal(reg.get('brief').api!.score(tampered).rows.find((r: any) => r.id === 'brief-honest').score, 0);
});

await test('tool contract remains within 9000 bytes', t => {
  const bytes = Buffer.byteLength(JSON.stringify(definitions) + instructions); assert.ok(bytes <= 9000); t.diagnostic(`contract ${bytes} bytes`);
});

await test('a limiting fabrication row gets a ready-to-send frame repair that improves it', async () => {
  const ws = workspace();
  await call(ws, 'brief_set', { design: 'repair', brief: briefs[0]![1] });
  const before = (await exported(ws, 'base')).doc;
  await call(ws, 'frame_set', { ...before.spec.frame, purlin_section: 'SHS50x50x3.0', rib_spacing_m: 5 });
  const reply = await call(ws, 'brief_set', { brief: {} });
  assert.ok(size(reply) <= 1500, `${size(reply)} bytes`); assert.ok(reply.score.limited_by);
  assert.equal(reply.try?.tool, 'frame_set');
  const old = await call(ws, 'design_score', {}), fixed = await call(ws, reply.try.tool, reply.try.arguments);
  const next = await call(ws, 'design_score', {});
  const row = (card: any) => card.checks.find((r: any) => r.id === reply.score.limited_by).score;
  assert.ok(row(next) > row(old)); assert.ok(fixed.score.total > reply.score.total);
});
