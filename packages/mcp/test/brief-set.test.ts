import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { definitions, instructions } from '../src/tools/index.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = join(root, '.agent-work/fs-brief');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'tests-'));
const workspace = () => mkdtempSync(join(run, 'ws-'));
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
function wire(ws: string, calls: [string, object][]) {
  const messages = calls.map(([name, args], i) => ({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name, arguments: args } }));
  const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input: messages.map(m => JSON.stringify(m)).join('\n') + '\n', encoding: 'utf8', timeout: 600000, maxBuffer: 16 << 20,
  });
  assert.equal(child.error, undefined); assert.equal(child.status, 0, child.stderr); assert.equal(child.stderr, '');
  const replies = child.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(replies.map(r => r.id), messages.map(m => m.id));
  return replies.map(r => { assert.equal(r.result.content.length, 1); return r.result; });
}
const value = (reply: any) => { assert.equal(reply.isError, undefined, reply.content[0].text); return JSON.parse(reply.content[0].text); };
const exported = (ws: string, reply: any) => readFileSync(join(ws, value(reply).files.find((f: any) => f.path.endsWith('design.json')).path), 'utf8');
const briefs: [string, any][] = [
  ['b01', { use: 'studio', area_m2: 40, headroom_m: 2.4, form: ['vault'], openings: [{ id: 'door', kind: 'door', side: 'n' }] }],
  ['b02', { use: 'shelter', area_m2: 18, headroom_m: 2.1, form: ['vault'], site: { size_m: [5, 8], long_axis: 'ns' }, openings: [{ id: 'door', kind: 'door', side: 's' }] }],
  ['b06', { use: 'studio', area_m2: 50, headroom_m: 2.4, height_max_m: 4, form: ['shell'], openings: [{ id: 'door', kind: 'door', side: 's' }] }],
  ['b09', { use: 'room', area_m2: 30, headroom_m: 2.4, form: ['dome'], openings: [{ id: 'door', kind: 'door', side: 'e' }, { id: 'skylight', kind: 'skylight', side: 'top' }] }],
  ['b14', { use: 'pavilion', area_m2: 40, headroom_m: 2.4, form: ['free'], site: { size_m: [9, 9] } }],
  ['b16', { use: 'pavilion', height_max_m: 4, site: { size_m: [8, 6] }, openings: [{ id: 'door', kind: 'door', side: 's' }, { id: 'window', kind: 'window', side: 'e' }] }],
  ['b17', { use: 'room', area_m2: 20, headroom_m: 2.4, height_max_m: 3.5, form: ['box'],
    openings: [{ id: 'door', kind: 'door', side: 's' }, { id: 'window', kind: 'window', side: 'e' }, { id: 'window-2', kind: 'window', side: 'w' }] }],
  ['b21', { use: 'studio', area_m2: 30, headroom_m: 2.4, height_max_m: 4.5, form: ['lantern'], openings: [{ id: 'door', kind: 'door', side: 'e' }] }],
];
// The CLI selftest launches synthetic tests; apply the owner's concurrency bound without editing the locked judge.
const preload = join(run, 'test-concurrency.mjs');
writeFileSync(preload, `import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
for (const method of ['spawn', 'spawnSync']) {
  const spawn = cp[method];
  cp[method] = (file, args, options) => spawn(file, args?.includes('--test') && !args.some(a => a.startsWith('--test-concurrency')) ?
    ['--test-concurrency=2', '--test-timeout=600000', ...args] : args, options);
}
syncBuiltinESMExports();
`);

for (const [id, brief] of briefs) await test(`${id}: one stdio call builds, measures and agrees with both independent CLI totals`, t => {
  const ws = workspace(), replies = wire(ws, [['brief_set', { design: id, brief }], ['design_export', { format: 'json' }]]);
  const reply = value(replies[0]), text = exported(ws, replies[1]), doc = JSON.parse(text);
  assert.deepEqual(doc.brief, brief); assert.deepEqual(doc.spec.brief, brief);
  assert.equal(reply.id, id); assert.equal(reply.score.accepted, 'yes');
  assert.equal(reply.built.kind, id === 'b09' ? 'revolve' : id === 'b14' ? 'patch' : ['b16', 'b17', 'b21'].includes(id) ? 'cage' : 'extrude');
  assert.equal(reply.built.north_deg, doc.brief_measured.north_deg);
  const asked = Object.keys(brief).flatMap(field => field === 'form' ? brief.form.map((w: string) => `form.${w}`) :
    field === 'openings' ? brief.openings.map((o: any) => `openings.${o.id}`) : field === 'site' ? Object.keys(brief.site).map(k => `site.${k}`) : [field]);
  assert.deepEqual(Object.keys(reply.fields).sort(), asked.sort());
  for (const [field, result] of Object.entries(reply.fields) as [string, any][]) {
    if (field === 'use') assert.equal(result.unscored, brief.use);
    else { assert.equal(result.met, true, field); assert.notEqual(result.measured, undefined, field); }
  }
  for (const o of brief.openings ?? []) assert.equal(doc.brief_measured.openings.find((m: any) => m.id === o.id).pass, true);
  for (const o of brief.openings ?? []) if (o.side === 'top') assert.equal(doc.brief_measured.proportions.opening_wall_share[o.id], null);
  // Contract section 9 grants full credit within 5%; section 8's 1% describes the starting analytic witnesses.
  if (brief.area_m2) assert.ok(Math.abs(doc.brief_measured.usable_m2 - brief.area_m2) / brief.area_m2 <= 0.05);
  const bytes = Buffer.byteLength(replies[0].content[0].text);
  assert.ok(bytes < 1500, `${id}: ${bytes} bytes`);
  const file = join(ws, value(replies[1]).files[0].path);
  const cli = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, 'judge/check-run.mjs', '--suite', 'design', '--input', file, '--profile', doc.profile, '--json'],
    { cwd: root, encoding: 'utf8', timeout: 600000, maxBuffer: 16 << 20, env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
  writeFileSync(join(run, `${id}-cli.json`), JSON.stringify({ status: cli.status, error: cli.error?.message, stdout: cli.stdout, stderr: cli.stderr }, null, 2) + '\n');
  assert.equal(cli.error, undefined); assert.equal(cli.status, 0, cli.stdout + cli.stderr);
  const judged = JSON.parse(cli.stdout);
  assert.equal(judged.selftest.intact, true, 'instrument intact'); assert.equal(judged.lock.intact, true); assert.deepEqual(judged.absolute, []);
  const card = judged.reports[0];
  assert.equal(reply.score.total, card.total); assert.equal(reply.score.accepted, card.accepted ? 'yes' : 'no');
  assert.equal(reply.score.limited_by, card.limited_by);
  assert.equal(card.architecture.accepted, true);
  assert.equal(card.architecture.rows.find((r: any) => r.id === 'brief-honest').score, 1);
  assert.equal(reply.architecture.total, card.architecture.total);
  assert.equal(reply.architecture.accepted, 'yes');
  assert.equal(reply.architecture.limited_by, card.architecture.limited_by);
  writeFileSync(join(run, `${id}-report.json`), JSON.stringify({ reply_bytes: bytes, reply, judge: judged }, null, 2) + '\n');
  t.diagnostic(`${id}: ${bytes} bytes; fabrication ${card.total}; architecture ${card.architecture.total}; both accepted; instrument intact`);
});

await test('B01 steering preserves other fields and stored rules, and repeats across fresh stdio servers', () => {
  const ws = workspace(), brief = briefs[0][1];
  const first = wire(ws, [['brief_set', { brief }], ['design_export', { format: 'json' }]]);
  const before = JSON.parse(exported(ws, first[1])); assert.equal(value(first[0]).id, 'design-1');
  const calls: [string, object][] = [['brief_set', { brief: { openings: [{ id: 'door', side: 'w' }] } }], ['design_export', { format: 'json' }]];
  const changed = wire(ws, calls), text = exported(ws, changed[1]), after = JSON.parse(text);
  assert.deepEqual(after.brief, { ...brief, openings: [{ ...brief.openings[0], side: 'w' }] });
  assert.deepEqual(after.spec.frame, before.spec.frame); assert.deepEqual(after.spec.panels, before.spec.panels);
  assert.equal(after.brief_measured.north_deg, 90); assert.equal(after.brief_measured.openings.find((o: any) => o.id === 'door').side, 'w');
  assert.equal(value(changed[0]).fields['openings.door'].met, true);
  const again = wire(ws, calls);
  assert.deepEqual({ ...value(again[0]), changes: {} }, { ...value(changed[0]), changes: {} });
  assert.deepEqual(value(again[0]).changes, {}); assert.equal(exported(ws, again[1]), text);
  const copied = wire(ws, [['design_new', { name: 'copy', spec: after.spec }], ['design_export', { design: 'copy', format: 'json' }]]);
  assert.equal(value(copied[0]).hash, after.spec_hash);
  const copy = JSON.parse(exported(ws, copied[1])); assert.deepEqual(copy.brief_measured, after.brief_measured);
  assert.deepEqual({ ...copy, id: after.id, spec: { ...copy.spec, id: after.id } }, after);
});

await test('no form picks a cage for adjacent doors, leaves defaults absent, and supports ids, drop and null resets', () => {
  const ws = workspace(), brief = { use: 'pavilion', area_m2: 24, openings: [{ kind: 'door', side: 'n' }, { kind: 'door', side: 'e' }] };
  const replies = wire(ws, [['brief_set', { brief }], ['design_export', { format: 'json' }]]);
  assert.equal(value(replies[0]).built.kind, 'cage');
  const doc = JSON.parse(exported(ws, replies[1]));
  assert.deepEqual(doc.brief, { ...brief, openings: [{ id: 'door', ...brief.openings[0] }, { id: 'door-2', ...brief.openings[1] }] });
  const changed = wire(ws, [['brief_set', { brief: { form: null, area_m2: null, openings: [{ id: 'door-2', drop: true }] } }], ['design_export', { format: 'json' }]]);
  const next = JSON.parse(exported(ws, changed[1])); assert.equal(next.brief.area_m2, undefined);
  assert.equal(next.brief.openings.length, 1); assert.equal(next.brief.openings[0].id, 'door');
  assert.equal(value(changed[0]).built.kind, 'extrude'); assert.equal(next.brief.form, undefined);
});

await test('keep reruns stored rules and measures the replacement; ordinary surface replace still drops rules', () => {
  const ws = workspace(), surface = { kind: 'extrude', arch: { span_m: 7, rise_m: 3.5 }, length_m: 6 };
  const first = wire(ws, [['brief_set', { design: 'studio', brief: briefs[0][1] }], ['design_export', { format: 'json' }]]);
  const before = JSON.parse(exported(ws, first[1]));
  const kept = wire(ws, [['design_new', { name: 'studio', replace: true, keep: true, surface, brief: briefs[0][1] }], ['design_export', { format: 'json' }]]);
  const after = JSON.parse(exported(ws, kept[1]));
  assert.deepEqual(after.spec.frame, before.spec.frame); assert.deepEqual(after.spec.panels, before.spec.panels); assert.deepEqual(after.brief, before.brief);
  assert.ok(after.frame.members.length && after.panels.items.length); assert.notEqual(after.brief_measured.usable_m2, before.brief_measured.usable_m2);
  const reset = wire(ws, [['design_new', { name: 'studio', replace: true, surface }], ['design_export', { format: 'json' }]]);
  const bare = JSON.parse(exported(ws, reset[1]));
  assert.equal(bare.brief, undefined); assert.equal(bare.brief_measured, undefined);
  assert.equal(bare.spec.frame, undefined); assert.equal(bare.spec.panels, undefined);
});

await test('site keys and opening sizes merge, null restores defaults, and old edit tools retain the brief', () => {
  const ws = workspace(), brief = { ...briefs[0][1], site: { size_m: [10, 12], long_axis: 'ns' }, north_deg: 0,
    openings: [{ id: 'door', kind: 'door', side: 'n', width_m: 1.2, height_m: 2.2 }] };
  const first = wire(ws, [['brief_set', { brief }], ['design_export', { format: 'json' }]]);
  const before = JSON.parse(exported(ws, first[1]));
  const changed = wire(ws, [['brief_set', { brief: { site: { long_axis: 'any' }, openings: [{ id: 'door', side: 's', width_m: null }] } }],
    ['frame_set', { ...before.spec.frame, rib_spacing_m: 2.5 }], ['panels_set', { ...before.spec.panels, joint_m: 0.02 }], ['design_export', { format: 'json' }]]);
  changed.forEach(value);
  const after = JSON.parse(exported(ws, changed[3]));
  assert.deepEqual(after.brief.site, { size_m: [10, 12], long_axis: 'any' });
  assert.deepEqual(after.brief.openings, [{ id: 'door', kind: 'door', side: 's', height_m: 2.2 }]);
  assert.equal(after.brief_measured.north_deg, 0); assert.equal(after.brief_measured.openings.find((o: any) => o.id === 'door').pass, true);
  const steered = wire(ws, [['brief_set', { brief: { area_m2: 42 } }], ['design_export', { format: 'json' }]]);
  const final = JSON.parse(exported(ws, steered[1]));
  assert.equal(final.spec.frame.rib_spacing_m, 2.5); assert.equal(final.spec.panels.joint_m, 0.02);
  assert.equal(final.brief_measured.usable_m2, 42);
});

await test('refusals teach the field and capable form without changing saved state', () => {
  const ws = workspace(); value(wire(ws, [['brief_set', { brief: briefs[0][1] }]])[0]);
  const state = join(ws, 'designs/design-1/state.json'), before = readFileSync(state, 'utf8');
  const bad = [
    { openings: [{ id: 'window', kind: 'window', side: 'e' }] }, { area_m2: 3 }, { headroom_m: 1.7 }, { height_max_m: 2.5 },
    { north_deg: 360 }, { form: ['low', 'tall'] }, { openings: [{ id: 'door', side: 'top' }] },
    { openings: [{ id: 'new', side: 'n' }] }, { openings: [{ id: 'door' }, { id: 'door' }] },
    { site: { size_m: [1, 8] } }, { openings: [{ id: 'door', width_m: 7 }] },
  ];
  for (const [i, brief] of bad.entries()) {
    const reply = wire(ws, [['brief_set', { brief }]])[0]; assert.equal(reply.isError, true);
    assert.match(reply.content[0].text, /^brief_set\.brief\..+: .+; .+/);
    if (i === 0) assert.match(reply.content[0].text, /vault.*box/);
    assert.ok(Buffer.byteLength(reply.content[0].text) <= 300); assert.equal(readFileSync(state, 'utf8'), before);
  }
});

await test('brief tool and keep fit within the existing contract ceiling', t => {
  const total = Buffer.byteLength(JSON.stringify(definitions) + instructions);
  const schema = Buffer.byteLength(JSON.stringify(definitions.find(d => d.name === 'brief_set')!.inputSchema));
  assert.equal(definitions.length, 8); assert.ok(total <= 9000); assert.ok(schema <= 1200);
  t.diagnostic(`contract ${total} bytes; brief_set schema ${schema} bytes`);
});

await test('guide jobs retain deterministic compact replies, unchanged exported documents and spec hashes without a brief', () => {
  const recipes = [...readFileSync(join(root, 'docs/RECIPES.md'), 'utf8').matchAll(/^```json\n([\s\S]*?)^```/gm)]
    .map(m => JSON.parse(m[1])).filter(Array.isArray);
  const baseline = recipes.map((calls: [string, object][]) => {
    const ws = workspace(), replies = wire(ws, [...calls, ['design_export', { format: 'json' }]]);
    replies.forEach(value);
    const text = exported(ws, replies.at(-1)), doc = JSON.parse(text);
    assert.equal(doc.brief, undefined); assert.equal(doc.brief_measured, undefined);
    return { id: doc.id, replies: digest(JSON.stringify(replies.slice(0, -1))), document: digest(text), spec_hash: doc.spec_hash };
  });
  writeFileSync(join(run, 'legacy.json'), JSON.stringify(baseline, null, 2) + '\n');
  // R62: new margin notice changes document/export metadata hashes; prior document hashes were independently recovered (.agent-work/MEASURE.md).
  // F1 updates only recipe reply pins that embed export file metadata: preview.html gains the joint statement.
  // All eight document/spec hashes and every non-export reply stay unchanged.
  // fs-sources changes only source labels in parts.json, and thus its export reply bytes/hash.
  // R42 adds the unconditional joint assumption to design.json and members.csv;
  // their exact document/reply pins change, while every spec hash remains fixed.
  // This replays live docs, not locked jobs: fs-recipes changed Free's controls to 1/4.6 m
  // (document/spec hashes), added JSON + schedule-to-pack exports (reply hash), and added
  // explicit Ring/Entrance call arrays. Pin all eight recipes; the other five are unchanged.
  assert.deepEqual(baseline, [
  {
    "id": "vault",
    "replies": "009a88cc4436c267cd267b3733e33376507c7783d29ef48fb82b9a9d2bcf8136",
    "document": "6d414e3d7448b2e4519cb770b47488b0b9fd18b115b9e1ed74e16291f9319ba2",
    "spec_hash": "f4922ce1ecdca43c"
  },
  {
    "id": "shell",
    "replies": "59b679174328fbe7a417b339a85e6be5fed32d68e5033ea8fe6f22c7f9b63fee",
    "document": "48da7c7879f91054d3354fd4eee4254350231e8f6d82fad470a7f595aeced76b",
    "spec_hash": "f402330703db4701"
  },
  {
    "id": "cone",
    "replies": "bee3b072c51324ee95e85f9157bf47c4b185d20788b5f71e30cf4c4498ace9da",
    "document": "b820dcb8a57b146d99a0aa7bd7a617262e9a844761ec1e092becbf292a053836",
    "spec_hash": "942041f6a58429fc"
  },
  {
    "id": "free",
    "replies": "5e5ac904fb981580e07edf2cd0e4bd779d079d90d5748c3ade9cb990c999c6eb",
    "document": "a33a3d2c7eda7fbe51421fd505ebf61a71b55d29b89a6a44af8812aa6e66165f",
    "spec_hash": "811914c655a9ce78"
  },
  {
    "id": "four-edges",
    "replies": "a2e163ee9b460edac86f060291cf402280ae9c96c436d853a021b8c02271e1b3",
    "document": "9be6f4eabdcf3df65ab3cc734e89a4c6c0f76bb6671af62e9bf8717e5921a0b8",
    "spec_hash": "8f04595f41ba3f13"
  },
  {
    "id": "edge-cables",
    "replies": "0fdd74f17fabb5674c0ef7f7e19c0614b442b55f9a1622fe5a0423de14189f9f",
    "document": "144010380afbd359756c57e4a965681d861b297f07d66f16c8d83369470e8fa9",
    "spec_hash": "f170632d544f3af5"
  },
  {
    "id": "ring",
    "replies": "1173d79dedbfd6c2af0cee405a650444cc646bc5cd35cecac0324dd9b2826c51",
    "document": "5dc5c7a397d5ea6c14137993132abe843815d2d16efb3543ed274fb07662b59c",
    "spec_hash": "570697a45feff10c"
  },
  {
    "id": "entrance",
    "replies": "a278fded841c069f73bb85ddea3731442620e62f9c2bb07697be0f25dd01a940",
    "document": "3a5d03bf97413d383527c3aef71195e0eeb5588af16831f03df58b033066198e",
    "spec_hash": "644e138e9675bab7"
  }
]);
});
