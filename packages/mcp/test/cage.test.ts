import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call, document, workspace } from './helpers.ts';
import { definitions, instructions } from '../src/tools/index.ts';

const BOX = { kind: 'cage', box_m: [10, 6, 3], divisions: [3, 2, 1], remove: ['bottom-*'] }, TORUS = { kind: 'cage', torus_m: [6, 2], divisions: [6, 4] };
const FRAME = { rib_section: 'SHS100x100x5.0', rib_spacing_m: 2, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.5 };
const measurements = async (ws: string) => (await call(ws, 'design_describe', { limit: 1 })).rows[0].value;
const fails = async (ws: string, tool: string, args: object) => { try { await call(ws, tool, args); } catch (error) { return (error as Error).message; } throw new Error(`${tool} did not refuse`); };

test('design_new builds a cage, records it with its measurements, and pages the full measurements', async () => {
  const ws = workspace(), made = await call(ws, 'design_new', { surface: BOX, name: 'open-box' });
  assert.equal(made.id, 'open-box'); assert.match(made.status, /^cage only/); assert.equal(made.next, 'frame_set');
  assert.deepEqual(made.summary, BOX); assert.equal(made.measurements.faces.count, 16); assert.equal(made.measurements.openings, 1);
  assert.ok(made.measurements.irregular.tightest.length === 1);
  const state = JSON.parse(readFileSync(join(ws, 'designs/open-box/state.json'), 'utf8'));
  assert.deepEqual(state.surface, BOX);   // the stored spec holds the inputs only; the cage is rebuilt on open
  const described = await call(ws, 'design_describe', {});
  assert.equal(described.measurements.area_m2, made.measurements.area_m2); assert.deepEqual(described.summary, BOX);
  const full = await measurements(ws); assert.equal(full.irregular.tightest.length, 4);
  assert.deepEqual(full.irregular.tightest[0].at_m, made.measurements.irregular.tightest[0].at_m);
  assert.equal(typeof full.sampling, 'string');
});

test('design_new accepts a cage in spec form and on a torus, and the same inputs give the same hash and the same result', async () => {
  const a = await call(workspace(), 'design_new', { spec: { surface: TORUS, id: 'ring' } }), b = await call(workspace(), 'design_new', { spec: { surface: TORUS, id: 'ring' } });
  assert.equal(a.hash, b.hash); assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.deepEqual([a.measurements.closed, a.measurements.handles, a.measurements.irregular.count], [true, 1, 0]);
  assert.equal(typeof a.measurements.volume_m3, 'number');
});

test('cage summaries and list pages return short measurements; score retains the body', async () => {
  const ws = workspace(); await call(ws, 'design_new', { surface: BOX });
  const full = (await call(ws, 'design_describe', {})).measurements, score = await call(ws, 'design_score', {}), rows = await call(ws, 'design_describe', { list: 'members' });
  for (const result of [rows]) {
    assert.deepEqual(Object.keys(result.measurements), ['bounds_m', 'area_m2', 'min_radius_m', 'max_radius_m', 'openings', 'handles', 'closed', 'irregular']);
    assert.deepEqual(result.measurements.bounds_m, full.bounds_m); assert.equal(result.measurements.area_m2, full.area_m2); assert.equal(result.measurements.irregular.count, full.irregular.count);
    assert.ok(Buffer.byteLength(JSON.stringify(result.measurements)) < 400);
  }
  assert.match(score.note, /not a building/); assert.equal(score.measurements, undefined);
  assert.deepEqual(score.body.limit_body_m, [10, 6, 3]);
});

test('each cage refusal reaches the agent as design_new.surface.<key> under 300 bytes, and as spec.surface.<key> in spec form', async () => {
  const ws = workspace(), cases: [object, string, RegExp][] = [
    [{ ...BOX, remove: ['bottom-9'] }, 'surface.remove', /matches no live face; nearest live ids: bottom-0-0, bottom-0-1, bottom-1-0$/],
    [{ ...BOX, remove: ['bottom-*', 'top-*', 'x0-*', 'x1-*', 'y0-*', 'y1-*'] }, 'surface.remove', /every face would be removed/],
    [{ ...BOX, divisions: [2, 2, 1], remove: ['top-0-0', 'top-1-1', 'bottom-*', 'x0-*', 'x1-*', 'y0-*', 'y1-*'] }, 'surface.remove', /would join faces only at a point/],
    [{ ...BOX, divisions: [3, 1, 1], remove: ['top-1-0', 'bottom-*', 'x0-*', 'x1-*', 'y0-*', 'y1-*'] }, 'surface.remove', /separate bodies/],
    [{ kind: 'cage', box_m: [10, 6, 3], divisions: [12, 12, 12] }, 'surface.divisions', /864 faces/],
    [{ kind: 'cage', box_m: [10, 6, 3], divisions: [3, 2] }, 'surface.divisions', /three whole divisions/],
    [{ kind: 'cage', torus_m: [6, 2], divisions: [2, 4] }, 'surface.divisions', /3 to 12/],
    [{ kind: 'cage', torus_m: [3, 4], divisions: [4, 4] }, 'surface.torus_m', /r must satisfy/],
    [{ kind: 'cage', box_m: [10, 6, 300], divisions: [3, 2, 1] }, 'surface.box_m[2]', /outside the allowed range/],
    [{ kind: 'cage', box_m: [10, 6, 3], torus_m: [6, 2], divisions: [3, 2, 1] }, 'surface', /ambiguous or missing fields; use exactly one of box_m or torus_m/],
    [{ kind: 'cage', divisions: [3, 2, 1] }, 'surface', /exactly one of box_m or torus_m/],
    [{ ...BOX, cage: { vertices: [] } }, 'surface', /unknown argument surface\.cage/],
    [{ ...BOX, extrude: [{ faces: ['top-9-9'], by_m: 2 }] }, 'surface.extrude', /matches no live face; nearest live ids: top-2-1, top-1-1, top-2-0$/],
  ];
  for (const [surface, arg, pattern] of cases) {
    const plain = await fails(ws, 'design_new', { surface }), spec = await fails(ws, 'design_new', { spec: { surface } });
    assert.ok(plain.startsWith(`design_new.${arg}: `), plain); assert.ok(spec.startsWith(`design_new.spec.${arg}: `), spec);
    assert.match(plain, pattern); assert.match(plain, /; /); assert.ok(Buffer.byteLength(plain) <= 300 && Buffer.byteLength(spec) <= 300);
  }
});

// The four faults the inlined spec.frame and spec.panels schemas used to report arrive with the same words now that the two are published by reference.
const SURFACE = { kind: 'extrude', arch: { span_m: 8, rise_m: 2 }, length_m: 10 }, GOOD_FRAME = { ...FRAME }, SHEET = { sheet: 'AL5005-3.0-1500x3000' };
test('spec.frame and spec.panels, published as plain objects, are still checked with the schemas frame_set and panels_set publish', async () => {
  const schema = (definitions.find(d => d.name === 'design_new')!.inputSchema as any).properties.spec.properties;
  assert.equal(schema.frame.properties, undefined); assert.equal(schema.panels.properties, undefined); assert.match(schema.frame.description, /frame_set/); assert.match(schema.panels.description, /panels_set/);
  const ws = workspace(), cases: [object, string][] = [
    [{ frame: { ...GOOD_FRAME, foo: 1 } }, 'design_new.spec.frame: unknown argument spec.frame.foo; use rib_section, rib_spacing_m, purlin_section, purlin_spacing_m, supports'],
    [{ frame: { rib_section: 'SHS100x100x5.0', rib_spacing_m: 2, purlin_section: 'SHS75x75x4.0' } }, 'design_new.spec.frame.purlin_spacing_m: required argument; supply this field; see tools/list for allowed values'],
    [{ frame: { ...GOOD_FRAME, rib_spacing_m: 20 } }, 'design_new.spec.frame.rib_spacing_m: number outside the allowed range; use a finite number from 0.3 to 12'],
    [{ frame: { ...GOOD_FRAME, supports: 'edge' } }, 'design_new.spec.frame.supports: unknown value; use perimeter, low'],
    [{ panels: { joint_m: 0.01 } }, 'design_new.spec.panels.sheet: required argument; supply this field; see tools/list for allowed values'],
    [{ panels: { ...SHEET, max_width_m: 5 } }, 'design_new.spec.panels.max_width_m: number outside the allowed range; use a finite number from 0.2 to 3'],
    [{ panels: { ...SHEET, bar: 1 } }, 'design_new.spec.panels: unknown argument spec.panels.bar; use sheet, max_width_m, max_length_m, joint_m'],
    [{ frame: 'x' }, 'design_new.spec.frame: expected an object; use named fields in an object'],
  ];
  for (const [part, message] of cases) assert.equal(await fails(ws, 'design_new', { spec: { surface: SURFACE, ...part } }), message);
  assert.equal((await call(ws, 'design_new', { spec: { surface: SURFACE, frame: GOOD_FRAME } })).next, 'panels_set');
});

test('the tool contract (definitions plus instructions) stays within 9,000 bytes and names the cage', () => {
  const bytes = Buffer.byteLength(JSON.stringify(definitions)) + Buffer.byteLength(instructions);
  assert.ok(bytes <= 9000, `${bytes} bytes`);
  const surface = (definitions.find(d => d.name === 'design_new')!.inputSchema as any).$defs.surface.oneOf.find((s: any) => s.properties.kind.const === 'cage');
  assert.deepEqual(Object.keys(surface.properties), ['kind', 'box_m', 'torus_m', 'divisions', 'remove', 'extrude', 'crease']); assert.match(instructions, /Cage:/);
});

test('a cage design reopens from its stored inputs with the same cage and measurements, which a fresh cage module reproduces', async () => {
  const ws = workspace(), made = await call(ws, 'design_new', { surface: BOX, name: 'again' });
  const described = await call(ws, 'design_describe', { design: 'again' }), stored = JSON.parse(readFileSync(join(ws, 'designs/again/state.json'), 'utf8'));
  const full = await measurements(ws);
  assert.equal(described.measurements.area_m2, full.area_m2); assert.equal(described.hash, made.hash);
  const fresh = (await import('../../core/src/modules/cage/module.ts?fresh')).default;   // no memo: the measurements are recomputed from the stored inputs
  assert.equal(JSON.stringify(fresh.api.measure(stored.surface)), JSON.stringify(full));
  const exported = JSON.parse(readFileSync(join(ws, (await call(ws, 'design_export', { format: 'json' })).files[0].path), 'utf8'));
  assert.equal(JSON.stringify(exported.measurements), JSON.stringify(full)); assert.equal(JSON.stringify(exported.surface.cage), JSON.stringify(fresh.api.cage(stored.surface)));
});

// fs-cage-ops: `extrude` and `crease` through the tools, and decision D4 (the patch branch publishes no oneOf; validate.ts keeps its refusal).
const BRANCH = { kind: 'cage', box_m: [9, 9, 3], divisions: [3, 3, 1], extrude: [{ faces: ['top-1-1'], by_m: 3, scale: 0.6 }], crease: ['top-*'] };
const surfaceDef = () => (definitions.find(d => d.name === 'design_new')!.inputSchema as any).$defs.surface.oneOf as any[];

test('the published schema carries extrude and crease with one shared ids definition, and the cage branch keeps its oneOf', () => {
  const schema = definitions.find(d => d.name === 'design_new')!.inputSchema as any, cage = surfaceDef().find(s => s.properties.kind.const === 'cage');
  assert.deepEqual(schema.$defs.ids, { type: 'array', items: { type: 'string' } });
  for (const key of ['remove', 'crease']) assert.equal(cage.properties[key].$ref, '#/$defs/ids');
  const entry = cage.properties.extrude.items;
  assert.equal(cage.properties.extrude.minItems, 1); assert.equal(cage.properties.extrude.maxItems, 16); assert.equal(entry.properties.faces.$ref, '#/$defs/ids');
  assert.deepEqual([entry.properties.by_m.minimum, entry.properties.by_m.maximum], [-50, 50]); assert.deepEqual(entry.required, ['faces', 'by_m']);
  assert.deepEqual([entry.properties.scale.exclusiveMinimum, entry.properties.scale.maximum, entry.properties.scale.default], [0, 4, 1]); assert.match(cage.properties.extrude.description, /In order before remove\/crease/);
  assert.deepEqual(cage.oneOf, [{ required: ['box_m'] }, { required: ['torus_m'] }]);
  const list = (definitions.find(d => d.name === 'design_describe')!.inputSchema as any).properties.list.enum; assert.deepEqual(list, ['members', 'panels', 'types', 'faces']);
});

test('decision D4: the patch branch no longer publishes its oneOf, and a patch with both forms or neither is refused with the same words, plain and in spec form', async () => {
  const patch = surfaceDef().find(s => s.properties.kind.const === 'patch'); assert.equal(patch.oneOf, undefined); assert.equal(patch.not, undefined);
  const net = Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) => [i, j, 0])), heights = net.map(r => r.map(() => 0)), ws = workspace();
  const ambiguous = (arg: string) => `design_new.${arg}: ambiguous or missing fields; use exactly one of control or size_m + heights_m`;
  const forms: object[] = [{ control: net, size_m: [3, 3], heights_m: heights }, {}, { size_m: [3, 3] }, { heights_m: heights }, { control: net, heights_m: heights }, { control: net, size_m: [3, 3] }];
  for (const form of forms) {
    const surface = { kind: 'patch', ...form };
    assert.equal(await fails(ws, 'design_new', { surface }), ambiguous('surface'), JSON.stringify(Object.keys(form)));
    assert.equal(await fails(ws, 'design_new', { spec: { surface } }), ambiguous('spec.surface'), JSON.stringify(Object.keys(form)));
  }
  // the two single-form patches still build, and the extrude oneOf (arch or profile) keeps its own refusal
  assert.equal((await call(ws, 'design_new', { surface: { kind: 'patch', control: net }, name: 'a' })).id, 'a');
  assert.equal((await call(ws, 'design_new', { surface: { kind: 'patch', size_m: [3, 3], heights_m: heights }, name: 'b' })).id, 'b');
  assert.equal(await fails(ws, 'design_new', { surface: { kind: 'extrude', length_m: 5 } }), 'design_new.surface: ambiguous or missing fields; use exactly one of arch or profile');
});

test('extrude and crease are refused by the schema with the argument path, and by the builder with the teaching form', async () => {
  const ws = workspace(), box = { kind: 'cage', box_m: [9, 9, 3], divisions: [3, 3, 1] }, e = (x: object) => ({ ...box, extrude: [{ faces: ['top-1-1'], by_m: 1, ...x }] });
  const cases: [object, RegExp][] = [
    [{ ...box, extrude: [{ faces: ['top-1-1'] }] }, /^design_new\.surface\.extrude\[0\]\.by_m: required argument/], [e({ scale: 5 }), /^design_new\.surface\.extrude\[0\]\.scale: number outside the allowed range; use a finite number from greater than 0 to 4/],
    [e({ by_m: 80 }), /^design_new\.surface\.extrude\[0\]\.by_m: number outside the allowed range; use a finite number from -50 to 50/], [e({ colour: 'red' }), /^design_new\.surface\.extrude\[0\]: unknown argument surface\.extrude\[0\]\.colour/],
    [{ ...box, extrude: [] }, /^design_new\.surface\.extrude: wrong number of entries; use 1 to 16 entries/], [{ ...box, crease: 'top-*' }, /^design_new\.surface\.crease: expected an array/],
    [e({ by_m: 0 }), /^design_new\.surface\.extrude: entry 1: by_m must be nonzero within -50 to 50 m; give the offset in metres/], [e({ faces: ['top-7-7'] }), /^design_new\.surface\.extrude: selector "top-7-7" matches no live face; nearest live ids: top-2-2, top-1-2, top-2-1/],
    [e({ faces: ['top-0-0', 'top-2-2'] }), /^design_new\.surface\.extrude: entry 1: the faces are not joined by edges; extrude each joined group/], [{ ...box, crease: ['nothing'] }, /^design_new\.surface\.crease: selector "nothing" matches no live face/],
    [{ ...box, crease: ['top-*', 'bottom-*', 'x*', 'y*'] }, /^design_new\.surface\.crease: the selection leaves no edge with a selected face on one side and a live unselected face on the other; select some of the live faces, not all of them$/],
    [{ ...box, crease: ['bottom-9-9'] }, /^design_new\.surface\.crease: selector "bottom-9-9" matches no live face; nearest live ids: bottom-2-2, bottom-1-2, bottom-2-1$/],
    [{ ...box, divisions: [12, 12, 1], extrude: Array.from({ length: 16 }, (_, n) => ({ faces: [`top-${2 * (n % 6)}-${Math.floor(n / 6)}`, `top-${2 * (n % 6) + 1}-${Math.floor(n / 6)}`], by_m: 1 })) }, /^design_new\.surface\.extrude: the cage would hold 432 faces; keep it to 400 faces/],
  ];
  for (const [surface, pattern] of cases) {
    const plain = await fails(ws, 'design_new', { surface }), spec = await fails(ws, 'design_new', { spec: { surface } });
    assert.match(plain, pattern); assert.match(spec, new RegExp(pattern.source.replace('^design_new\\.surface', '^design_new\\.spec\\.surface').replace('argument surface', 'argument spec.surface'))); assert.ok(Buffer.byteLength(plain) <= 300 && Buffer.byteLength(spec) <= 300, plain);
  }
});

test('design_new with extrude and crease records the inputs, lists the side faces it added, reports the body, and design_describe pages the faces with their cycles', async () => {
  const ws = workspace(), made = await call(ws, 'design_new', { surface: BRANCH, name: 'branch' });
  assert.deepEqual(made.summary, BRANCH); assert.equal(made.measurements.faces.count, 34); assert.equal(made.measurements.faces.removed, 0);
  assert.deepEqual(made.measurements.faces.added, ['top-1-1.e1.0', 'top-1-1.e1.1', 'top-1-1.e1.2', 'top-1-1.e1.3']);
  assert.deepEqual([made.measurements.closed, made.measurements.openings, made.measurements.handles], [true, 0, 0]); assert.ok(made.body.limit_body_m[2] > 5, 'the limit body is taller than the box: the branch rises 3 m');
  assert.deepEqual(made.legend.limits.by_m, [-50, 50]); assert.equal(made.legend.limits.extrude_entries, 16);
  const state = JSON.parse(readFileSync(join(ws, 'designs/branch/state.json'), 'utf8')); assert.deepEqual(state.surface, BRANCH);
  const page = await call(ws, 'design_describe', { list: 'faces', limit: 40 }), all: any[] = [...page.rows];
  assert.equal(page.total, 34); assert.ok(page.rows.every((r: any) => typeof r.id === 'string' && r.v.length === 4 && r.v.every(Number.isInteger)));
  let next = page.next_offset; while (next !== null) { const more = await call(ws, 'design_describe', { list: 'faces', offset: next, limit: 40 }); all.push(...more.rows); next = more.next_offset; }
  assert.equal(all.length, 34); assert.deepEqual(all.slice(-4).map(r => r.id), made.measurements.faces.added);
  const doc = await document(ws, 'branch'); assert.deepEqual(all.map(r => [r.id, r.v]), doc.surface.cage.faces.map((f: any) => [f.id, f.v])); assert.equal(doc.surface.cage.sharp.length, 20);
});

test('design_describe list faces is refused on a design that is not a cage, with the lists it has', async () => {
  const ws = workspace(); await call(ws, 'design_new', { surface: { kind: 'extrude', length_m: 5, arch: { span_m: 6, rise_m: 2 } } });
  assert.equal(await fails(ws, 'design_describe', { list: 'faces' }), 'design_describe.list: faces are listed for a cage design only; use members, panels or types');
});

// A refused cage that extrudes or creases names a change that was built and estimated (common.ts cageTrials): the operations are tried when the surface tolerance sets the count, and the change runs as named.
const FRAME_ARGS = { rib_section: 'CHS88.9x4.0', rib_spacing_m: 3, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.5 };
const P331 = { kind: 'cage', box_m: [9, 9, 3], divisions: [3, 3, 1] };
async function remedyRuns(surface: object, tool: 'frame_set' | 'panels_set', said: RegExp) {
  const ws = workspace(); await call(ws, 'design_new', { name: 'refused', surface, profile: 'robotic-forming' });
  if (tool === 'panels_set') await call(ws, 'frame_set', FRAME_ARGS);
  const message = await fails(ws, tool, tool === 'frame_set' ? FRAME_ARGS : { sheet: 'AL5005-3.0-1500x3000' });
  assert.ok(Buffer.byteLength(message) <= 300, message); assert.match(message, said); return message;
}
test('x-n6 (two prisms, 2,884 panels at the tolerance) is refused by frame_set with a remedy that builds: the first extrude entry, as many members as it says', async () => {
  const x = { ...P331, extrude: [{ faces: ['top-0-0'], by_m: 2 }, { faces: ['top-1-1'], by_m: 2 }] };
  const message = await remedyRuns(x, 'frame_set', /^frame_set\.design: layout needs (?:at least )?\d+ panels, over the 20 s call budget \(the surface tolerance sets the count; spacings alone give \d+\); start again with only the first extrude entry \(re-run: \d+ members, [\d.]+ s\)$/);
  const ws = workspace(); await call(ws, 'design_new', { name: 'again', surface: { ...P331, extrude: [x.extrude[0]] } });
  assert.equal((await call(ws, 'frame_set', FRAME_ARGS)).members, Number(/re-run: (\d+) members/.exec(message)![1]));
});
test('x-checker (five creased faces) is refused with "start again without crease", and the same design without crease builds with the members named', async () => {
  const x = { ...P331, crease: ['top-0-0', 'top-2-0', 'top-1-1', 'top-0-2', 'top-2-2'] };
  const message = await remedyRuns(x, 'frame_set', /; start again without crease \(re-run: \d+ members, [\d.]+ s\)$/);
  const ws = workspace(); await call(ws, 'design_new', { name: 'again', surface: P331 });
  assert.equal((await call(ws, 'frame_set', FRAME_ARGS)).members, Number(/re-run: (\d+) members/.exec(message)![1]));
});
test('a side branch next to an open bottom (1,459 panels, estimated 23.7 s) is refused by panels_set with a shorter extrusion, whose frame has the members named', async () => {
  const x = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1], extrude: [{ faces: ['y1-1-0'], by_m: 2.5, scale: 0.8 }], remove: ['bottom-*'] };
  const message = await remedyRuns(x, 'panels_set', /^panels_set\.design: estimated call time [\d.]+ s exceeds the 20 s budget \(\d+ members, 1459 panels\); spacings do not change it; start again with extrude by_m 1\.9 \(75 % of each\) \(re-run: \d+ members, \d+ panels, [\d.]+ s\)$/);
  const ws = workspace(); await call(ws, 'design_new', { name: 'again', surface: { ...x, extrude: [{ ...x.extrude[0]!, by_m: 1.9 }] } });
  assert.equal((await call(ws, 'frame_set', FRAME_ARGS)).members, Number(/re-run: (\d+) members/.exec(message)![1]));
});
