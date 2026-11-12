import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModules } from '../src/registry.ts';
import catalog from '../src/modules/catalog/module.ts';
import structure from '../src/modules/structure/module.ts';

const registry = await loadModules();
const near = (actual: number, expected: number, tolerance = 1e-10) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
const input = { span_m: 4, spacing_m: 1.2, section: 'SHS100x100x5.0', load_kpa: 1.5 };

test('registry discovers structure with only the catalogue dependency', () => {
  assert.equal(registry.get('structure'), structure);
  assert.equal(structure.kind, 'structure');
  assert.deepEqual(structure.requires, ['catalog']);
});

test('beam-deflection oracle agrees with the test formula in N and mm', () => {
  const span_mm = 4000, load_n_mm = 2, e_mpa = 200000, i_mm4 = (100 ** 4 - 90 ** 4) / 12;
  const expected_mm = 5 * load_n_mm * span_mm ** 4 / (384 * e_mpa * i_mm4);
  const actual_mm = structure.probes['beam.deflection']({ span_m: 4, w_kn_m: 2, e_mpa, i_mm4 });
  near(actual_mm, expected_mm);
  near(actual_mm, 11.631288165164293);
});

test('beam-moment oracle agrees with the simply supported equilibrium formula in kNm', () => {
  const load_kn_m = 2, span_m = 4, reaction_kn = load_kn_m * span_m / 2;
  const expected_kn_m = reaction_kn * (span_m / 2) - load_kn_m * (span_m / 2) ** 2 / 2;
  near(structure.probes['beam.moment']({ span_m, w_kn_m: load_kn_m }), expected_kn_m);
  near(expected_kn_m, 4);
});

test('purlin includes self weight, strong-axis section properties and catalogue limits with consistent units', () => {
  const result = structure.api.purlin(input), section = catalog.api.section(input.section)!;
  const load_n_mm = input.load_kpa * input.spacing_m + section.mass_kg_m * 9.81 / 1000, span_mm = input.span_m * 1000;
  near(result.w_kn_m, load_n_mm);
  near(result.deflection_mm, 5 * load_n_mm * span_mm ** 4 / (384 * catalog.api.limit('steel.e_mpa') * section.ix_mm4));
  near(result.stress_mpa, load_n_mm * span_mm ** 2 / (8 * section.zx_mm3));
  near(result.allowed_mm, span_mm / catalog.api.limit('prelim.deflection_span_ratio'));
  near(result.allowed_mpa, catalog.api.limit('prelim.capacity_factor') * section.fy_mpa);
});

test('zero applied load retains positive self weight while unloaded probes return zero', () => {
  const result = structure.api.purlin({ ...input, load_kpa: 0 });
  near(result.w_kn_m, catalog.api.section(input.section)!.mass_kg_m * 9.81 / 1000);
  assert.ok(result.deflection_mm > 0 && result.stress_mpa > 0);
  assert.equal(structure.probes['beam.moment']({ span_m: 4, w_kn_m: 0 }), 0);
  assert.equal(structure.probes['beam.deflection']({ span_m: 4, w_kn_m: 0, e_mpa: 200000, i_mm4: 1e6 }), 0);
});

test('beam span and load scaling follow fourth-power deflection and quadratic moment', () => {
  const base = { span_m: 2.5, w_kn_m: 0.7, e_mpa: 190000, i_mm4: 1.7e6 };
  const d = structure.probes['beam.deflection'], m = structure.probes['beam.moment'];
  near(d({ ...base, span_m: 5 }), 16 * d(base));
  near(d({ ...base, w_kn_m: 1.4 }), 2 * d(base));
  near(d({ ...base, e_mpa: 380000 }), d(base) / 2);
  near(d({ ...base, i_mm4: 3.4e6 }), d(base) / 2);
  near(m({ ...base, span_m: 5 }), 4 * m(base));
});

test('all preliminary outputs explain unverified parameters and no design check to a standard', () => {
  const result = structure.api.purlin(input);
  assert.equal(result.preliminary, true);
  assert.match(result.note, /[Pp]reliminary/);
  assert.match(result.note, /unverified parameters/);
  assert.match(result.note, /not a design check to any standard/);
  assert.match(result.note, /licensed structural engineer/);
});

test('purlin calls are deterministic and preserve input', () => {
  const original = JSON.stringify(input), frozen = Object.freeze({ ...input });
  assert.equal(JSON.stringify(structure.api.purlin(frozen)), JSON.stringify(structure.api.purlin(frozen)));
  assert.equal(JSON.stringify(input), original);
});

test('section and invalid physical quantities carry actionable field names', () => {
  assert.throws(() => structure.api.purlin({ ...input, section: 'missing' }), /structure.section: "missing" is not in the catalogue; use one of /);
  for (const field of ['span_m', 'spacing_m', 'load_kpa']) for (const value of [-1, NaN, Infinity]) {
    assert.throws(() => structure.api.purlin({ ...input, [field]: value }), new RegExp(`structure.${field}: use a finite`));
  }
  for (const field of ['span_m', 'spacing_m']) assert.throws(() => structure.api.purlin({ ...input, [field]: 0 }), /positive/);
  const beam = { span_m: 4, w_kn_m: 2, e_mpa: 200000, i_mm4: 1e6 };
  for (const field of ['span_m', 'w_kn_m', 'e_mpa', 'i_mm4']) {
    assert.throws(() => structure.probes['beam.deflection']({ ...beam, [field]: NaN }), new RegExp(`structure.${field}:`));
    assert.throws(() => structure.probes['beam.deflection']({ ...beam, [field]: -1 }), new RegExp(`structure.${field}:`));
  }
  for (const field of ['span_m', 'e_mpa', 'i_mm4']) assert.throws(() => structure.probes['beam.deflection']({ ...beam, [field]: 0 }), /positive/);
  assert.throws(() => structure.probes['beam.moment']({ span_m: 0, w_kn_m: 1 }), /span_m/);
  assert.throws(() => structure.api.purlin({ ...input, span_m: 1e100 }), /finite numeric range/);
});
