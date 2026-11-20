import test from 'node:test';
import assert from 'node:assert/strict';
import { linkSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign, scoreProfiles, scoreSummary } from '../../../judge/lib/score.mjs';
import { registry } from '../../core/src/design.ts';
import { problemPanels } from '../../core/src/modules/export/problems.ts';
import { definitions, instructions, capabilities } from '../src/tools/index.ts';
import { conciseFix } from '../src/reply.ts';
import { writeExports } from '../src/store.ts';
import { call, document, jobRun, jobsFile, root, sha, tree, workspace } from './helpers.ts';

const fault = (pattern: RegExp) => (error: Error) => {
  assert.match(error.message, /^[a-z]+_[a-z]+\.[A-Za-z0-9_.\[\]]+: .+; .+/);
  assert.match(error.message, pattern); assert.ok(Buffer.byteLength(error.message) <= 300); return true;
};

test('eight discoverable tools advertise bounded schemas, defaults and all surface capabilities', () => {
  assert.deepEqual(definitions.map(d => d.name), ['design_new', 'frame_set', 'panels_set', 'design_score',
    'design_describe', 'catalog_find', 'design_export', 'brief_set']);
  assert.deepEqual(capabilities, ['extrude', 'segmental', 'three_centred', 'revolve', 'patch', 'formfind', 'cage', 'cage-skin']);
  assert.ok(Buffer.byteLength(instructions) <= 600);
  assert.ok(Buffer.byteLength(JSON.stringify(definitions)) + Buffer.byteLength(instructions) <= 9000);
  for (const def of definitions) {
    assert.ok(Buffer.byteLength(def.description) >= 40 && Buffer.byteLength(def.description) <= 320);
    assert.equal((def.inputSchema as any).additionalProperties, false);
  }
});

for (const job of jobsFile.jobs) test(`${job.id}: five calls, all edit scores agree with the judge, all exports use the module`, async () => {
  const ws = workspace(), reg = await registry();
  let last: any;
  for (const [tool, args] of job.steps) {
    last = await call(ws, tool, args);
    if (['design_new', 'frame_set', 'panels_set'].includes(tool)) {
      const doc = await document(ws), ctx = loadContext({ root, profile: doc.profile });
      const expected = scoreSummary(await scoreDesign(doc, ctx));
      const { stage_score, panel_support, ...reported } = last.score;
      assert.deepEqual(reported, { ...expected, worst: expected.worst.map((r: any) => ({ ...r, fix: conciseFix(r.fix) })), accepted: expected.accepted ? 'yes' : 'no',
        scope: 'fabrication only; not a strength check' });
    }
  }
  const doc = await document(ws), ctx = loadContext({ root, profile: doc.profile });
  const card = await scoreDesign(doc, ctx), described = await call(ws, 'design_score');
  assert.equal(last.total, card.total); assert.equal(last.accepted, card.accepted ? 'yes' : 'no'); assert.equal(last.limited_by, card.limited_by);
  assert.equal(card.accepted, true);
  if (job.id === 'free') {
    const conventional = await scoreDesign(doc, loadContext({ root, profile: 'conventional-2026' }));
    assert.equal(conventional.accepted, false);
    assert.ok(conventional.rows.some((r: any) => r.id === conventional.limited_by && r.score < 1));
    const reported = described.profiles['conventional-2026'];
    assert.equal(reported.total, conventional.total); assert.equal(reported.limited_by, conventional.limited_by);
  }
  for (const [id, expected] of Object.entries((await scoreProfiles(doc, { root })).profiles)) {
    const { total, accepted, limited_by } = described;
    const reported = id === described.profile ? { total, accepted, limited_by } : described.profiles[id];
    assert.deepEqual(reported, { ...(expected as object), accepted: (expected as any).accepted ? 'yes' : 'no',
      ...(id === described.profile ? {} : { scope: 'fabrication only; not a strength check' }) });
  }
  assert.deepEqual(described.checks, card.rows.filter((r: any) => r.status !== 'n/a').map((r: any) =>
    ({ id: r.id, score: r.score, ...(r.id.startsWith('prelim-') ? { preliminary: true } : {}), ...(r.score < 1 ? { fix: conciseFix(r.fix) } : {}) })));
  for (const format of ['json', 'schedule', 'dxf', 'svg']) {
    const output = await call(ws, 'design_export', { format, out: format });
    const expected = [...reg.get('export').api!.formats[format](doc),
      reg.get('export').api!.preview(doc, { total: card.total, problems: await problemPanels(doc, ctx, card) })];
    const folder = `designs/${job.id}/exports/${format}`;
    assert.deepEqual(readdirSync(join(ws, folder)).sort(), expected.map((file: any) => file.name).sort());
    const metadata = expected.map((file: any) => {
      const path = `${folder}/${file.name}`, bytes = readFileSync(join(ws, path));
      assert.equal(bytes.toString(), file.text);
      assert.match(bytes.toString(), /Not certified/);
      return { path, bytes: bytes.length, sha256: sha(bytes) };
    });
    const expectedFiles = metadata.filter((file: any) => !file.path.endsWith('.nc1'));
    const names = expected.map((file: any) => file.name).filter((name: string) => name.endsWith('.nc1')).sort();
    if (names.length) {
      const bytes = Buffer.concat(names.map((name: string) => readFileSync(join(ws, folder, name))));
      expectedFiles.splice(metadata.findIndex((file: any) => file.path.endsWith('.nc1')), 0,
        { path: `${folder}/*.nc1`, count: names.length, bytes: bytes.length, sha256: sha(bytes) });
    }
    assert.deepEqual(output.files, expectedFiles);
    assert.deepEqual(await call(ws, 'design_export', { format, out: format }), output);
  }
});

for (const refusal of jobsFile.refusals) test(`refusal: ${refusal.id} teaches without changing state`, async () => {
  const { ws } = await jobRun(), before = tree(ws);
  await assert.rejects(call(ws, refusal.tool, refusal.args), fault(new RegExp(refusal.mentions)));
  assert.deepEqual(tree(ws), before);
});

test('exported spec recreates the same hash under another name', async () => {
  const { ws, results } = await jobRun(), doc = await document(ws);
  const copy = await call(ws, 'design_new', { name: 'copy', spec: doc.spec });
  assert.equal(copy.hash, results.at(-1).hash);
  const stored = JSON.parse(readFileSync(join(ws, 'designs/copy/state.json'), 'utf8'));
  assert.deepEqual(stored, { ...doc.spec, id: 'copy' }); assert.equal(stored.framespec, undefined);
});

test('absent or ambiguous design selection teaches explicit names; replacing one preserves the other', async () => {
  const ws = workspace(), args = jobsFile.jobs[0].steps[0][1];
  await assert.rejects(call(ws, 'design_score'), fault(/no designs.*design_new/));
  await call(ws, 'design_new', args);
  await call(ws, 'design_new', { ...args, name: 'second' });
  await assert.rejects(call(ws, 'design_score'), fault(/second.*vault/));
  assert.equal((await call(ws, 'design_score', { design: 'second' })).id, 'second');
  const before = readFileSync(join(ws, 'designs/second/state.json'), 'utf8');
  await assert.rejects(call(ws, 'design_new', args), fault(/replace: true/));
  await call(ws, 'design_new', { ...args, replace: true });
  assert.equal(readFileSync(join(ws, 'designs/second/state.json'), 'utf8'), before);
});

test('generated names fill the first vacant design-N slot deterministically', async () => {
  const ws = workspace(), surface = jobsFile.jobs[0].steps[0][1].surface;
  assert.equal((await call(ws, 'design_new', { surface })).id, 'design-1');
  await call(ws, 'design_new', { name: 'design-3', surface });
  assert.equal((await call(ws, 'design_new', { surface })).id, 'design-2');
});

test('reads and repeated edits preserve all bytes and identity', async () => {
  const { ws, results } = await jobRun(), before = tree(ws);
  const frame = await call(ws, 'frame_set', jobsFile.jobs[0].steps[1][1]);
  await call(ws, 'design_score'); await call(ws, 'design_describe');
  assert.equal(frame.hash, results.at(-1).hash); assert.deepEqual(tree(ws), before);
});

for (const list of ['members', 'panels', 'types']) test(`${list}: pages cover each row once and end at null`, async () => {
  const { ws } = await jobRun(), rows: any[] = []; let offset = 0, total = 0;
  do {
    const page = await call(ws, 'design_describe', { list, offset, limit: 3 });
    assert.ok(page.rows.length <= 3); rows.push(...page.rows); total = page.total; offset = page.next_offset;
  } while (offset !== null);
  assert.equal(rows.length, total);
  assert.equal(new Set(rows.map(row => row.id ?? `${row.kind}:${row.type}`)).size, total);
  const beyond = await call(ws, 'design_describe', { list, offset: total + 1 });
  assert.deepEqual(beyond.rows, []); assert.equal(beyond.next_offset, null);
  assert.ok((await call(ws, 'design_describe', { list, limit: 40 })).rows.length <= 40);
});

test('all catalogue kinds retain provenance and require attribution for checked data', async () => {
  const ws = workspace();
  for (const kind of ['sections', 'sheets', 'limits', 'profiles']) {
    const output = await call(ws, 'catalog_find', { kind });
    assert.ok(output[kind].length);
    for (const row of output[kind]) {
      assert.equal(typeof row.verified, 'boolean'); assert.ok(row.source.length >= 8);
      if (row.verified) { assert.ok(row.checked_by); assert.ok(row.checked_on); }
    }
  }
  const base = JSON.parse(readFileSync(join(root, 'data/limits.json'), 'utf8'));
  const limits = await call(ws, 'catalog_find', { kind: 'limits' });
  for (const row of limits.limits.filter((r: any) => r.profile === 'base')) {
    const stored = row.name.split('.').reduce((node: any, key: string) => node[key], base);
    assert.equal(row.verified, stored.verified); assert.equal(row.source, stored.source);
  }
  const filtered = await call(ws, 'catalog_find', { family: 'CHS' });
  assert.ok(filtered.sections.every((s: any) => s.family === 'CHS'));
  await assert.rejects(call(ws, 'catalog_find', { kind: 'sheets', family: 'CHS' }), fault(/family.*sections/));
});

test('nested unknown keys and malformed pagination are refused with bounded fixes', async () => {
  const { ws } = await jobRun();
  for (const args of [{ limit: 41 }, { offset: -1 }, { offset: 0.5 }, { offset: '0' }, { limit: NaN }, { list: 'unknown' }]) {
    await assert.rejects(call(ws, 'design_describe', args), fault(/design_describe\./));
  }
  const args = structuredClone(jobsFile.jobs[0].steps[0][1]); args.name = 'bad'; args.surface.arch.colour = 'blue';
  await assert.rejects(call(ws, 'design_new', args), fault(/surface.arch.colour.*span_m/));
  await assert.rejects(call(ws, 'design_new', { surface: args.surface, spec: {} }), fault(/design_new\./));
  await assert.rejects(call(ws, 'panels_set', { sheet: 'ok', ['x'.repeat(1000)]: true }), fault(/unknown argument/));
});

test('path escapes, symlink parents and hard-linked state cannot write outside the workspace', async () => {
  const parent = workspace(), ws = join(parent, 'ws'), outside = join(parent, 'outside');
  mkdirSync(ws); mkdirSync(outside); writeFileSync(join(outside, 'sentinel'), 'untouched');
  const original = tree(outside), args = jobsFile.jobs[0].steps[0][1];
  await call(ws, 'design_new', args);
  for (const out of ['../escape', '/absolute', 'a/b', '', 'A', 'a'.repeat(41)]) {
    await assert.rejects(call(ws, 'design_export', { format: 'json', out }), fault(/out/));
  }
  symlinkSync(outside, join(ws, 'designs/vault/exports'));
  await assert.rejects(call(ws, 'design_export', { format: 'json' }), fault(/(?:out|name): linked/));
  const linked = join(parent, 'linked'); mkdirSync(linked); symlinkSync(outside, join(linked, 'designs'));
  await assert.rejects(call(linked, 'design_new', args), fault(/(?:out|name): linked/));
  const hard = join(parent, 'hard'); mkdirSync(join(hard, 'designs/vault'), { recursive: true });
  linkSync(join(outside, 'sentinel'), join(hard, 'designs/vault/state.json'));
  await assert.rejects(call(hard, 'design_new', { ...args, replace: true }), fault(/(?:out|name): linked/));
  await assert.rejects(call(ws, 'design_new', { ...args, name: '../escape' }), fault(/name/));
  assert.deepEqual(tree(outside), original);
});

test('export manifest preflight rejects unsafe or duplicate filenames before writing', () => {
  const ws = workspace();
  for (const files of [[{ name: '../escape', content: 'no' }], [{ name: 'ok', content: 'a' }, { name: 'ok', content: 'b' }]]) {
    assert.throws(() => writeExports(ws, 'vault', 'latest', files), /design_export.format/);
    assert.deepEqual(tree(ws), {});
  }
  const files = writeExports(ws, 'vault', '0', [{ name: 'raw.bin', content: new Uint8Array([1, 2, 3]) }]);
  assert.equal(files[0].bytes, 3); assert.ok(!relative(ws, join(ws, files[0].path)).startsWith('..'));
});
