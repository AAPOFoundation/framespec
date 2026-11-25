import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDoc, registry } from '../../core/src/design.ts';
import type { Spec } from '../../core/src/model.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = join(root, '.agent-work/fs-briefdefects');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'tests-'));
const workspace = () => mkdtempSync(join(run, 'ws-'));
const surface = { kind: 'extrude', arch: { span_m: 6, rise_m: 3 }, length_m: 6 };
const spec = { surface, frame: { rib_section: 'SHS100x100x5.0', rib_spacing_m: 3,
  purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.2 }, panels: { sheet: 'AL5005-3.0-1500x3000' } };
function wire(ws: string, calls: [string, object][]) {
  const messages = calls.map(([name, args], i) => ({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name, arguments: args } }));
  const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input: messages.map(m => JSON.stringify(m)).join('\n') + '\n', encoding: 'utf8', timeout: 180000, maxBuffer: 4 << 20,
  });
  assert.equal(child.error, undefined); assert.equal(child.status, 0, child.stderr); assert.equal(child.stderr, '');
  const replies = child.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(replies.map(r => r.id), messages.map(m => m.id));
  return replies.map(r => {
    assert.equal(r.result.isError, undefined, r.result.content[0].text);
    return JSON.parse(r.result.content[0].text);
  });
}
const exported = (ws: string, reply: any) => readFileSync(join(ws, reply.files.find((f: any) => f.path.endsWith('design.json')).path), 'utf8');
const readback: [string, object][] = [['design_score', {}], ['design_export', { format: 'json' }]];

for (const keep of [false, true]) test(`replace without a brief clears architecture (keep=${keep})`, () => {
  const ws = workspace();
  wire(ws, [['design_new', { name: 'same', spec: { ...spec, brief: { use: 'room', area_m2: 36 } } }]]);
  const [made, scored, saved] = wire(ws, [['design_new', keep ? { name: 'same', replace: true, keep, surface } :
    { name: 'same', replace: true, spec }], ...readback]);
  assert.equal(made.score.architecture, undefined); assert.equal(scored.architecture, undefined); assert.equal(saved.architecture, undefined);
  const doc = JSON.parse(exported(ws, saved));
  assert.equal(doc.brief, undefined); assert.equal(doc.spec.brief, undefined); assert.equal(doc.brief_measured, undefined);
  const control = workspace(), replies = wire(control, [['design_new', { name: 'same', spec }], ...readback]);
  assert.equal(exported(ws, saved), exported(control, replies[2]));
  assert.equal(JSON.stringify(scored), JSON.stringify(replies[1]));
  assert.equal(JSON.stringify(saved), JSON.stringify(replies[2]));
});

for (const topLevel of [false, true]) test(`replace stores the supplied new brief (${topLevel ? 'brief' : 'spec.brief'})`, () => {
  const ws = workspace(), brief = { use: 'shelter', headroom_m: 2.1 };
  wire(ws, [['design_new', { name: 'same', spec: { ...spec, brief: { use: 'room', area_m2: 36 } } }]]);
  const replies = wire(ws, [['design_new', topLevel ? { name: 'same', replace: true, keep: true, surface, brief } :
    { name: 'same', replace: true, spec: { ...spec, brief } }], ...readback]);
  const doc = JSON.parse(exported(ws, replies[2]));
  assert.deepEqual(doc.brief, brief); assert.deepEqual(doc.spec.brief, brief);
  assert.equal(replies[1].architecture.accepted, 'yes');
});

test('nulling every field equals a never-briefed design in replies and exported bytes', () => {
  const ws = workspace(), control = workspace();
  const brief = { use: 'room', area_m2: 36, headroom_m: 2.4, height_max_m: 4, form: ['vault'],
    openings: [{ kind: 'door', side: 'n' }], site: { size_m: [10, 10] }, axis: 'ns', north_deg: 90 };
  wire(ws, [['design_new', { name: 'same', spec: { ...spec, brief } }]]);
  wire(control, [['design_new', { name: 'same', spec }]]);
  const cleared = wire(ws, [['brief_set', { brief: Object.fromEntries(Object.keys(brief).map(k => [k, null])) }], ...readback]);
  const never = wire(control, [['brief_set', { brief: {} }], ...readback]);
  assert.deepEqual(cleared[0].architecture, { applies: false });
  assert.equal(JSON.stringify(cleared), JSON.stringify(never));
  const text = exported(ws, cleared[2]), doc = JSON.parse(text);
  assert.equal(text, exported(control, never[2]));
  assert.equal(doc.brief, undefined); assert.equal(doc.spec.brief, undefined); assert.equal(doc.brief_measured, undefined);
});

test('empty briefs normalize to the same core document as no brief', async () => {
  const reg = await registry(), input = { id: 'same', ...spec } as Spec;
  for (const brief of [{}, { openings: [] }, { site: {} }, { form: [] }, { openings: [], site: {}, form: [] }]) {
    assert.equal(JSON.stringify(buildDoc({ ...input, brief } as Spec, reg)), JSON.stringify(buildDoc(input, reg)));
  }
});

test('F3: dropping the only door clears the brief, measurement and architecture without changing geometry', () => {
  const ws = workspace();
  wire(ws, [['brief_set', { brief: { openings: [{ kind: 'door', side: 'n' }] } }]]);
  const before = JSON.parse(readFileSync(join(ws, 'designs/design-1/state.json'), 'utf8'));
  const [dropped, scored, saved] = wire(ws, [['brief_set', { brief: { openings: [{ id: 'door', drop: true }] } }], ...readback]);
  assert.deepEqual(dropped.architecture, { applies: false });
  assert.equal(scored.architecture, undefined); assert.equal(saved.architecture, undefined);
  const doc = JSON.parse(exported(ws, saved));
  assert.equal(doc.brief, undefined); assert.equal(doc.spec.brief, undefined); assert.equal(doc.brief_measured, undefined);
  const after = JSON.parse(readFileSync(join(ws, 'designs/design-1/state.json'), 'utf8'));
  assert.equal(after.brief, undefined);
  for (const key of ['surface', 'frame', 'panels', 'profile']) assert.deepEqual(after[key], before[key], key);
});

test('a headroom-only architecture refusal names its limiter in tool replies', () => {
  const ws = workspace();
  const [made, scored, saved] = wire(ws, [['design_new', { spec: {
    surface: { ...surface, arch: { span_m: 6, rise_m: 1 } }, brief: { use: 'shelter' },
  } }], ...readback]);
  for (const card of [made.score.architecture, scored.architecture, saved.architecture]) {
    assert.equal(card.total, 0.7143); assert.equal(card.accepted, 'no');
    assert.equal(card.limited_by, 'brief-headroom');
    assert.equal(card.rows.find((r: any) => r.id === card.limited_by).score, 0);
  }
});
