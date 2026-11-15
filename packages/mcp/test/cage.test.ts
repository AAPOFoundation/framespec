import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call, workspace } from './helpers.ts';
import { definitions, instructions } from '../src/tools/index.ts';

const BOX = { kind: 'cage', box_m: [10, 6, 3], divisions: [3, 2, 1], remove: ['bottom-*'] }, TORUS = { kind: 'cage', torus_m: [6, 2], divisions: [6, 4] };
const FRAME = { rib_section: 'SHS100x100x5.0', rib_spacing_m: 2, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.5 };
const fails = async (ws: string, tool: string, args: object) => { try { await call(ws, tool, args); } catch (error) { return (error as Error).message; } throw new Error(`${tool} did not refuse`); };

test('design_new builds a cage, records it with its measurements, and returns the full measurements', async () => {
  const ws = workspace(), made = await call(ws, 'design_new', { surface: BOX, name: 'open-box' });
  assert.equal(made.id, 'open-box'); assert.match(made.status, /^cage only/); assert.equal(made.next, 'design_describe');
  assert.deepEqual(made.summary, BOX); assert.equal(made.measurements.faces.count, 16); assert.equal(made.measurements.openings, 1);
  assert.ok(made.measurements.irregular.tightest.length === 4 && typeof made.measurements.sampling === 'string');
  const state = JSON.parse(readFileSync(join(ws, 'designs/open-box/state.json'), 'utf8'));
  assert.deepEqual(state.surface, BOX);   // the stored spec holds the inputs only; the cage is rebuilt on open
  const described = await call(ws, 'design_describe', {});
  assert.deepEqual(described.measurements, made.measurements); assert.deepEqual(described.summary, BOX);
});

test('design_new accepts a cage in spec form and on a torus, and the same inputs give the same hash and the same result', async () => {
  const a = await call(workspace(), 'design_new', { spec: { surface: TORUS, id: 'ring' } }), b = await call(workspace(), 'design_new', { spec: { surface: TORUS, id: 'ring' } });
  assert.equal(a.hash, b.hash); assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.deepEqual([a.measurements.closed, a.measurements.handles, a.measurements.irregular.count], [true, 1, 0]);
  assert.equal(typeof a.measurements.volume_m3, 'number');
});

test('every other tool call on a cage design returns the short measurements, which are the full ones in brief', async () => {
  const ws = workspace(); await call(ws, 'design_new', { surface: BOX });
  const full = (await call(ws, 'design_describe', {})).measurements, score = await call(ws, 'design_score', {}), rows = await call(ws, 'design_describe', { list: 'members' });
  for (const result of [score, rows]) {
    assert.deepEqual(Object.keys(result.measurements), ['bounds_m', 'area_m2', 'min_radius_m', 'max_radius_m', 'openings', 'handles', 'closed', 'irregular']);
    assert.deepEqual(result.measurements.bounds_m, full.bounds_m); assert.equal(result.measurements.area_m2, full.area_m2); assert.equal(result.measurements.irregular.count, full.irregular.count);
    assert.ok(Buffer.byteLength(JSON.stringify(result.measurements)) < 400);
  }
  assert.match(score.note, /not a building/);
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
    [{ ...BOX, extrude: [{ faces: ['top-*'], by_m: 2 }] }, 'surface', /unknown argument surface\.extrude/],
  ];
  for (const [surface, arg, pattern] of cases) {
    const plain = await fails(ws, 'design_new', { surface }), spec = await fails(ws, 'design_new', { spec: { surface } });
    assert.ok(plain.startsWith(`design_new.${arg}: `), plain); assert.ok(spec.startsWith(`design_new.spec.${arg}: `), spec);
    assert.match(plain, pattern); assert.match(plain, /; /); assert.ok(Buffer.byteLength(plain) <= 300 && Buffer.byteLength(spec) <= 300);
  }
});

test('frame_set, panels_set and spec.frame or spec.panels refuse a cage with a teaching message until the cage-skin release', async () => {
  const ws = workspace(); await call(ws, 'design_new', { surface: TORUS, name: 'ring' });
  assert.match(await fails(ws, 'frame_set', FRAME), /^frame_set\.design: a cage cannot be framed yet; .*frame_set arrives with the cage-skin release$/);
  assert.match(await fails(ws, 'panels_set', { sheet: 'AL5005-3.0-1500x3000' }), /^panels_set\.design: a cage cannot be panelled yet; .*panels_set arrives/);
  assert.match(await fails(ws, 'design_new', { spec: { surface: TORUS, frame: FRAME } }), /^design_new\.spec\.frame: a cage takes no frame yet; create the cage alone/);
  assert.match(await fails(ws, 'design_new', { spec: { surface: TORUS, panels: { sheet: 'AL5005-3.0-1500x3000' } } }), /^design_new\.spec\.panels: a cage takes no panels yet/);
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
  assert.deepEqual(Object.keys(surface.properties), ['kind', 'box_m', 'torus_m', 'divisions', 'remove']); assert.match(instructions, /Cage:/);
});

test('a cage design reopens from its stored inputs with the same cage and measurements, which a fresh cage module reproduces', async () => {
  const ws = workspace(), made = await call(ws, 'design_new', { surface: BOX, name: 'again' });
  const described = await call(ws, 'design_describe', { design: 'again' }), stored = JSON.parse(readFileSync(join(ws, 'designs/again/state.json'), 'utf8'));
  assert.equal(JSON.stringify(described.measurements), JSON.stringify(made.measurements)); assert.equal(described.hash, made.hash);
  const fresh = (await import('../../core/src/modules/cage/module.ts?fresh')).default;   // no memo: the measurements are recomputed from the stored inputs
  assert.equal(JSON.stringify(fresh.api.measure(stored.surface)), JSON.stringify(made.measurements));
  const exported = JSON.parse(readFileSync(join(ws, (await call(ws, 'design_export', { format: 'json' })).files[0].path), 'utf8'));
  assert.equal(JSON.stringify(exported.measurements), JSON.stringify(made.measurements)); assert.equal(JSON.stringify(exported.surface.cage), JSON.stringify(fresh.api.cage(stored.surface)));
});
