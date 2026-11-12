import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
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
  for (const id of profiles.api.list()) {
    const profile = profiles.api.get(id);
    assert.equal(profile.id, id); assert.equal(profile.verified, false);
    assert.match(profile.source, /placeholder parameter/);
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
  for (const rel of ['limits.json', 'profiles/conventional-2026.json', 'profiles/robotic-forming.json']) {
    const expected = JSON.parse(readFileSync(join(fixtureDir, rel), 'utf8'), (key, value) => {
      if (key === 'note') return undefined;
      if (key === 'source' && ['fixture value', 'judge fixture'].includes(value)) {
        return 'placeholder parameter, not a published limit; owner to verify';
      }
      return value;
    });
    if (rel === 'limits.json') Object.assign(expected.steel.density_kg_m3, { checked_by: 'owner', checked_on: '2026-11-12' });
    assert.deepEqual(JSON.parse(readFileSync(join(dataDir, rel), 'utf8')), expected);
  }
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
