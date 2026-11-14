import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call, workspace } from './helpers.ts';

const rules = { rib_section: 'CHS88.9x4.0', rib_spacing_m: 1.2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 };
const formfind = (supports: object, extra: object = {}) => ({ kind: 'formfind', plan: { size_m: [6, 6] }, grid: [8, 8], supports,
  q_ratio: [1, 1], edge_q_ratio: 1, rise_m: 1, load_kpa: 1, ...extra });
const refusal = async (promise: Promise<unknown>) => { try { await promise; } catch (error) { return (error as Error).message; } assert.fail('expected a refusal'); };

test('a form-found design with problem panels exports every format and the preview', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'corners', profile: 'robotic-forming',
    surface: formfind({ edges: [], corners: ['u0v0', 'u1v0', 'u0v1', 'u1v1'] }) });
  await call(ws, 'frame_set', rules);
  await call(ws, 'panels_set', { sheet: 'AL5005-3.0-1500x3000' });
  const score = await call(ws, 'design_score');
  assert.ok(score.checks.some((c: { id: string }) => ['panel-support', 'panel-min-size', 'panel-surface-deviation'].includes(c.id)), 'the design has a problem row');
  for (const format of ['json', 'schedule', 'dxf', 'svg']) {
    const exported = await call(ws, 'design_export', { format });
    assert.ok(exported.files.length >= 1 && exported.files.some((f: { path: string }) => f.path.endsWith('/preview.html')), format);
  }
  const preview = readFileSync(join(ws, 'designs/corners/exports/latest/preview.html'), 'utf8');
  const data = JSON.parse(/<script id="preview-data" type="application\/json">([\s\S]*?)<\/script>/.exec(preview)![1]!);
  assert.ok(data.panels.some((p: { problem: number }) => p.problem > 0), 'problem colours are exported');
});

test('collinear form-finding supports are refused by design_new with the valid choices', async () => {
  for (const supports of [{ edges: [], corners: ['u0v0', 'u1v1'] }, { edges: ['u0'], corners: [] }]) {
    const message = await refusal(call(workspace(), 'design_new', { surface: formfind(supports) }));
    assert.match(message, /^design_new\.surface\.supports: all \d+ supported nodes lie on one line in plan, so the net collapses onto it; support two opposite edges, an edge and a corner off that edge, or three or more corners$/);
    assert.ok(Buffer.byteLength(message) <= 300);
  }
});

test('crown refusals keep every number whole and name the slope rule and the remedies within 300 bytes', async () => {
  const frame = { rib_section: 'SHS75x75x4.0', rib_spacing_m: 1.2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 };
  const cases: [object, RegExp][] = [
    [{ start: [1.62, 0], segments: [{ to: [0, 0.54], radius_m: 2.7, bulge: 'right' }] },
      /crown skin departs 0\.095351 m; allowance 0\.005000 m \(ring slope 15\.3 deg exceeds the 15 deg sagitta limit\); asked 0\.540 m, built 0\.445 m, skin left out 1\.62 m2; lower the crown, use a smaller purlin_section \(smaller ring\) or end the profile at the ring$/],
    [{ start: [3, 0], segments: [{ to: [0.4, 5] }, { to: [0, 8] }] }, /crown skin departs 3\.598462 m; allowance 0\.005000 m \(crown not one arc centred on the axis: no sagitta\); asked 8\.000 m, built 4\.402 m, skin left out 6\.16 m2; lower the crown.*or end the profile at the ring$/],
  ];
  for (const [profile, pattern] of cases) {
    const ws = workspace();
    await call(ws, 'design_new', { surface: { kind: 'revolve', profile } });
    const message = await refusal(call(ws, 'frame_set', frame));
    assert.match(message, pattern);
    assert.ok(Buffer.byteLength(message) <= 300, `${Buffer.byteLength(message)} bytes`);
  }
});

test('a dome whose radius is rounded to 1 mm builds through the tools', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { surface: { kind: 'revolve', profile: { start: [5, 0], segments: [{ to: [0, 1.5], radius_m: 9.083, bulge: 'right' }] } } });
  const framed = await call(ws, 'frame_set', { rib_section: 'SHS75x75x4.0', rib_spacing_m: 1.2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 });
  assert.ok(framed.members > 0);
});

test('a refusal that must be shortened is cut at a word, never inside a number', async () => {
  const ws = workspace(), message = await refusal(call(ws, 'design_new', { surface: { kind: 'extrude', length_m: 5, arch: { span_m: 6, rise_m: 2.4 }, colour: 'red' } }));
  assert.ok(Buffer.byteLength(message) <= 300);
  const { refuse } = await import('../src/validate.ts');
  for (const fix of ['x'.repeat(40), 'use a value from 0.5 to 60 m, not millimetres; '.repeat(8)]) {
    try { refuse('frame_set', 'design', 'departs 0.123456 m and then 7.654321 m of skin ' + 'a '.repeat(150), fix); } catch (error) {
      const text = (error as Error).message;
      assert.ok(Buffer.byteLength(text) <= 300);
      assert.doesNotMatch(text, /\d\.\d{1,5}$/, 'a number is not cut');
    }
  }
});

test('rafters that would overlap at the crown ring are refused once the sheet fixes the ring, naming what to change', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'cap', surface: { kind: 'revolve', profile: { start: [12, 0], segments: [{ to: [0, 4], radius_m: 20, bulge: 'right' }] } } });
  // Before a sheet is chosen the ring is a provisional 0.3 m, so nothing is refused yet.
  await call(ws, 'frame_set', { rib_section: 'SHS100x100x5.0', rib_spacing_m: 1.43, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 });
  const message = await refusal(call(ws, 'panels_set', { sheet: 'AL5005-3.0-1500x3000' }));
  assert.match(message, /^panels_set\.design: 53 rafters leave 84\.3 mm between centres at the 0\.7112 m smallest ring, under the 100\.0 mm rib width; use a narrower rib_section or a larger purlin_section \(bigger ring\)$/);
  assert.ok(Buffer.byteLength(message) <= 300);
});

test('a refusal drops a middle clause before it would cut its remedy', async () => {
  const { refuse } = await import('../src/validate.ts');
  const remedy = 'lower the crown, use a smaller purlin_section (smaller ring) or end the profile at the ring';
  try { refuse('design_new', 'spec.frame', 'crown skin departs 12.345678 m', `allowance 0.005000 m (${'a long reason '.repeat(6)}); asked 10.000 m, built 6.200 m; ${remedy}`); assert.fail('refuse returns'); } catch (error) {
    const text = (error as Error).message;
    assert.ok(Buffer.byteLength(text) <= 300);
    assert.ok(text.endsWith(remedy), text);
    assert.match(text, /departs 12\.345678 m; allowance 0\.005000 m/);
  }
});

test('a form-found surface that no sheet can panel within the work budget is refused at frame_set before any scoring (call budget)', async () => {
  for (const extra of [{ rise_m: 30 }, { plan: { size_m: [60, 60] }, rise_m: 10 }]) {
    const ws = workspace();
    await call(ws, 'design_new', { name: 'huge', profile: 'robotic-forming', surface: formfind({ edges: ['u0', 'u1', 'v0', 'v1'], corners: [] }, { edge_q_ratio: 4, ...extra }) });
    const started = performance.now(), message = await refusal(call(ws, 'frame_set', rules));
    assert.ok(performance.now() - started < 10_000, 'refused in core time');
    assert.match(message, /^frame_set\.design: panelling this surface exceeds the call budget on every sheet \(5 s of core time, 20 s estimated call\); shrink the surface before framing \(form-found: smaller plan, lower rise_m or coarser grid\)/);
    assert.ok(Buffer.byteLength(message) <= 300);
  }
});
