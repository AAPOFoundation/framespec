import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, afterEach, test } from 'node:test';
import profiles from '../src/modules/profiles/module.ts';

const dataDir = fileURLToPath(new URL('../../../data/', import.meta.url));
const fixtureDir = fileURLToPath(new URL('../../../judge/fixtures/data/', import.meta.url));
const scratch = fileURLToPath(new URL('../../../.agent-work/fs-core/', import.meta.url));
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'profiles-'));
afterEach(() => profiles.api.setDataDir(dataDir));
after(() => {
  const trash = join(scratch, '../trash');
  mkdirSync(trash, { recursive: true });
  renameSync(run, join(trash, basename(run)));
});

test('both fabrication profiles load in stable order with honest provenance', () => {
  assert.deepEqual(profiles.api.list(), ['conventional-2026', 'robotic-forming']);
  const sources: Record<string, string> = {
    'conventional-2026': 'placeholder parameter, not a published limit; owner to verify',
    'robotic-forming': 'design assumption; see basis',
  };
  for (const id of profiles.api.list()) {
    const profile = profiles.api.get(id);
    assert.equal(profile.id, id); assert.equal(profile.verified, false);
    assert.equal(profile.source, sources[id]);
  }
});

test('conventional fabrication excludes spline members, double panels and printed nodes', () => {
  const { rules } = profiles.api.get('conventional-2026');
  assert.deepEqual(rules.member_shapes, ['straight', 'arc']);
  assert.deepEqual(rules.panel_classes, ['flat', 'single']);
  assert.equal(rules.member_shapes.includes('spline'), false);
  assert.equal(rules.panel_classes.includes('double'), false);
  assert.equal(rules.catalogue_only, true); assert.equal(rules.printed_nodes, false);
});

test('robotic forming preserves free-form capabilities and weight overrides', () => {
  const profile = profiles.api.get('robotic-forming');
  assert.ok(profile.rules.member_shapes.includes('spline'));
  assert.ok(profile.rules.panel_classes.includes('double'));
  assert.equal(profile.rules.printed_nodes, true); assert.equal(profile.rules.catalogue_only, false);
  assert.equal(profile.weights['section-in-catalog'], 1);
  assert.deepEqual(profile.not_critical, ['section-in-catalog']);
});

test('unknown IDs report the available choices without allowing path traversal', () => {
  for (const id of ['missing', '../limits']) assert.throws(() => profiles.api.get(id), {
    message: `profile: "${id}" is unknown; use one of conventional-2026, robotic-forming`,
  });
});

test('limit and profile files preserve fixture numbers and structure with replacement provenance', () => {
  const content = (key: string, value: unknown) =>
    ['note', 'source', 'checked_by', 'checked_on'].includes(key) ? undefined : value;
  type Entry = {
    id: string; file: string; json_path: string; value: unknown; existing_source_path: string;
    sources?: Record<string, unknown>[]; basis?: Record<string, unknown>;
  };
  const provenance = new URL('./fixtures/data-sources/', import.meta.url);
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  const manifestText = readFileSync(new URL('manifest-v3.json', provenance), 'utf8');
  assert.equal(hash(manifestText), 'c70bc0a02f19ddf69b50cafb0082140c156a2ff225ab654f462e9087c6abace2');
  const manifest = JSON.parse(manifestText) as { entries: Entry[] };
  const baseHashes = {
    'limits.json': '93fd21e1110f75a0ad9a88d943f82e4a99a929275b15cbb27c7e68d521e91066',
    'profiles/conventional-2026.json': 'c7044a70e74f929e1341c29238f36b687133ad27e6e242ce1153e0c392c3c1c8',
    'profiles/robotic-forming.json': '51435dfe3935f671c287b62e36ce86765979cc68615afb8ca1d46a191b9ddf87',
  };
  const sidecar = JSON.parse(readFileSync(join(dataDir, 'sources-mirrored.json'), 'utf8'));
  const keys = (path: string): string[] => JSON.parse(`[${path.slice(2, -1).replaceAll('][', ',')}]`);
  const pick = (tree: any, path: string[]) => path.reduce((node, key) => node[key], tree);
  for (const [rel, baseHash] of Object.entries(baseHashes)) {
    const expected = JSON.parse(readFileSync(join(fixtureDir, rel), 'utf8'), content);
    const actualText = readFileSync(join(dataDir, rel), 'utf8');
    const baseText = readFileSync(new URL(`base/data/${rel}`, provenance), 'utf8');
    assert.equal(hash(baseText), baseHash, `${rel}: independent base fixture`);
    const expectedFile = JSON.parse(baseText);
    const mirrored = [];
    for (const entry of manifest.entries.filter(entry => entry.file === `data/${rel}`)) {
      const path = keys(entry.existing_source_path).slice(0, -1);
      const metadata = entry.sources ? { sources: entry.sources } : { basis: entry.basis };
      if (path[0] === 'rationalise') {
        mirrored.push({
          id: entry.id, file: entry.file, json_path: entry.json_path, value: entry.value, ...metadata, verified: false,
        });
      } else {
        // Add only the exact W5 provenance; keep the original judge-fixture comparison intact.
        Object.assign(pick(expected, path), metadata);
        Object.assign(pick(expectedFile, path), {
          source: entry.sources ? 'see sources' : 'design assumption; see basis', ...metadata, verified: false,
        });
      }
    }
    assert.deepEqual(sidecar.filter((row: { file: string }) => row.file === `data/${rel}`), mirrored);
    assert.deepEqual(JSON.parse(actualText), expectedFile, `${rel}: every metadata field pinned exactly`);
    assert.deepEqual(JSON.parse(actualText, content), expected);
    if (rel === 'limits.json') {
      // This is the sole pre-existing owner-verified entry; preserve even its original bytes.
      const density = (text: string) => text.match(/"steel": \{\n(    "density_kg_m3": \{[\s\S]*?\n    \})/)?.[1];
      assert.ok(density(baseText));
      assert.equal(density(actualText), density(baseText), 'owner-verified steel density remains byte-equal to base');
    }
  }
  const inspect = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) inspect(path);
      else if (entry.name.endsWith('.json')) JSON.parse(readFileSync(path, 'utf8'), (key, value) => {
        if (key === 'source') assert.doesNotMatch(value, /fixture value/i, path);
        return value;
      });
    }
  };
  inspect(dataDir);
});

test('setDataDir switches profiles and returned objects cannot mutate later loads', () => {
  const dir = join(run, 'alternate');
  mkdirSync(dir);
  cpSync(join(dataDir, 'profiles'), join(dir, 'profiles'), { recursive: true });
  const extra = { ...profiles.api.get('conventional-2026'), id: 'a-custom' };
  writeFileSync(join(dir, 'profiles/a-custom.json'), JSON.stringify(extra));
  writeFileSync(join(dir, 'profiles/ignored.txt'), 'not a profile');
  profiles.api.setDataDir(dir);
  assert.deepEqual(profiles.api.list(), ['a-custom', 'conventional-2026', 'robotic-forming']);
  const loaded = profiles.api.get('a-custom');
  loaded.rules.member_shapes.push('spline');
  assert.equal(profiles.api.get('a-custom').rules.member_shapes.includes('spline'), false);
  extra.title = 'Updated profile title';
  writeFileSync(join(dir, 'profiles/a-custom.json'), JSON.stringify(extra));
  assert.equal(profiles.api.get('a-custom').title, extra.title);
});

test('a filename and profile ID mismatch fails explicitly', () => {
  const dir = join(run, 'mismatch');
  mkdirSync(join(dir, 'profiles'), { recursive: true });
  writeFileSync(join(dir, 'profiles/wrong.json'), JSON.stringify({ ...profiles.api.get('conventional-2026') }));
  profiles.api.setDataDir(dir);
  assert.throws(() => profiles.api.get('wrong'), { message: 'profile: "wrong" has mismatched id "conventional-2026"' });
});
