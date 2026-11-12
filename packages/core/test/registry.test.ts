import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { loadModules } from '../src/registry.ts';
import { canonical, NOTICE, specHash } from '../src/model.ts';
import type { Spec } from '../src/model.ts';

const scratch = fileURLToPath(new URL('../../../.agent-work/fs-core/', import.meta.url));
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'registry-'));
after(() => {
  const trash = join(scratch, '../trash');
  mkdirSync(trash, { recursive: true });
  renameSync(run, join(trash, basename(run)));
});
function fixture(modules: Record<string, string>): string {
  const dir = mkdtempSync(join(run, 'modules-'));
  for (const [name, source] of Object.entries(modules)) {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, 'module.ts'), source);
  }
  return dir;
}

test('registry discovers modules in folder order and skips folders without module.ts', async () => {
  const dir = fixture({
    'z-last': "export default {id:'alpha',kind:'shape',version:1};",
    'a-first': "export default {id:'zeta',kind:'shape',version:1};",
  });
  mkdirSync(join(dir, 'b-empty'));
  writeFileSync(join(dir, 'ignored.ts'), 'throw new Error("not a module folder");');
  const registry = await loadModules(dir);
  assert.deepEqual(registry.ids(), ['zeta', 'alpha']);
  assert.deepEqual(registry.ofKind('shape').map(module => module.id), ['zeta', 'alpha']);
  assert.deepEqual(registry.ofKind('absent'), []);
  registry.ids().pop();
  registry.ofKind('shape').pop();
  assert.equal(registry.ids().length, 2);
});

test('duplicate IDs fail before init', async () => {
  const dir = fixture({
    a: "export default {id:'same',kind:'test',version:1,init(){throw Error('init ran');}};",
    b: "export default {id:'same',kind:'test',version:1};",
  });
  await assert.rejects(loadModules(dir), { message: 'registry: duplicate module id same' });
});

test('missing requirements fail before init', async () => {
  const dir = fixture({ a: "export default {id:'a',kind:'test',version:1,requires:['b'],init(){throw Error('init ran');}};" });
  await assert.rejects(loadModules(dir), { message: 'registry: module a requires b, which is not present' });
});

test('init receives get for every module and runs in discovery order', async () => {
  const dir = fixture({
    a: `export default { id:'a',kind:'test',version:1,requires:['z'],api:{answer:0},
      init(get) {this.api.answer=get('z').api.answer;get('z').api.calls.push('a');} };`,
    z: `export default { id:'z',kind:'test',version:1,api:{answer:42,calls:[]},
      init(get) {get('z').api.calls.push('z');} };`,
  });
  const registry = await loadModules(dir);
  assert.equal(registry.get('a').api?.answer, 42);
  assert.deepEqual(registry.get('z').api?.calls, ['a', 'z']);
  assert.throws(() => registry.get('unknown'), { message: 'registry: module unknown is not present' });
});

test('a broken module import is not mistaken for an absent module.ts', async () => {
  const dir = fixture({ a: "import './missing.ts'; export default {id:'a',kind:'test',version:1};" });
  await assert.rejects(loadModules(dir), /missing\.ts/);
});

test('an empty module directory loads and malformed descriptors fail clearly', async () => {
  assert.deepEqual((await loadModules(fixture({}))).ids(), []);
  await assert.rejects(loadModules(fixture({ a: 'export default {};' })), { message: 'registry: invalid module in a' });
});

test('the default directory discovers catalogue and profiles without registration', async () => {
  const registry = await loadModules();
  assert.equal(registry.get('catalog').kind, 'catalog');
  assert.equal(registry.get('profiles').kind, 'profiles');
});

test('canonical sorts nested keys, including integer-looking keys, without reordering arrays', () => {
  const input = { z: [{ b: 2, a: 1 }, 3], a: { '2': 2, '10': 10 } };
  assert.equal(canonical(input), '{"a":{"10":10,"2":2},"z":[{"a":1,"b":2},3]}');
  assert.equal(canonical(JSON.parse('{"__proto__":{"z":1,"a":2},"a":"\\n"}')),
    '{"__proto__":{"a":2,"z":1},"a":"\\n"}');
  assert.deepEqual(Object.keys(input), ['z', 'a']);
});

test('canonical retains JSON omission, null and escaping semantics and rejects unrepresentable values', () => {
  assert.equal(canonical({ z: undefined, a: [undefined, NaN, Infinity, '"'] }), '{"a":[null,null,null,"\\\""]}');
  assert.equal(canonical({ toJSON: () => ({ z: 1, a: 2 }) }), '{"a":2,"z":1}');
  assert.equal(canonical(null), 'null');
  assert.throws(() => canonical(undefined), /no JSON representation/);
  assert.throws(() => canonical(1n), TypeError);
  const cyclic: { self?: unknown } = {};
  cyclic.self = cyclic;
  assert.throws(() => canonical(cyclic), TypeError);
});

test('specHash is the first 16 SHA-256 hex digits, ignores only the top-level id and is order-independent', () => {
  const spec: Spec = { id: 'first', profile: 'conventional-2026',
    surface: { kind: 'extrude', length_m: 2, profile: { start: [0, 0], segments: [{ to: [1, 1] }] } } };
  const expected = createHash('sha256').update(
    '{"profile":"conventional-2026","surface":{"kind":"extrude","length_m":2,"profile":{"segments":[{"to":[1,1]}],"start":[0,0]}}}',
  ).digest('hex').slice(0, 16);
  assert.equal(specHash(spec), expected);
  assert.equal(specHash({ surface: spec.surface, profile: spec.profile, id: 'renamed' }), expected);
  assert.notEqual(specHash({ ...spec, profile: 'robotic-forming' }), expected);
  assert.notEqual(specHash({ ...spec, surface: { ...spec.surface, length_m: 3 } as Spec['surface'] }), expected);
  assert.equal(spec.id, 'first');
  assert.equal(NOTICE, 'Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.');
});

test('catalog and profiles share the data directory through init in both setter directions', async () => {
  const registry = await loadModules(), catalog = registry.get('catalog').api!, profiles = registry.get('profiles').api!;
  const original = catalog.getDataDir(), alternate = join(run, 'shared-data');
  mkdirSync(join(alternate, 'profiles'), { recursive: true });
  writeFileSync(join(alternate, 'profiles/custom.json'), JSON.stringify({ id: 'custom', title: 'Alternate folder' }));
  writeFileSync(join(alternate, 'limits.json'), JSON.stringify({ marker: { value: 42 } }));
  try {
    catalog.setDataDir(alternate);
    assert.equal(profiles.getDataDir(), alternate);
    assert.deepEqual(profiles.list(), ['custom']);
    assert.equal(profiles.get('custom').title, 'Alternate folder');
    assert.equal(catalog.limit('marker'), 42);
    profiles.setDataDir(original);
    assert.equal(catalog.getDataDir(), original);
    assert.equal(catalog.limit('steel.density_kg_m3'), 7850);
    profiles.setDataDir(alternate);
    assert.equal(catalog.getDataDir(), alternate);
    assert.equal(catalog.limit('marker'), 42);
    catalog.setDataDir(original);
    assert.ok(profiles.list().includes('conventional-2026'));
  } finally {
    catalog.setDataDir(original);
  }
});

test('model admits rational patch weights and panel size constraints', () => {
  const spec: Spec = { id: 'weighted', profile: 'robotic-forming',
    surface: { kind: 'patch', control: [[[0, 0, 0, 0.5]]] },
    panels: { sheet: 'test', joint_m: 0.01, max_width_m: 1, max_length_m: 2 } };
  assert.equal(spec.surface.kind === 'patch' && spec.surface.control[0]![0]![3], 0.5);
  assert.deepEqual([spec.panels!.max_width_m, spec.panels!.max_length_m], [1, 2]);
});
