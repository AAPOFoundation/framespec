import test from 'node:test';
import assert from 'node:assert/strict';
import { call, document, workspace } from './helpers.ts';
const frame = { rib_section: 'SHS75x75x4.0', rib_spacing_m: 1.2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 2.5 };
const cone = { kind: 'revolve', profile: { start: [3, 0], segments: [{ to: [1, 1.5] }] } };

test('design_new enforces span and rise for every surface kind before expensive work', async () => {
  const ws = workspace();
  const patch = (size: number, rise: number) => ({ kind: 'patch', size_m: [size, size], heights_m: [[0, 0, 0, 0], [0, rise, rise, 0], [0, rise, rise, 0], [0, 0, 0, 0]] });
  const form = { kind: 'formfind', plan: { size_m: [6000, 6000] }, grid: [8, 8], supports: { edges: ['u0', 'u1', 'v0', 'v1'], corners: [] }, q_ratio: [1, 1], rise_m: 1, load_kpa: 1 };
  for (const surface of [
    { kind: 'extrude', length_m: 2, profile: { start: [0, 0], segments: [{ to: [100, 1] }] } },
    { kind: 'extrude', length_m: 2, profile: { start: [0, 0], segments: [{ to: [2, 31] }] } },
    { kind: 'revolve', profile: { start: [5000, 0], segments: [{ to: [1, 5000] }] } },
    { kind: 'revolve', profile: { start: [3, 0], segments: [{ to: [1, 31] }] } },
    patch(6000, 3000), patch(6, 31), form, { ...form, plan: { size_m: [6, 6] }, rise_m: 31 },
  ]) {
    const start = performance.now();
    await assert.rejects(call(ws, 'design_new', { surface }), /dimension limits.*coordinates are metres/);
    assert.ok(performance.now() - start < 1000);
  }
  const flat = await call(ws, 'design_new', { surface: patch(6, 0) });
  assert.equal(flat.summary.rise_m, 0);
});

test('supports refuses on extrude and revolve in both frame_set and complete spec', async () => {
  for (const surface of [cone, { kind: 'extrude', arch: { span_m: 6, rise_m: 2 }, length_m: 3 }]) {
    const ws = workspace(); await call(ws, 'design_new', { name: 'roof', surface });
    for (const supports of ['low', 'perimeter']) {
      await assert.rejects(call(ws, 'frame_set', { ...frame, supports }), /supports.*only to patch or formfind/);
      await assert.rejects(call(ws, 'design_new', { name: 'complete', spec: { surface, frame: { ...frame, supports } } }), /only to patch or formfind/);
    }
  }
});

test('panels_set discloses rebuilt frame count and mass, and structural notes match executed score rows', async () => {
  const ws = workspace(); await call(ws, 'design_new', { surface: cone });
  const before = await call(ws, 'frame_set', frame);
  const after = await call(ws, 'panels_set', { sheet: 'AL5005-3.0-1500x3000' });
  const doc = await document(ws), card = await call(ws, 'design_score');
  assert.equal(after.frame_changed, true); assert.notEqual(before.members, after.members);
  assert.equal(after.members, doc.frame.members.length);
  assert.ok(Math.abs(after.mass_kg - doc.frame.members.reduce((n: number, m: any) => n + m.mass_kg, 0)) < 1e-6);
  const ran = card.checks.filter((r: any) => r.id.startsWith('prelim-')).map((r: any) => r.id);
  for (const id of ['prelim-span-depth', 'prelim-purlin-bending', 'prelim-purlin-deflection']) assert.equal(after.structure_note.includes(id), ran.includes(id));
  assert.equal((await call(ws, 'design_describe')).structure_note, after.structure_note);
  assert.equal((await call(ws, 'panels_set', { sheet: 'AL5005-3.0-1500x3000' })).frame_changed, false);
});

test('all revolve summaries expose asked/built height, omitted skin and arc side', async () => {
  const ws = workspace();
  const surface = { kind: 'revolve', profile: { start: [3, 0], segments: [{ to: [0.8, 1] }, { to: [0, 1.001] }] } };
  const fresh = await call(ws, 'design_new', { surface });
  assert.equal(fresh.crown_summary.asked_height_m, 1.001); assert.equal(fresh.crown_summary.built_height_m, null);
  const built = await call(ws, 'frame_set', frame), crown = built.crown_summary;
  assert.ok(crown.built_height_m < crown.asked_height_m && crown.omitted_area_m2 > 0);
  assert.ok(Math.abs(crown.highest_after_cut_point_m[0] - 0.7112) < 1e-9);
  assert.equal(crown.highest_after_cut_point_m[1], crown.highest_after_cut_m);
  for (const [tool, args] of [['panels_set', { sheet: 'AL5005-3.0-1500x3000' }], ['design_describe', {}], ['design_score', {}], ['design_export', { format: 'json' }]] as const) {
    assert.deepEqual((await call(ws, tool, args)).crown_summary, crown);
  }
  assert.deepEqual((await document(ws)).crown_summary, crown);
  const horn = await call(workspace(), 'design_new', { surface: { kind: 'revolve', profile: { start: [5, 0], segments: [{ to: [0, 5], radius_m: 5, bulge: 'left' }] } } });
  assert.equal(horn.summary.crown_summary.arcs[0].curvature, 'concave');
});

test('replace with surface drops old frame and panel rules', async () => {
  const ws = workspace(); await call(ws, 'design_new', { name: 'roof', spec: { surface: cone, frame, panels: { sheet: 'AL5005-3.0-1500x3000' } } });
  await call(ws, 'design_new', { name: 'roof', replace: true, surface: cone });
  const result = await call(ws, 'design_describe');
  assert.equal(result.frame, null); assert.equal(result.panels, null); assert.equal(result.members, 0);
});

test('panels without a frame cannot silently cap a spire', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { surface: { kind: 'revolve', profile: { start: [1, 0], segments: [{ to: [0, 6] }] } } });
  await assert.rejects(call(ws, 'panels_set', { sheet: 'AL5005-3.0-1500x3000' }), /crown skin departs.*end the profile at the ring/);
});
