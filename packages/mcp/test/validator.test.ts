import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { call, document, jobRun, jobsFile, workspace } from './helpers.ts';
import { definitions, instructions } from '../src/tools/index.ts';
import { scored, scope } from '../src/common.ts';
import { translate } from '../src/validate.ts';
import { typeRows } from '../src/schedules.ts';
import { checkCount } from '../../core/src/modules/panels/divide.ts';
import { guard } from '../../core/src/modules/framing/stock.ts';

const job = jobsFile.jobs[0];

test('score scope travels through every scored response and cached scoring returns the same promise', async () => {
  const { ws } = await jobRun();
  const doc = await document(ws);
  assert.equal(scored(doc), scored(doc));
  for (const [tool, args] of [['design_score', {}], ['design_export', { format: 'json' }], ['design_describe', {}]] as const) {
    const r = await call(ws, tool, args);
    assert.equal((r.score ?? r).scope, scope);
    for (const card of Object.values(r.profiles ?? {}) as any[]) assert.equal(card.scope, scope);
  }
  const frame = await call(ws, 'frame_set', job.steps[1][1]);
  assert.match(frame.structure_note, /Preliminary checks run:.*prelim-purlin-bending.*prelim-purlin-deflection.*prelim-span-depth/);
  assert.equal(frame.score.scope, scope);
});

test('new from a complete spec and panels without a frame return the correct next tool', async () => {
  const ws = workspace(), input = { surface: job.steps[0][1].surface, frame: job.steps[1][1], panels: job.steps[2][1] };
  assert.equal((await call(ws, 'design_new', { name: 'complete', spec: input })).next, 'design_export');
  await call(ws, 'design_new', { name: 'skin', surface: input.surface });
  const panels = await call(ws, 'panels_set', { design: 'skin', ...input.panels });
  assert.equal(panels.next, 'frame_set');
  assert.ok(panels.pattern_m.every((p: any) => p.type && p.width_m > 0 && p.length_m > 0));
});

test('tool contract teaches coordinate directions, upper spacings, cap supports and per-type patterns within budget', () => {
  const contract = JSON.stringify(definitions) + instructions;
  assert.ok(Buffer.byteLength(contract) <= 9000);
  for (const phrase of ['[x, z]', 'z up', 'vertical axis', 'left of x-z travel', 'i advances x', 'j advances y',
    'ribs v, purlins u', 'spacing maxima', 'per-type pattern_m', '0.05 m']) assert.ok(contract.includes(phrase), phrase);
  const supports = (definitions.find(d => d.name === 'frame_set')!.inputSchema as any).properties.supports;
  assert.equal(supports.default, 'low');
  assert.match(supports.description, /Patch\/formfind\/cage only/);
  assert.match(supports.description, /low: ends <=0\.05 m above perimeter min \(cage: lowest node\)/);
  assert.match(supports.description, /perimeter: boundary ends \(cage: needs opening\)/);
  const catalog = definitions.find(d => d.name === 'catalog_find')!.inputSchema as any;
  assert.deepEqual(catalog.properties.family.enum, ['SHS', 'RHS', 'CHS']);
});

test('refusals distinguish names, undersized nets, number types, missing arc sides and module messages', async () => {
  const ws = workspace();
  await assert.rejects(call(ws, 'design_new', { ...job.steps[0][1], name: 'BAD' }), /design-copy/);
  await assert.rejects(call(ws, 'design_new', { surface: { kind: 'patch', control: [[[0, 0, 0]]] } }), /at least 4 entries/);
  for (const rise_m of [null, '2']) await assert.rejects(call(ws, 'design_new', {
    surface: { kind: 'extrude', arch: { span_m: 4, rise_m }, length_m: 4 } }), /rise_m: expected a number/);
  await assert.rejects(call(ws, 'design_new', { surface: { kind: 'extrude', length_m: 4,
    profile: { start: [0, 0], segments: [{ to: [2, 0], radius_m: 2 }] } } }), /surface.profile.segments\[0\].bulge: arc side is missing; set left or right/);
  assert.throws(() => translate('design_export', Error('export.format: SVG exceeds limit 400000 bytes; use json')), /design_export.format: SVG exceeds limit 400000 bytes; use json/);
  assert.throws(() => translate('frame_set', Error('structure.section: missing catalogue section; choose SHS100x100x5.0')),
    /frame_set.purlin_section: missing catalogue section; choose SHS/);
  assert.throws(() => translate('panels_set', Error('surface.curvature.normal: singular surface point; revise the surface')),
    /panels_set.design: singular surface point; revise the surface/);
});

test('resource guards name observed counts and limits and leave the session usable', async () => {
  guard(20_000); checkCount(50_000);
  assert.throws(() => guard(20_001), /member count 20001 exceeds limit 20000/);
  assert.throws(() => checkCount(50_001), /panel count 50001 exceeds limit 50000/);
  const ws = workspace(), control = Array.from({ length: 300 }, () => Array.from({ length: 300 }, () => [0, 0, 0]));
  await assert.rejects(call(ws, 'design_new', { surface: { kind: 'patch', control } }), /300 x 300 exceeds limit 64 x 64/);
  assert.equal((await call(ws, 'design_new', job.steps[0][1])).next, 'frame_set');
});

test('revolve results count rafters and rings and every limit states a unit', async () => {
  const ws = workspace(), cone = jobsFile.jobs.find((j: any) => j.id === 'cone');
  await call(ws, 'design_new', cone.steps[0][1]);
  const frame = await call(ws, 'frame_set', cone.steps[1][1]);
  assert.ok(frame.ribs > 0 && frame.purlins > 0);
  assert.equal(frame.ribs, frame.roles.rafter);
  const limits = await call(ws, 'catalog_find', { kind: 'limits' });
  for (const row of limits.limits) assert.ok(row.unit && typeof row.value === 'number');
  assert.equal(limits.limits.find((r: any) => r.name === 'roll.min_radius_per_depth.SHS').unit, 'dimensionless');
});

test('latest keeps one hash and archives byte-identical files of all older formats without overwriting history', async () => {
  const { ws } = await jobRun();
  for (const format of ['schedule', 'dxf', 'svg']) await call(ws, 'design_export', { format });
  const dir = join(ws, 'designs', job.id, 'exports'), latest = join(dir, 'latest');
  const original = Object.fromEntries(readdirSync(latest).map(name => [name, readFileSync(join(latest, name))]));
  const before = await document(ws);
  await call(ws, 'panels_set', { ...job.steps[2][1], max_width_m: 0.6 });
  const after = await document(ws);
  assert.notEqual(after.spec_hash, before.spec_hash);
  assert.deepEqual(readdirSync(latest), ['design.json', 'preview.html']);
  const archived = join(dir, `stale-${before.spec_hash.slice(0, 8)}`);
  for (const [name, bytes] of Object.entries(original)) assert.deepEqual(readFileSync(join(archived, name)), bytes);
  await call(ws, 'design_export', { format: 'dxf' });
  assert.deepEqual(readdirSync(latest).sort(), ['blanks.dxf', 'design.json', 'patterns.dxf', 'preview.html']);
  const second = await call(ws, 'panels_set', job.steps[2][1]);
  assert.equal(second.hash, before.spec_hash);
  await call(ws, 'design_export', { format: 'json' });
  await call(ws, 'panels_set', { ...job.steps[2][1], max_width_m: 0.6 });
  await call(ws, 'design_export', { format: 'json' });
  assert.ok(readdirSync(dir).includes(`stale-${before.spec_hash.slice(0, 8)}-2`));
  for (const [name, bytes] of Object.entries(original)) assert.deepEqual(readFileSync(join(archived, name)), bytes);
});

test('an unrelated linked state does not block a selected design; its own refusal identifies the path', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { ...job.steps[0][1], name: 'safe' });
  await call(ws, 'design_new', { ...job.steps[0][1], name: 'linked' });
  // Preserve the state produced here, then substitute a link as the adversarial input.
  const { renameSync } = await import('node:fs');
  const state = join(ws, 'designs/linked/state.json');
  renameSync(state, state + '.original'); symlinkSync(state + '.original', state);
  assert.equal((await call(ws, 'design_describe', { design: 'safe' })).id, 'safe');
  await assert.rejects(call(ws, 'design_describe', { design: 'linked' }), /linked or special path refused: designs\/linked\/state.json/);
});

test('MCP type schedules split a reused type by radius and cone sector instead of showing a misleading first radius', async () => {
  const { ws } = await jobRun(), doc = await document(ws), p = doc.panels.items[0];
  doc.panels.items = [{ ...p, radius_m: 4 }, { ...p, id: 'second', radius_m: 6 }];
  const rows = typeRows(doc).filter(r => r.kind === 'panel');
  assert.deepEqual(rows.map(r => r.radius_m), [4, 6]); assert.deepEqual(rows.map(r => r.count), [1, 1]);
});

test('frame_set splits the report 60 m arch at profile stock length and reports unresolved splices', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'span60', surface: { kind: 'extrude', arch: { span_m: 60, rise_m: 3 }, length_m: 6 } });
  const result = await call(ws, 'frame_set', { rib_section: 'SHS50x50x3.0', purlin_section: 'SHS50x50x3.0',
    rib_spacing_m: 6, purlin_spacing_m: 6 });
  const doc = await document(ws);
  assert.ok(doc.frame.members.every((m: any) => m.length_m <= 12 + 1e-8));
  const ribs = doc.frame.members.filter((m: any) => m.role === 'rib');
  assert.equal(ribs.length, 12);
  assert.ok(doc.connections.some((c: any) => c.type === 'unresolved' && c.members.every((id: string) => id.startsWith('rib-'))));
  assert.equal(result.score.scope, scope); assert.match(result.notes.join(' '), /stock length 12 m; splices unresolved/);
});

test('type identity rounds raw millimetres before display decimals', async () => {
  const { ws } = await jobRun(), doc = await document(ws), p = doc.panels.items[0];
  doc.panels.items = [4.0004998, 4.0004999, 4.0005001].map((radius_m, i) => ({ ...p, id: `P${i}`, radius_m }));
  assert.deepEqual(typeRows(doc).filter(r => r.kind === 'panel').map(r => r.count), [2, 1]);
});
