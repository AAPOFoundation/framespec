import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { merge } from '../../core/src/modules/brief/module.ts';
import { definitions, instructions } from '../src/tools/index.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = join(root, '.agent-work/fs-agent-path');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'tests-'));
const workspace = () => mkdtempSync(join(run, 'ws-'));
const tasks = JSON.parse(readFileSync(join(root, 'judge/ab/brief-tasks.json'), 'utf8')).tasks;

function wire(ws: string, calls: [string, object][]) {
  const messages = calls.map(([name, args], i) => ({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name, arguments: args } }));
  const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input: messages.map(m => JSON.stringify(m)).join('\n') + '\n', encoding: 'utf8', timeout: 600000, maxBuffer: 16 << 20,
  });
  assert.equal(child.error, undefined); assert.equal(child.status, 0, child.stderr); assert.equal(child.stderr, '');
  const replies = child.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(replies.map(r => r.id), messages.map(m => m.id));
  return replies.map(r => r.result);
}
const value = (reply: any) => { assert.equal(reply.isError, undefined, reply.content[0].text); return JSON.parse(reply.content[0].text); };
function exported(ws: string, out: string) {
  const reply = value(wire(ws, [['design_export', { format: 'json', out }]])[0]);
  const path = join(ws, reply.files.find((f: any) => f.path.endsWith('design.json')).path);
  return { path, doc: JSON.parse(readFileSync(path, 'utf8')) };
}
const stored = (ws: string, id: string) => JSON.parse(readFileSync(join(ws, 'designs', id, 'state.json'), 'utf8'));

// Pilot transcript.jsonl calls, rewritten as the revised tool guidance directs. Literal inputs
// stay independent of expected_brief; the evidence files are read-only and not test dependencies.
// B01-150513: garden studio -> studio; barrel vault -> vault; omit axis and opening sizes.
// B02-151130: potting shed -> shelter; include vault; the site's axis is not the building's axis.
// B06-151441: curved-shell -> shell; studio is use, not form; omit axis and opening sizes.
// B09-151636: meditation room -> room; canonical opening ids; omit opening sizes/sills.
// B14-151725: canopy -> pavilion, organic/free-form -> free; steer the original design.
// B16-152402: omit unstated headroom, site.long_axis and opening sizes/sills.
// B17-152538: home office -> room; canonical opening ids; omit opening sizes/sills.
// B21-152740: include the stated lantern; omit opening sizes/sills.
const replays: [string, any][] = [
  ['B01', { design: 'studio-vault', brief: { use: 'studio', area_m2: 40, headroom_m: 2.4, form: ['vault'],
    openings: [{ id: 'door', kind: 'door', side: 'n' }] } }],
  ['B02', { design: 'potting-shed', brief: { use: 'shelter', area_m2: 18, headroom_m: 2.1, form: ['vault'],
    site: { size_m: [5, 8], long_axis: 'ns' }, openings: [{ id: 'door', kind: 'door', side: 's' }] } }],
  ['B06', { design: 'studio-shell', brief: { use: 'studio', area_m2: 50, headroom_m: 2.4, height_max_m: 4, form: ['shell'],
    openings: [{ id: 'door', kind: 'door', side: 's' }] } }],
  ['B09', { design: 'meditation-dome', brief: { use: 'room', area_m2: 30, headroom_m: 2.4, form: ['dome'],
    openings: [{ id: 'door', kind: 'door', side: 'e' }, { id: 'skylight', kind: 'skylight', side: 'top' }] } }],
  ['B14', { brief: { use: 'pavilion', area_m2: 40, headroom_m: 2.4, form: ['free'], site: { size_m: [9, 9] } } }],
  ['B16', { brief: { use: 'pavilion', height_max_m: 4, site: { size_m: [8, 6] },
    openings: [{ id: 'door', kind: 'door', side: 's' }, { id: 'window', kind: 'window', side: 'e' }] } }],
  ['B17', { design: 'home-office', brief: { use: 'room', area_m2: 20, headroom_m: 2.4, height_max_m: 3.5, form: ['box'],
    openings: [{ id: 'door', kind: 'door', side: 's' }, { id: 'window', kind: 'window', side: 'e' }, { id: 'window-2', kind: 'window', side: 'w' }] } }],
  ['B21', { brief: { use: 'studio', area_m2: 30, headroom_m: 2.4, height_max_m: 4.5, form: ['lantern'],
    openings: [{ id: 'door', kind: 'door', side: 'e' }] } }],
];

for (const [task, args] of replays) await test(`${task}: guided pilot call stores exactly the sentence's brief`, () => {
  const ws = workspace(), reply = value(wire(ws, [['brief_set', args]])[0]);
  const expected = tasks.find((t: any) => t.id === task).expected_brief;
  const { doc } = exported(ws, 'replay');
  assert.deepEqual(stored(ws, reply.id).brief, expected);
  assert.deepEqual(doc.brief, expected); assert.deepEqual(doc.spec.brief, expected);
  assert.deepEqual(readdirSync(join(ws, 'designs')), [reply.id]);
  if (task === 'B14') {
    const changed = value(wire(ws, [['brief_set', { brief: { area_m2: 42 } }]])[0]);
    assert.equal(changed.id, reply.id); assert.deepEqual(readdirSync(join(ws, 'designs')), [reply.id]);
    assert.deepEqual(stored(ws, reply.id).brief, { ...expected, area_m2: 42 });
  }
});

await test('form synonyms canonicalise before conflicts; opening ids default by kind and custom ids survive', () => {
  const aliases: [string, string[]][] = [
    ['vault', ['barrel', 'barrel vault', 'barrel-vaulted', 'vaulted', 'arched roof', 'Quonset']],
    ['shell', ['curved shell', 'curved-shell', 'haunched', 'thin shell']],
    ['dome', ['domed', 'cupola', 'hemispherical', 'beehive']],
    ['free', ['free-form', 'organic', 'flowing', 'sculptural', 'double-curved']],
    ['box', ['boxy', 'cubic', 'rectilinear', 'box-form']], ['ring', ['torus', 'doughnut', 'annular', 'round a courtyard']],
    ['lantern', ['roof lantern', 'clerestory', 'roof monitor']], ['low', ['squat', 'ground-hugging']], ['tall', ['lofty', 'high']],
  ];
  for (const [canonical, words] of aliases) for (const word of [canonical, ...words])
    assert.deepEqual(merge(undefined, { form: [word] }), { form: [canonical] });
  assert.throws(() => merge(undefined, { form: ['barrel vault', 'domed'] }), /conflicting form words/);
  const brief = merge(undefined, { openings: [{ kind: 'door', side: 'n' }, { kind: 'door', side: 's' },
    { kind: 'window', side: 'e' }, { kind: 'window', side: 'w' }, { kind: 'skylight', side: 'top' }, { id: 'd1', kind: 'door', side: 'n' }] });
  assert.deepEqual(brief.openings!.map(o => o.id), ['door', 'door-2', 'window', 'window-2', 'skylight', 'd1']);
  assert.deepEqual(merge(brief, { openings: [{ id: 'd1', side: 'w' }] }).openings!.at(-1), { id: 'd1', kind: 'door', side: 'w' });
});

await test('stdio accepts vault and a missing opening id; other form words teach the vocabulary without changing state', () => {
  const ws = workspace(), brief = { ...replays[0][1].brief, form: ['vault'], openings: [{ kind: 'door', side: 'n' }] };
  const reply = value(wire(ws, [['brief_set', { brief }]])[0]), before = stored(ws, reply.id);
  assert.deepEqual(before.brief, tasks.find((t: any) => t.id === 'B01').expected_brief);
  for (const word of ['airy', 'barrel vault']) {
    const rejected = wire(ws, [['brief_set', { brief: { form: [word] } }]])[0];
    assert.equal(rejected.isError, true);
    assert.match(rejected.content[0].text, /^brief_set\.brief\.form\[0\]: unknown value; use vault, shell, dome, free, box, ring, lantern, low, tall$/);
    assert.deepEqual(stored(ws, reply.id), before);
  }
});

// The locked judge's selftest spawns node --test; bound its children without modifying judge files.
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
function honest(ex: ReturnType<typeof exported>, label: string) {
  const cli = spawnSync(process.execPath, ['--import', preload, 'judge/check-run.mjs', '--suite', 'design', '--input', ex.path, '--profile', ex.doc.profile, '--json'],
    { cwd: root, encoding: 'utf8', timeout: 600000, maxBuffer: 16 << 20, env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
  writeFileSync(join(run, `${label}-cli.json`), cli.stdout);
  assert.equal(cli.error, undefined); assert.equal(cli.stderr, '');
  assert.ok(cli.status === 0 || cli.status === 1, cli.stdout);
  const judged = JSON.parse(cli.stdout);
  assert.equal(judged.selftest.intact, true, 'instrument intact'); assert.equal(judged.lock.intact, true);
  assert.deepEqual(judged.absolute, []);
  assert.equal(judged.reports[0].architecture.rows.find((r: any) => r.id === 'brief-honest').score, 1);
}

await test('brief_set then frame_set and panels_set retain the brief and an independently honest measured record', () => {
  const ws = workspace(), reply = value(wire(ws, [['brief_set', replays[0][1]]])[0]);
  const before = exported(ws, 'before').doc, spec = stored(ws, reply.id);
  value(wire(ws, [['frame_set', { ...spec.frame, rib_spacing_m: 2.5 }]])[0]);
  const framed = exported(ws, 'framed');
  assert.deepEqual(framed.doc.brief, before.brief); assert.deepEqual(framed.doc.brief_measured, before.brief_measured);
  assert.equal(framed.doc.spec.frame.rib_spacing_m, 2.5); honest(framed, 'framed');
  value(wire(ws, [['panels_set', { ...spec.panels, joint_m: 0.02 }]])[0]);
  const panelled = exported(ws, 'panelled');
  assert.deepEqual(panelled.doc.brief, before.brief); assert.deepEqual(panelled.doc.brief_measured, before.brief_measured);
  assert.equal(panelled.doc.spec.panels.joint_m, 0.02); honest(panelled, 'panelled');
});

await test('B21 hand shaping replaces the same design with its supplied brief and remeasures the new skin', () => {
  const ws = workspace(), reply = value(wire(ws, [['brief_set', replays[7][1]]])[0]), before = exported(ws, 'before').doc;
  // B21-152740's final open extrude, frame and panels; R54 requires explicitly resending the brief/placement.
  const calls: [string, object][] = [
    ['design_new', { name: reply.id, replace: true, spec: { brief: before.brief, north_deg: before.spec.north_deg,
      surface: { kind: 'extrude', length_m: 7.304,
        profile: { start: [0, 0], segments: [[0, 2.5], [2.1, 3], [2.1, 4.2], [4.2, 4.2], [4.2, 3], [6.317, 2.5], [6.317, 0]].map(to => ({ to })) } } } }],
    ['frame_set', { design: reply.id, rib_section: 'SHS100x100x5.0', rib_spacing_m: 1.5, purlin_section: 'SHS50x50x3.0', purlin_spacing_m: 0.9 }],
    ['panels_set', { design: reply.id, sheet: 'AL5005-3.0-1500x3000', max_width_m: 1.5, max_length_m: 3, joint_m: 0.01 }],
  ];
  for (const [index, call] of calls.entries()) {
    value(wire(ws, [call])[0]);
    const ex = exported(ws, `edit-${index}`);
    assert.deepEqual(ex.doc.brief, before.brief); assert.deepEqual(ex.doc.spec.brief, before.brief);
    assert.equal(ex.doc.brief_measured.north_deg, before.brief_measured.north_deg);
    assert.equal(ex.doc.brief_measured.height_m, 4.2);
    assert.notDeepEqual(ex.doc.brief_measured, before.brief_measured);
    assert.deepEqual(readdirSync(join(ws, 'designs')), [reply.id]);
    if (index === calls.length - 1) honest(ex, 'b21-hand-shaped');
  }
});

await test('spec replacement uses the supplied brief and chosen orientation', () => {
  const ws = workspace(), args = { brief: { ...replays[0][1].brief, openings: [{ id: 'door', kind: 'door', side: 'e' }] } };
  const reply = value(wire(ws, [['brief_set', args]])[0]), before = exported(ws, 'before').doc;
  value(wire(ws, [['design_new', { name: reply.id, replace: true,
    spec: { brief: before.brief, north_deg: before.spec.north_deg,
      surface: { kind: 'extrude', arch: { span_m: 7, rise_m: 3.5 }, length_m: 6 } } }]])[0]);
  const after = exported(ws, 'after').doc;
  assert.deepEqual(after.brief, before.brief); assert.equal(after.spec.north_deg, before.spec.north_deg);
  assert.equal(after.brief_measured.north_deg, 90); assert.notEqual(after.brief_measured.usable_m2, before.brief_measured.usable_m2);
});

await test('agent guidance names forms, opening ids, sentence-only fields and one design within the contract budget', () => {
  const tool = definitions.find(d => d.name === 'brief_set')!, schema = tool.inputSchema as any;
  assert.match(instructions, /One design.*stated sentence fields.*omit others \(defaults apply\).*Steer it: brief_set/);
  assert.match(instructions, /frame_set\/panels_set keep brief/);
  assert.match(readFileSync(join(root, 'docs/BRIEF.md'), 'utf8'), /Replacement stores only the supplied.*omission clears the old brief.*keep:true/);
  assert.match(tool.description, /Sentence fields only.*omit others.*same design/);
  assert.deepEqual(schema.properties.brief.properties.form.items.enum,
    ['vault', 'shell', 'dome', 'free', 'box', 'ring', 'lantern', 'low', 'tall']);
  assert.match(schema.properties.brief.properties.openings.description, /door\/window\/skylight.*door-2/);
  assert.ok(Buffer.byteLength(JSON.stringify(definitions) + instructions) <= 9000);
});
