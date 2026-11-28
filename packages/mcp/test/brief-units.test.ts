import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = join(root, '.agent-work/fs-units');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'tests-'));
const workspace = () => mkdtempSync(join(run, 'ws-'));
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
function value(reply: any) {
  assert.equal(reply.isError, undefined, reply.content[0].text);
  return JSON.parse(reply.content[0].text);
}
function exported(ws: string, reply: any) {
  return JSON.parse(readFileSync(join(ws, value(reply).files.find((f: any) => f.path.endsWith('design.json')).path), 'utf8'));
}
const cases: [string, string, object, number][] = [
  ['9 ft headroom', 'headroom_m', { ft: 9 }, 2.74],
  ['11 ft height cap', 'height_max_m', { ft: 11 }, 3.35],
  ['1500 square feet', 'area_m2', { ft2: 1500 }, 139.35],
];
for (const [label, field, stated, stored] of cases) test(`brief_set converts ${label} over MCP before storing`, () => {
  const ws = workspace(), replies = wire(ws, [['brief_set', { brief: { [field]: stated } }], ['design_export', { format: 'json' }]]);
  const reply = value(replies[0]), doc = exported(ws, replies[1]);
  assert.deepEqual(reply.converted, { [field]: { stated, stored } });
  assert.deepEqual(doc.brief, { [field]: stored }); assert.deepEqual(doc.spec.brief, doc.brief);
  assert.deepEqual(JSON.parse(readFileSync(join(ws, 'designs/design-1/state.json'), 'utf8')).brief, doc.brief);
});

// R69 replaces rectangle/disc area conversion with separately stored building dimensions.
for (const [stated, expected, converted] of [
  [{ rect: [{ ft: 20 }, { ft: 13, in: 2 }] }, { plan_m: [6.1, 4.01] },
    { 'plan_m[0]': { stated: { ft: 20 }, stored: 6.1 }, 'plan_m[1]': { stated: { ft: 13, in: 2 }, stored: 4.01 } }],
  [{ diameter: { ft: 22 } }, { diameter_m: 6.71 }, { diameter_m: { stated: { ft: 22 }, stored: 6.71 } }],
  [{ rect: [{ ft: 16 }, { ft: 24 }] }, { plan_m: [4.88, 7.32] },
    { 'plan_m[0]': { stated: { ft: 16 }, stored: 4.88 }, 'plan_m[1]': { stated: { ft: 24 }, stored: 7.32 } }],
  [{ rect: [{ ft: 14 }, { ft: 34 }] }, { plan_m: [4.27, 10.36] },
    { 'plan_m[0]': { stated: { ft: 14 }, stored: 4.27 }, 'plan_m[1]': { stated: { ft: 34 }, stored: 10.36 } }],
] as const) test(`stated footprint routes to dimensions: ${JSON.stringify(stated)}`, () => {
  const ws = workspace(), replies = wire(ws, [['brief_set', { brief: { area_m2: stated } }], ['design_export', { format: 'json' }]]);
  const reply = value(replies[0]), doc = exported(ws, replies[1]);
  assert.deepEqual(reply.converted, converted); assert.deepEqual(doc.brief, expected); assert.deepEqual(doc.spec.brief, expected);
  assert.deepEqual(JSON.parse(readFileSync(join(ws, 'designs/design-1/state.json'), 'utf8')).brief, expected);
  assert.equal(reply.architecture.accepted, 'yes'); assert.ok(Buffer.byteLength(replies[0].content[0].text) < 1500);
});

test('brief_set converts all length fields, mixed units and inches-only lengths', () => {
  const ws = workspace(), brief = { use: 'pavilion', area_m2: { rect: [{ ft: 20 }, { ft: 13, in: 2 }] },
    headroom_m: { ft: 9 }, height_max_m: { ft: 11 }, site: { size_m: [{ ft: 40 }, 12.12345] },
    openings: [{ kind: 'door', side: 'n', width_m: { in: 36 }, height_m: { ft: 7 }, sill_m: { in: 0 } }] };
  const replies = wire(ws, [['brief_set', { brief }], ['design_export', { format: 'json' }]]);
  const reply = value(replies[0]), doc = exported(ws, replies[1]);
  assert.deepEqual(doc.brief, { use: 'pavilion', plan_m: [6.1, 4.01], headroom_m: 2.74, height_max_m: 3.35,
    site: { size_m: [12.19, 12.12345] }, openings: [{ id: 'door', kind: 'door', side: 'n', width_m: 0.91, height_m: 2.13, sill_m: 0 }] });
  assert.deepEqual(doc.spec.brief, doc.brief);
  assert.deepEqual(reply.converted, {
    'plan_m[0]': { stated: brief.area_m2.rect[0], stored: 6.1 }, 'plan_m[1]': { stated: brief.area_m2.rect[1], stored: 4.01 }, headroom_m: { stated: brief.headroom_m, stored: 2.74 },
    height_max_m: { stated: brief.height_max_m, stored: 3.35 }, 'site.size_m[0]': { stated: { ft: 40 }, stored: 12.19 },
    'openings[door].width_m': { stated: { in: 36 }, stored: 0.91 }, 'openings[door].height_m': { stated: { ft: 7 }, stored: 2.13 },
    'openings[door].sill_m': { stated: { in: 0 }, stored: 0 },
  });
  assert.ok(Buffer.byteLength(replies[0].content[0].text) <= 1500);
});

const surface = { kind: 'extrude', arch: { span_m: 7, rise_m: 3.5 }, length_m: 6 };
test('design_new spec.brief converts and a later steer converts only changed fields', () => {
  const ws = workspace(), spec = { surface, brief: { area_m2: { rect: [6, { ft: 10 }] }, headroom_m: { in: 100 },
    site: { size_m: [{ ft: 40 }, { ft: 50 }] }, openings: [{ id: 'door', kind: 'door', side: 'n', width_m: { ft: 3 }, height_m: { ft: 7 }, sill_m: { ft: 0 } }] } };
  const first = wire(ws, [['design_new', { spec }], ['design_export', { format: 'json' }]]);
  const initial = value(first[0]), before = exported(ws, first[1]);
  assert.deepEqual(initial.converted['plan_m[0]'], { stated: 6, stored: 6 });
  assert.deepEqual(initial.converted['plan_m[1]'], { stated: { ft: 10 }, stored: 3.05 });
  assert.equal(Object.keys(initial.converted).length, 8);
  assert.deepEqual(before.brief, { plan_m: [6, 3.05], headroom_m: 2.54, site: { size_m: [12.19, 15.24] },
    openings: [{ id: 'door', kind: 'door', side: 'n', width_m: 0.91, height_m: 2.13, sill_m: 0 }] });
  assert.deepEqual(before.spec.brief, before.brief);
  const patch = { area_m2: { diameter: 7 }, headroom_m: { ft: 9 }, openings: [{ id: 'door', width_m: { in: 42 } }] };
  const steered = wire(ws, [['brief_set', { brief: patch }], ['design_export', { format: 'json' }]]);
  const after = exported(ws, steered[1]);
  assert.deepEqual(value(steered[0]).converted, { diameter_m: { stated: 7, stored: 7 },
    headroom_m: { stated: { ft: 9 }, stored: 2.74 }, 'openings[door].width_m': { stated: { in: 42 }, stored: 1.07 } });
  const { plan_m: _plan, ...rest } = before.brief;
  assert.deepEqual(after.brief, { ...rest, diameter_m: 7, headroom_m: 2.74,
    openings: [{ ...before.brief.openings[0], width_m: 1.07 }] });
  assert.deepEqual(after.spec.brief, after.brief);
  const again = wire(ws, [['brief_set', { brief: {} }], ['brief_set', { brief: { headroom_m: null } }]]);
  for (const reply of again) assert.equal(Object.hasOwn(value(reply), 'converted'), false);
});

test('invalid unit objects name the field and accepted forms, enforcing converted limits without writes', () => {
  const ws = workspace(); value(wire(ws, [['brief_set', { brief: { area_m2: 24 } }]])[0]);
  const state = join(ws, 'designs/design-1/state.json'), before = readFileSync(state, 'utf8');
  const invalid: [object, RegExp, RegExp][] = [
    [{ headroom_m: {} }, /brief\.headroom_m/, /ft.*in/],
    [{ headroom_m: { ft: -9 } }, /brief\.headroom_m/, /ft.*in/],
    [{ headroom_m: { ft: 9, cm: 1 } }, /brief\.headroom_m/, /ft.*in/],
    [{ headroom_m: { ft: 2 } }, /brief\.headroom_m/, /ft.*in/],
    [{ area_m2: { ft2: 1500, diameter: 5 } }, /brief\.area_m2/, /ft2.*rect.*diameter/],
    [{ area_m2: { rect: [{ ft: 20 }, { in: null }] } }, /brief\.area_m2/, /ft2.*rect.*diameter/],
    [{ area_m2: { ft2: 1 } }, /brief\.area_m2/, /ft2.*rect.*diameter/],
    [{ site: { size_m: [{ ft: 1 }, 10] } }, /brief\.site\.size_m\[0\]/, /ft.*in/],
    [{ openings: [{ kind: 'door', side: 'n', width_m: { in: 1 } }] }, /brief\.openings\[door\]\.width_m/, /ft.*in/],
  ];
  for (const [brief, field, forms] of invalid) {
    const reply = wire(ws, [['brief_set', { brief }]])[0];
    assert.equal(reply.isError, true); assert.match(reply.content[0].text, field); assert.match(reply.content[0].text, forms);
    assert.ok(Buffer.byteLength(reply.content[0].text) <= 300); assert.equal(readFileSync(state, 'utf8'), before);
  }
  const reply = wire(ws, [['design_new', { name: 'invalid', spec: { surface, brief: { height_max_m: { ft: '11' } } } }]])[0];
  assert.equal(reply.isError, true); assert.match(reply.content[0].text, /design_new\.spec\.brief\.height_max_m.*ft.*in/);
});

test('metric numbers remain exact and metric-only creation and steering omit converted', () => {
  const ws = workspace(), brief = { area_m2: 24.461234, headroom_m: 2.741234, height_max_m: 3.351234,
    site: { size_m: [12.191234, 15.241234] }, openings: [{ id: 'door', kind: 'door', side: 'n', width_m: 0.911234, height_m: 2.131234, sill_m: 0.001234 }] };
  const first = wire(ws, [['design_new', { spec: { surface, brief } }], ['design_export', { format: 'json' }]]);
  assert.equal(Object.hasOwn(value(first[0]), 'converted'), false); assert.deepEqual(exported(ws, first[1]).brief, brief);
  const second = wire(ws, [['brief_set', { brief }], ['brief_set', { brief: { area_m2: 25.123456 } }], ['design_export', { format: 'json' }]]);
  assert.equal(Object.hasOwn(value(second[0]), 'converted'), false); assert.equal(Object.hasOwn(value(second[1]), 'converted'), false);
  assert.deepEqual(exported(ws, second[2]).brief, { ...brief, area_m2: 25.123456 });
});

test('length and ft2 round half-up at boundaries against Python float references', () => {
  // Independent Python references: round(exact * 100 + 1e-9) / 100, at the boundary and +/- 0.0000005.
  // Inputs are literals so the oracle does not reuse the product's rounding implementation.
  const cases: [string, string, any, number, number][] = [
    ['length below', 'headroom_m', { ft: 9, in: 0.07084645669290283 }, 2.745, 2.74],
    ['length at', 'headroom_m', { ft: 9, in: 0.07086614173227566 }, 2.745, 2.75],
    ['length above', 'headroom_m', { ft: 9, in: 0.0708858267716485 }, 2.745, 2.75],
    ['ft2 below', 'area_m2', { ft2: 263.3390629628481 }, 24.465, 24.46],
    ['ft2 at', 'area_m2', { ft2: 263.33906834480337 }, 24.465, 24.47],
    ['ft2 above', 'area_m2', { ft2: 263.33907372675856 }, 24.465, 24.47],
  ];
  const metres = (v: any): number => typeof v === 'number' ? v : (v.ft ?? 0) * 0.3048 + (v.in ?? 0) * 0.0254;
  for (const [label, field, stated, boundary, stored] of cases) {
    const exact = field === 'headroom_m' ? metres(stated) : stated.ft2 !== undefined ? stated.ft2 * 0.09290304 :
      stated.rect ? metres(stated.rect[0]) * metres(stated.rect[1]) : Math.PI * metres(stated.diameter) ** 2 / 4;
    assert.ok(Math.abs(exact - boundary) < 1e-6, label);
    const ws = workspace(), replies = wire(ws, [['brief_set', { brief: { [field]: stated } }], ['design_export', { format: 'json' }]]);
    assert.deepEqual(value(replies[0]).converted, { [field]: { stated, stored } }, label);
    const doc = exported(ws, replies[1]);
    assert.deepEqual(doc.brief, { [field]: stored }, label); assert.deepEqual(doc.spec.brief, doc.brief, label);
  }
});

// The same half-grain checks now apply to each side/diameter, never to their area.
for (const [input, expected] of [[6.7149995, 6.71], [6.715, 6.72], [6.7150005, 6.72]])
  for (const kind of ['rect', 'diameter']) test(`${kind} side grain at ${input}`, () => {
    const stated = kind === 'rect' ? { rect: [input, 8] } : { diameter: input };
    const ws = workspace(), replies = wire(ws, [['brief_set', { brief: { area_m2: stated } }], ['design_export', { format: 'json' }]]);
    const converted = kind === 'rect' ? { 'plan_m[0]': { stated: input, stored: expected }, 'plan_m[1]': { stated: 8, stored: 8 } } :
      { diameter_m: { stated: input, stored: expected } };
    assert.deepEqual(value(replies[0]).converted, converted);
    const doc = exported(ws, replies[1]);
    assert.deepEqual(doc.brief, kind === 'rect' ? { plan_m: [expected, 8] } : { diameter_m: expected });
    assert.deepEqual(doc.spec.brief, doc.brief);
  });
