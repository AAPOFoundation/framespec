import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registry } from '../../core/src/design.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreArchitecture, scoreDesign } from '../../../judge/lib/score.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = join(root, '.agent-work/w2');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'tests-'));
const reg = await registry();
function wire(ws: string, calls: [string, object][]) {
  const input = calls.map(([name, args], i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1,
    method: 'tools/call', params: { name, arguments: args } })).join('\n') + '\n';
  const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws],
    { input, encoding: 'utf8', timeout: 180000, maxBuffer: 4 << 20 });
  assert.equal(child.error, undefined); assert.equal(child.status, 0, child.stderr); assert.equal(child.stderr, '');
  const replies = child.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(replies.map(r => r.id), calls.map((_, i) => i + 1));
  return replies.map(r => r.result);
}
const value = (reply: any) => { assert.equal(reply.isError, undefined, reply.content[0].text); return JSON.parse(reply.content[0].text); };
function build(brief: object) {
  const ws = mkdtempSync(join(run, 'ws-'));
  const replies = wire(ws, [['brief_set', { brief }], ['design_export', { format: 'json' }]]);
  const reply = value(replies[0]), exported = value(replies[1]);
  const doc = JSON.parse(readFileSync(join(ws, exported.files.find((f: any) => f.path.endsWith('design.json')).path), 'utf8'));
  assert.deepEqual(doc.brief, brief); assert.deepEqual(doc.spec.brief, brief);
  return { ws, reply, doc };
}

await test('a dome brief without an entrance covers its crown and passes the independent panel checks', async () => {
  const { reply, doc } = build({ use: 'shelter', form: ['dome'], area_m2: 32 });
  assert.equal(reply.score.accepted, 'yes'); assert.equal(reply.architecture.accepted, 'yes');
  assert.equal(Object.hasOwn(doc.brief_measured, 'headroom_m'), false, 'ordinary default retains the existing record');
  const score = await scoreDesign(doc, loadContext({ root, profile: doc.profile }));
  for (const id of ['panel-overlap', 'panel-coverage', 'panel-claims', 'panel-surface-deviation', 'crown-cap']) {
    const row = score.rows.find((r: any) => r.id === id);
    assert.equal(row?.score, 1, JSON.stringify(row));
  }
});

await test('a dome brief fits a spherical cap to stated usable area and maximum height', () => {
  const brief = { use: 'shelter', form: ['dome'], area_m2: 42, headroom_m: 2.1, height_max_m: 3.3 };
  const { reply, doc } = build(brief);
  assert.equal(reply.score.accepted, 'yes'); assert.equal(reply.architecture.accepted, 'yes');
  assert.equal(Object.hasOwn(doc.brief_measured, 'headroom_m'), false, 'stated headroom retains the existing record');
  assert.equal(reply.fields.area_m2.met, true); assert.equal(reply.fields.height_max_m.met, true);
  const measured = reg.get('massing').api!.measure(doc, brief);
  assert.ok(measured.height_m <= brief.height_max_m + 0.005);
  assert.ok(Math.abs(measured.usable_m2 - brief.area_m2) <= 0.01);
  const segment = reg.get('curve').api!.segmentsOf(doc.surface.profile)[0];
  const radial_m = Math.sqrt(segment.radius_m ** 2 - (brief.headroom_m - segment.centre[1]) ** 2);
  assert.ok(Math.abs(Math.PI * radial_m ** 2 * doc.surface.sweep_deg / 360 - brief.area_m2) < 1e-8);
});

await test('a stated height limit lowers only unstated default headroom and explains the rule', async () => {
  const brief = { use: 'room', area_m2: 15, height_max_m: 2.45 };
  const { ws, reply, doc } = build(brief);
  assert.equal(reply.fields.height_max_m.met, true); assert.equal(reply.fields.area_m2.met, true);
  assert.ok(doc.brief_measured.height_m <= brief.height_max_m + 0.005);
  assert.equal(doc.brief.headroom_m, undefined);
  assert.match(reply.defaults.headroom_m.rule, /height_max_m.*0\.30/);
  assert.equal(reply.defaults.headroom_m.value, 2.15);
  assert.equal(doc.brief_measured.headroom_m, 2.15, 'export discloses the effective headroom');
  assert.equal(doc.brief_measured.headroom_m, reply.defaults.headroom_m.value);
  const architecture = await scoreArchitecture(doc, loadContext({ root, profile: doc.profile }));
  assert.equal(architecture.accepted, true);
  for (const id of ['brief-headroom', 'brief-floor-area']) {
    const row = architecture.rows.find((r: any) => r.id === id);
    assert.equal(row?.status, 'ok');
    assert.ok(Math.abs(row.evidence.headroom_m - doc.brief_measured.headroom_m) < 1e-12,
      `${id} evidence agrees with the disclosed effective headroom`);
  }
  const measured = reg.get('massing').api!.measure(doc, { ...brief, headroom_m: 2.15 });
  assert.deepEqual(doc.brief_measured, { ...JSON.parse(JSON.stringify(measured)), headroom_m: 2.15 },
    'exported measures use and disclose the lowered default');
  const [refused, exported] = wire(ws, [['brief_set', { brief: { headroom_m: 2.4 } }], ['design_export', { format: 'json' }]]);
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /use 2\.70 to 20\.00/);
  const saved = JSON.parse(readFileSync(join(ws, value(exported).files.find((f: any) => f.path.endsWith('design.json')).path), 'utf8'));
  assert.deepEqual(saved, doc, 'a stated headroom conflict leaves the saved design unchanged');
});

await test('an explicitly stated headroom is preserved and allowed ranges have two decimals', () => {
  const api = reg.get('brief').api!;
  assert.throws(() => api.merge({ use: 'room', headroom_m: 2.4 }, { height_max_m: 2.45 }), /use 2\.70 to 20\.00/);
  assert.throws(() => api.merge(undefined, { use: 'room', height_max_m: 2 }), /use 2\.10 to 20\.00/);
});
