import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = new URL('../../../', import.meta.url);
const fixtures = new URL('./fixtures/data-sources/', import.meta.url);
const read = (url: URL) => JSON.parse(readFileSync(url, 'utf8'));
type Entry = {
  id: string; file: string; json_path: string; value: unknown; existing_source_path: string;
  sources?: { url: string; [key: string]: unknown }[];
  basis?: { kind: string; [key: string]: unknown };
};
// Exact read-only W5 manifest v3; baseline files are from 82e3d588d1b9e0e46943033040b2b2b71d7425cf.
const manifest = read(new URL('manifest-v3.json', fixtures)) as { entries: Entry[] };
const keys = (path: string): (string | number)[] => JSON.parse(`[${path.slice(2, -1).replaceAll('][', ',')}]`);
const pick = (tree: any, path: (string | number)[]): any => path.reduce((node, key) => {
  assert.ok(node !== null && typeof node === 'object' && Object.hasOwn(node, key), `missing ${String(key)}`);
  return node[key];
}, tree);
const files = [...new Set(manifest.entries.map(entry => entry.file))].sort();
const current = new Map(files.map(file => [file, read(new URL(file, root))]));
const baseline = new Map(files.map(file => [file, read(new URL(`base/${file}`, fixtures))]));
type Sidecar = Pick<Entry, 'id' | 'file' | 'json_path' | 'value' | 'sources' | 'basis'> & { verified: false };
const sidecar = read(new URL('data/sources-mirrored.json', root)) as Sidecar[];
const mirrored = (entry: Entry) => entry.file === 'judge/thresholds.json' || keys(entry.json_path)[0] === 'rationalise';
const expectedSidecar = (entry: Entry): Sidecar => ({
  id: entry.id, file: entry.file, json_path: entry.json_path, value: entry.value,
  ...(entry.sources ? { sources: entry.sources } : { basis: entry.basis }), verified: false,
});

function expectedWithMargin(file: string) {
  const expected = structuredClone(baseline.get(file));
  if (file === 'judge/thresholds.json') {
    // R62: the single authorised policy addition; verdict inventory is in .agent-work/MEASURE.md.
    Object.assign(expected.checks['prelim-purlin-deflection'], {
      params: { bad_ratio: 2, footed_hard_ratio: 0.89 },
      source: "R62 owner decision, 27 Nov 2026; review/s22-validator.md section 4: largest measured bolted/footed factor 0.88 / 0.79 = 1.114; conservative interim margin pending an engineer's figure.",
      preliminary: true, verified: false,
    });
    // R69 (ruling Z, 28 Nov 2026): the authorised stated-plan addition to brief-site; existing values unchanged.
    const site = expected.checks['brief-site'];
    Object.assign(site.params, { plan_full_m: 0.005, plan_zero_m: 0.1 });
    site.note += ' R69: optional stated plan part, two-sided worst side error for unordered compass extents; diameter uses maximum hull width and a minimum width of d(1 + cos 15 degrees)/2 for a 330 degree door-gap dome. plan_full_m = 0.005 m, half the stored 0.01 m grain; plan_zero_m = 0.1 m, the existing zero_m. Linear between. No plan part when neither new field is stored.';
  }
  return expected;
}

function checkMetadata(stamp: any, entry: Entry) {
  assert.equal(stamp.verified, false);
  if (entry.sources) {
    assert.ok(Array.isArray(stamp.sources) && stamp.sources.length > 0);
    for (const source of stamp.sources) assert.equal(new URL(source.url).protocol, 'https:');
    for (const source of entry.sources) assert.ok(stamp.sources.some((actual: unknown) =>
      JSON.stringify(actual) === JSON.stringify(source)), `${entry.id}: source copied exactly`);
  } else {
    assert.deepEqual(stamp.basis, entry.basis, 'basis copied exactly');
    assert.ok(['design-assumption', 'standard-reference'].includes(stamp.basis.kind));
    if (stamp.basis.kind === 'standard-reference') {
      assert.equal(typeof stamp.basis.reference, 'string');
      assert.ok(stamp.basis.reference.trim().length > 0, 'standard-reference requires reference text');
    }
  }
}

test('W5 manifest v3 and base 82e3d58 are complete and pinned', () => {
  const baseHash = createHash('sha256');
  for (const file of files) baseHash.update(file + '\0').update(readFileSync(new URL(`base/${file}`, fixtures)));
  assert.equal(baseHash.digest('hex'), '806eeeff80b4457ee6156bf654788d69973ef532a56be184cce42be2279fc8e0');
  assert.equal(manifest.entries.length, 116);
  assert.equal(new Set(manifest.entries.map(entry => entry.id)).size, 116);
  const hash = createHash('sha256').update(readFileSync(new URL('manifest-v3.json', fixtures))).digest('hex');
  assert.equal(hash, 'c70bc0a02f19ddf69b50cafb0082140c156a2ff225ab654f462e9087c6abace2');
});

test('all 116 values remain identical to base apart from the explicit R62 and R69 policy additions', () => {
  for (const file of files) {
    const restored = structuredClone(current.get(file));
    for (const entry of manifest.entries.filter(entry => entry.file === file)) {
      assert.deepEqual(pick(restored, keys(entry.json_path)), pick(baseline.get(file), keys(entry.json_path)), entry.id);
      const path = keys(entry.existing_source_path), stamp = pick(restored, path.slice(0, -1));
      delete stamp.sources;
      delete stamp.basis;
      stamp[path.at(-1)!] = pick(baseline.get(file), path);
    }
    const expected = expectedWithMargin(file);
    assert.deepEqual(restored, expected, file);
  }
});

test('sidecar contains exactly the mirrored entries and F116, with live paths and unchanged values', () => {
  assert.deepEqual(sidecar, manifest.entries.filter(mirrored).map(expectedSidecar));
  assert.equal(new Set(sidecar.map(row => row.id)).size, sidecar.length, 'no duplicate sidecar IDs');
  for (const row of sidecar) {
    assert.deepEqual(pick(current.get(row.file), keys(row.json_path)), row.value, row.id);
    assert.deepEqual(pick(baseline.get(row.file), keys(row.json_path)), row.value, `${row.id}: base value`);
    assert.equal(row.verified, false);
  }
});

for (const file of files.filter(file => baseline.get(file).rationalise && file.startsWith('data/'))) {
  test(`${file}: rationalise block remains byte-identical to base and agrees with judge mirrors`, () => {
    const block = (url: URL) => {
      const match = readFileSync(url, 'utf8').match(/^  "rationalise": (\{[\s\S]*?\n  \})/m);
      assert.ok(match, 'rationalise block present');
      return match[1];
    };
    assert.equal(block(new URL(file, root)), block(new URL(`base/${file}`, fixtures)));
    const tree = current.get(file);
    assert.deepEqual(tree.rationalise, current.get('judge/thresholds.json').rationalise.profiles[tree.id]);
    assert.deepEqual(tree.rationalise, read(new URL(`judge/fixtures/${file}`, root)).rationalise);
  });
}

for (const entry of manifest.entries) test(`${entry.id}: ${entry.file} ${entry.json_path} retains its value and provenance`, () => {
  const tree = current.get(entry.file), base = baseline.get(entry.file);
  assert.deepEqual(pick(tree, keys(entry.json_path)), entry.value, 'manifest value');
  assert.deepEqual(pick(tree, keys(entry.json_path)), pick(base, keys(entry.json_path)), 'base value');
  const path = keys(entry.existing_source_path), stamp = pick(tree, path.slice(0, -1));
  const rows = sidecar.filter(row => row.id === entry.id);
  const inline = stamp.sources !== undefined || stamp.basis !== undefined;
  assert.equal(Number(inline) + rows.length, 1, 'metadata attached exactly once: inline or sidecar');
  if (mirrored(entry)) {
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0], expectedSidecar(entry));
    assert.deepEqual(stamp, pick(base, path.slice(0, -1)), 'mirrored source location unchanged');
    checkMetadata(rows[0], entry);
  } else {
    assert.equal(rows.length, 0);
    assert.equal(stamp[path.at(-1)!], stamp.basis ? 'design assumption; see basis' : 'see sources');
    checkMetadata(stamp, entry);
  }
});

for (const file of files) test(`${file}: only manifest metadata differs from base; shared sources have no duplicates`, () => {
  if (!file.startsWith('data/')) {
    const original = readFileSync(new URL(`base/${file}`, fixtures), 'utf8');
    const prior = original.match(/^  "prelim-purlin-deflection": \{[\s\S]*?^  \},$/m)![0];
    const added = '  "prelim-purlin-deflection": ' +
      JSON.stringify(expectedWithMargin(file).checks['prelim-purlin-deflection'], null, 1).replaceAll('\n', '\n  ') + ',';
    const priorSite = original.match(/^  "brief-site": \{[\s\S]*?^  \},$/m)![0];
    const addedSite = '  "brief-site": ' +
      JSON.stringify(expectedWithMargin(file).checks['brief-site'], null, 1).replaceAll('\n', '\n  ') + ',';
    assert.equal(readFileSync(new URL(file, root), 'utf8'), original.replace(prior, added).replace(priorSite, addedSite),
      `${file}: byte-identical except the exact R62 and R69 policy additions`);
    return;
  }
  const restored = structuredClone(current.get(file));
  const entries = manifest.entries.filter(entry => entry.file === file && !mirrored(entry));
  for (const sourcePath of new Set(entries.map(entry => entry.existing_source_path))) {
    const path = keys(sourcePath), stamp = pick(restored, path.slice(0, -1));
    const old = pick(baseline.get(file), path.slice(0, -1));
    const shared = entries.filter(entry => entry.existing_source_path === sourcePath);
    const sources = [...new Map(shared.flatMap(entry => entry.sources ?? []).map(source => [JSON.stringify(source), source])).values()];
    if (sources.length) assert.deepEqual(stamp.sources, sources, `${file} ${sourcePath}: exact merged sources`);
    else assert.equal(stamp.sources, undefined);
    const bases = shared.flatMap(entry => entry.basis ? [entry.basis] : []);
    if (bases.length) {
      assert.ok(bases.every(basis => JSON.stringify(basis) === JSON.stringify(bases[0])), 'shared basis must agree');
      assert.deepEqual(stamp.basis, bases[0]);
    } else assert.equal(stamp.basis, undefined);
    delete stamp.sources;
    delete stamp.basis;
    stamp[path.at(-1)!] = old[path.at(-1)!];
  }
  assert.deepEqual(restored, baseline.get(file), `${fileURLToPath(new URL(file, root))}: all original fields unchanged`);
});
