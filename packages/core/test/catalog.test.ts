import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, afterEach, test } from 'node:test';
import catalog from '../src/modules/catalog/module.ts';
import profiles from '../src/modules/profiles/module.ts';
import type { SectionDimensions } from '../src/model.ts';

const dataDir = fileURLToPath(new URL('../../../data/', import.meta.url));
const fixtureDir = fileURLToPath(new URL('../../../judge/fixtures/data/', import.meta.url));
const scratch = fileURLToPath(new URL('../../../.agent-work/fs-core/', import.meta.url));
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'catalog-'));
afterEach(() => catalog.api.setDataDir(dataDir));
after(() => {
  const trash = join(scratch, '../trash');
  mkdirSync(trash, { recursive: true });
  renameSync(run, join(trash, basename(run)));
});
function close(actual: number, expected: number, tolerance = 1e-10): void {
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
}
function dataFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? dataFiles(join(dir, entry.name)) : [join(dir, entry.name)]);
}
function read(file: string) { return JSON.parse(readFileSync(file, 'utf8')); }

test('section.properties probe includes both inertias and section modulus from the API', () => {
  const inputs: SectionDimensions[] = [
    { family: 'RHS', b_mm: 65, d_mm: 125, t_mm: 3, r_out_mm: 7 },
    { family: 'CHS', od_mm: 101, t_mm: 3.5 },
  ];
  for (const input of inputs) {
    const { area_mm2, ix_mm4, iy_mm4, zx_mm3, mass_kg_m } = catalog.api.properties(input);
    assert.deepEqual(catalog.probes['section.properties'](input), { area_mm2, ix_mm4, iy_mm4, zx_mm3, mass_kg_m });
  }
});

test('all nine required sections resolve with the designation dimensions', () => {
  const required = [
    ['SHS50x50x3.0', 50, 50, 3], ['SHS75x75x4.0', 75, 75, 4], ['SHS100x100x5.0', 100, 100, 5],
    ['SHS150x150x6.0', 150, 150, 6], ['RHS100x50x4.0', 100, 50, 4], ['RHS150x100x5.0', 150, 100, 5],
  ] as const;
  for (const [name, d_mm, b_mm, t_mm] of required) {
    const row = catalog.api.section(name)!;
    assert.ok(row.family === 'SHS' || row.family === 'RHS');
    assert.deepEqual([row.d_mm, row.b_mm, row.t_mm, row.r_out_mm], [d_mm, b_mm, t_mm, (t_mm > 3 ? 2.5 : 2) * t_mm]);
    assert.equal(row.source, "placeholder corner radius (2.5 t above 3 mm, 2 t otherwise), recalled and unverified; to be confirmed against a manufacturer's table to AS/NZS 1163");
  }
  for (const [name, od_mm, t_mm] of [['CHS88.9x4.0', 88.9, 4], ['CHS114.3x4.5', 114.3, 4.5], ['CHS168.3x6.4', 168.3, 6.4]] as const) {
    const row = catalog.api.section(name)!;
    assert.equal(row.family, 'CHS');
    assert.ok(row.family === 'CHS');
    assert.deepEqual([row.od_mm, row.t_mm], [od_mm, t_mm]);
  }
  for (const row of catalog.api.sections()) {
    assert.equal(row.standard, 'AS/NZS 1163');
    assert.equal(row.grade, 'C350L0');
    assert.equal(row.fy_mpa, 350);
    assert.equal(row.preliminary, true);
    assert.equal(row.verified, false);
  }
  assert.equal(catalog.api.sections().length, 9);
  assert.equal(catalog.api.sections({ family: 'RHS' }).length, 2);
  assert.throws(() => catalog.api.sections({ family: 'absent' }), /use one of SHS, RHS, CHS, I/);
  assert.equal(catalog.api.section('unknown'), undefined);
});

test('sharp SHS agrees with the hand area, inertia, modulus and density formulas', () => {
  const row = catalog.api.properties({ family: 'SHS', b_mm: 100, d_mm: 100, t_mm: 5 });
  const area_mm2 = 100 ** 2 - 90 ** 2;
  const ix_mm4 = (100 ** 4 - 90 ** 4) / 12;
  assert.equal(row.area_mm2, area_mm2); assert.equal(row.depth_mm, 100);
  close(row.ix_mm4, ix_mm4); close(row.iy_mm4, ix_mm4); close(row.zx_mm3, ix_mm4 / 50);
  close(row.mass_kg_m, area_mm2 * 1e-6 * 7850);
});

test('CHS agrees with the hand annulus formulas', () => {
  const row = catalog.api.properties({ family: 'CHS', od_mm: 100, t_mm: 5 });
  const area_mm2 = Math.PI * (100 ** 2 - 90 ** 2) / 4;
  const ix_mm4 = Math.PI * (100 ** 4 - 90 ** 4) / 64;
  close(row.area_mm2, area_mm2); close(row.ix_mm4, ix_mm4); close(row.iy_mm4, ix_mm4);
  close(row.zx_mm3, ix_mm4 / 50); close(row.mass_kg_m, area_mm2 * 1e-6 * 7850);
  assert.equal(row.depth_mm, 100);
});

// Independent horizontal-strip quadrature of a rounded outline, without a corner-inertia formula.
function integrate(b_mm: number, d_mm: number, r_mm: number) {
  let area_mm2 = 0, ix_mm4 = 0, iy_mm4 = 0;
  const step_mm = d_mm / 20000;
  for (let i = 0; i < 20000; i++) {
    const y_mm = -d_mm / 2 + (i + 0.5) * step_mm;
    const inset_mm = Math.max(0, Math.abs(y_mm) - (d_mm / 2 - r_mm));
    const width_mm = b_mm - 2 * r_mm + 2 * Math.sqrt(r_mm ** 2 - inset_mm ** 2);
    area_mm2 += width_mm * step_mm;
    ix_mm4 += y_mm ** 2 * width_mm * step_mm;
    iy_mm4 += width_mm ** 3 / 12 * step_mm;
  }
  return { area_mm2, ix_mm4, iy_mm4 };
}

test('rounded RHS matches independent quadrature on both axes, including inner-radius clamping', () => {
  for (const r_out_mm of [10, 3]) {
    const row = catalog.api.properties({ family: 'RHS', b_mm: 100, d_mm: 150, t_mm: 5, r_out_mm });
    const outer = integrate(100, 150, r_out_mm), inner = integrate(90, 140, Math.max(0, r_out_mm - 5));
    for (const key of ['area_mm2', 'ix_mm4', 'iy_mm4'] as const) close(row[key], outer[key] - inner[key], 2e-6);
    assert.ok(row.ix_mm4 > row.iy_mm4);
    close(row.zx_mm3, row.ix_mm4 / 75);
  }
});

test('rounded SHS subtracts the corner area; a fully rounded square equals CHS', () => {
  const row = catalog.api.properties({ family: 'SHS', b_mm: 100, d_mm: 100, t_mm: 5, r_out_mm: 10 });
  close(row.area_mm2, 1900 - (4 - Math.PI) * (10 ** 2 - 5 ** 2));
  close(row.ix_mm4, row.iy_mm4);
  const round = catalog.api.properties({ family: 'SHS', b_mm: 100, d_mm: 100, t_mm: 5, r_out_mm: 50 });
  const circle = catalog.api.properties({ family: 'CHS', od_mm: 100, t_mm: 5 });
  for (const key of ['area_mm2', 'ix_mm4', 'iy_mm4', 'mass_kg_m'] as const) close(round[key], circle[key]);
});

test('I-section uses two flanges plus a web and the parallel-axis theorem', () => {
  const row = catalog.api.properties({ family: 'I', d_mm: 200, bf_mm: 100, tf_mm: 10, tw_mm: 6 });
  close(row.area_mm2, 2 * 100 * 10 + 180 * 6);
  close(row.ix_mm4, 2 * (100 * 10 ** 3 / 12 + 100 * 10 * 95 ** 2) + 6 * 180 ** 3 / 12);
  close(row.iy_mm4, 2 * 10 * 100 ** 3 / 12 + 180 * 6 ** 3 / 12);
  close(row.zx_mm3, row.ix_mm4 / 100);
});

test('invalid dimensions fail instead of producing plausible properties', () => {
  const invalid = [
    { family: 'CHS', od_mm: 100, t_mm: 50 }, { family: 'CHS', od_mm: Infinity, t_mm: 5 },
    { family: 'SHS', b_mm: 100, d_mm: 90, t_mm: 5 },
    { family: 'RHS', b_mm: 100, d_mm: 150, t_mm: 0 },
    { family: 'RHS', b_mm: 100, d_mm: 150, t_mm: 5, r_out_mm: -1 },
    { family: 'RHS', b_mm: 100, d_mm: 150, t_mm: 5, r_out_mm: 51 },
    { family: 'I', d_mm: 200, bf_mm: 100, tf_mm: 100, tw_mm: 6 },
    { family: 'I', d_mm: 200, bf_mm: 100, tf_mm: 10, tw_mm: NaN }, { family: 'other' },
  ];
  for (const dims of invalid) assert.throws(() => catalog.api.properties(dims as SectionDimensions), /catalog:/);
});

test('steel mass converts square millimetres and metres to kilograms', () => {
  close(catalog.probes['steel.mass']({ area_mm2: 1900, length_m: 6 }), 89.49);
  assert.equal(catalog.probes['steel.mass']({ area_mm2: 1900, length_m: 0 }), 0);
  assert.throws(() => catalog.probes['steel.mass']({ area_mm2: 1, length_m: -1 }), /length_m/);
});

test('all three sheets inherit provenance and have the requested stock dimensions', () => {
  const rows = catalog.api.sheets();
  assert.deepEqual(rows.map(row => [row.name, row.width_m, row.length_m]), [
    ['AL5005-3.0-1200x2400', 1.2, 2.4], ['AL5005-3.0-1200x3000', 1.2, 3], ['AL5005-3.0-1500x3000', 1.5, 3],
  ]);
  for (const row of rows) {
    assert.equal(row.thickness_mm, 3); assert.equal(row.min_roll_radius_m, 0.6);
    assert.equal(row.verified, false); assert.match(row.source, /placeholder parameter/);
    assert.deepEqual(catalog.api.sheet(row.name), row);
  }
  assert.equal(catalog.api.sheet('absent'), undefined);
});

test('limit resolves profile overrides first, including zero, and otherwise uses base limits', () => {
  const profile = profiles.api.get('robotic-forming');
  assert.equal(catalog.api.limit('roll.min_radius_per_depth.RHS', profile), 3);
  assert.equal(catalog.api.limit('steel.density_kg_m3', profile), 7850);
  profile.limits.steel = { density_kg_m3: { value: 0, source: 'test override', verified: false } };
  assert.equal(catalog.api.limit('steel.density_kg_m3', profile), 0);
  assert.throws(() => catalog.api.limit('missing.path', profile), /missing\.path/);
  assert.throws(() => catalog.api.limit('steel'), /steel/);
  assert.throws(() => catalog.api.limit('__proto__.value'), /__proto__\.value/);
});

test('setDataDir loads alternate data, recomputes properties on reload and isolates returned rows', () => {
  catalog.api.setDataDir(fixtureDir);
  assert.equal(catalog.api.section('SHS25x25x2.0')?.family, 'SHS');
  const dir = join(run, 'alternate');
  cpSync(dataDir, dir, { recursive: true });
  catalog.api.setDataDir(dir);
  const before = catalog.api.section('SHS100x100x5.0')!;
  const limits = read(join(dir, 'limits.json'));
  limits.steel.density_kg_m3.value = 8000;
  writeFileSync(join(dir, 'limits.json'), JSON.stringify(limits));
  const after = catalog.api.section(before.name)!;
  close(after.mass_kg_m, after.area_mm2 * 1e-6 * 8000);
  assert.notEqual(after.mass_kg_m, before.mass_kg_m);
  after.area_mm2 = -1;
  assert.ok(catalog.api.section(before.name)!.area_mm2 > 0);
  const file = read(join(dir, 'catalog/au-shs.json'));
  file.sections[2].t_mm = 4;
  writeFileSync(join(dir, 'catalog/au-shs.json'), JSON.stringify(file));
  assert.notEqual(catalog.api.section(before.name)!.area_mm2, before.area_mm2);
});

test('no data file stores derived section properties at any depth', () => {
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      assert.doesNotMatch(key, /^(area|mass|ix|iy|zx)/i);
      visit(value);
    }
  };
  for (const file of dataFiles(dataDir)) visit(read(file));
});

test('every datum has provenance; only the owner-checked steel density is verified', () => {
  const verified: string[] = [];
  const stamp = (node: Record<string, unknown>, path: string): void => {
    assert.equal(typeof node.source, 'string', path); assert.equal(typeof node.verified, 'boolean', path);
    assert.ok((node.source as string).length > 8);
    if (node.verified) {
      verified.push(path); assert.equal(node.checked_by, 'owner'); assert.equal(node.checked_on, '2026-11-12');
    }
  };
  const visit = (node: unknown, path: string): void => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    if ('value' in node) stamp(node as Record<string, unknown>, path);
    else for (const [key, value] of Object.entries(node)) visit(value, path + '.' + key);
  };
  for (const file of dataFiles(dataDir)) {
    const data = read(file);
    if (data.sections || data.sheets || data.rules) stamp(data, basename(file));
    for (const row of data.sections ?? data.sheets ?? []) stamp({ ...data, ...row }, row.name);
    visit(data, basename(file));
    assert.doesNotMatch(JSON.stringify(data), /fixture/i);
  }
  assert.deepEqual(verified, ['limits.json.steel.density_kg_m3']);
  assert.equal(catalog.api.limit('steel.density_kg_m3'), 7850);
});

test('catalogue diagnostics name supported families and at most twelve known limit paths', () => {
  assert.throws(() => catalog.api.properties({ family: 'other' } as unknown as SectionDimensions),
    /unsupported section family; use one of SHS, RHS, CHS, I/);
  const profile = profiles.api.get('robotic-forming');
  profile.limits.extra = Object.fromEntries(Array.from({ length: 15 }, (_, i) =>
    [`limit_${i}`, { value: i, source: 'test limit', verified: false }]));
  assert.throws(() => catalog.api.limit('nope.nothing', profile), error => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /nope.nothing; use a known limit path: /);
    const [listed, remainder] = error.message.split('known limit path: ')[1]!.split(' (+');
    assert.equal(listed!.split(', ').length, 12);
    assert.match(remainder!, /^\d+ more; \d+ total\)$/);
    for (const path of listed!.split(', ')) assert.ok(Number.isFinite(catalog.api.limit(path, profile)));
    return true;
  });
});

test('bad catalogue provenance identifies the file and row for both sections and sheets', () => {
  const dir = join(run, 'bad-provenance');
  cpSync(dataDir, dir, { recursive: true });
  catalog.api.setDataDir(dir);
  const sectionPath = join(dir, 'catalog/au-shs.json'), file = read(sectionPath);
  file.sections[1].source = '';
  writeFileSync(sectionPath, JSON.stringify(file));
  assert.throws(() => catalog.api.sections(), error => {
    assert.ok(error instanceof Error);
    assert.ok(error.message.includes(`${sectionPath} sections[1] (SHS75x75x4.0)`));
    assert.match(error.message, /supply source and verified/);
    return true;
  });
  const sheetPath = join(dir, 'cladding/au-aluminium.json'), sheets = read(sheetPath);
  sheets.sheets[0].verified = true; // A row override must not inherit the file's stamp.
  writeFileSync(sheetPath, JSON.stringify(sheets));
  assert.throws(() => catalog.api.sheets(), error => {
    assert.ok(error instanceof Error);
    assert.ok(error.message.includes(`${sheetPath} sheets[0] (`));
    assert.match(error.message, /checked_by and checked_on/);
    return true;
  });
});
