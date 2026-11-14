import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call, document, jobsFile, root, workspace } from './helpers.ts';
import { definitions, instructions } from '../src/tools/index.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign } from '../../../judge/lib/score.mjs';

const surface = { kind: 'revolve', profile: { start: [5, 0], segments: [{ to: [0, 5], radius_m: 5, bulge: 'right' }] } };
const frame = { rib_section: 'SHS100x100x5.0', rib_spacing_m: 2, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.2 };
const sheet = 'AL5005-3.0-1500x3000';

function wording(value: any): void {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (key === 'accepted') assert.match(child as string, /^(yes|no)$/);
    wording(child);
  }
}

test('all seven tools avoid accepted:false; every incomplete read/edit/export has an explicit stage', async () => {
  const ws = workspace(), job = jobsFile.jobs[0];
  const created = await call(ws, 'design_new', job.steps[0][1]);
  assert.match(created.status, /surface only; not yet scored as a building: run frame_set, then panels_set/);
  assert.equal(created.score.stage_score, created.status);
  wording(created);
  for (const [tool, args] of [['design_score', {}], ['design_describe', {}], ['design_describe', { list: 'panels' }],
    ['design_export', { format: 'json' }]] as const) {
    const result = await call(ws, tool, args);
    assert.match(result.status, /surface only/); assert.equal(result.preliminary, true); wording(result);
  }
  const framed = await call(ws, 'frame_set', job.steps[1][1]);
  assert.match(framed.status, /frame only.*panels_set/); assert.equal(framed.score.stage_score, framed.status); wording(framed);
  const panelled = await call(ws, 'panels_set', job.steps[2][1]);
  assert.match(panelled.status, /frame and panels present/); wording(panelled);
  for (const kind of ['sections', 'sheets', 'limits', 'profiles']) wording(await call(ws, 'catalog_find', { kind }));
  const other = workspace();
  await call(other, 'design_new', job.steps[0][1]);
  const skin = await call(other, 'panels_set', job.steps[2][1]);
  assert.match(skin.status, /panels only.*frame_set/);
  assert.equal(skin.score.panel_support.without_two_carried_edges, skin.panels);
  assert.match(skin.score.panel_support.reason, /no frame/);
  const complete = await call(other, 'design_new', { name: 'complete', spec: (await document(ws)).spec });
  assert.match(complete.status, /frame and panels present/); assert.equal(complete.score.stage_score, undefined);
});

for (const profile of ['robotic-forming', 'conventional-2026']) test(`${profile}: validator dome has no slivers and reports every unsupported panel`, async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'dome', profile, surface });
  // CHS88.9's conventional minimum is 0.7112 m and fits the stock cap; SHS75's 0.75 m does not.
  await call(ws, 'frame_set', { ...frame, ...(profile === 'conventional-2026' ? { purlin_section: 'CHS88.9x4.0' } : {}) });
  const result = await call(ws, 'panels_set', { sheet }), doc = await document(ws);
  assert.equal(doc.panels.minimum_size.value, 0.1); assert.equal(doc.panels.minimum_size.verified, false);
  for (const panel of doc.panels.items) {
    assert.ok(panel.developed.width_m >= 0.1 && panel.developed.length_m >= 0.1, panel.id);
  }
  const card = await scoreDesign(doc, loadContext({ root, profile }));
  const unsupported = card.rows.find((r: any) => r.id === 'panel-support').evidence.unsupported;
  assert.equal(unsupported, profile === 'robotic-forming' ? 352 : 320);
  assert.equal(card.total, profile === 'robotic-forming' ? 0.5553 : 0.5826);
  assert.equal(card.rows.find((r: any) => r.id === 'panel-support').score, 0);
  // Both critical rows are zero on the robotic dome; the judge reports clearance first.
  const limiting = profile === 'robotic-forming' ? 'member-clearance' : 'panel-support';
  if (profile === 'robotic-forming') assert.equal(card.rows.find((r: any) => r.id === 'member-clearance').score, 0);
  assert.equal(card.limited_by, limiting);
  assert.equal(result.score.panel_support.without_two_carried_edges, unsupported);
  const reporting = (score: any) => {
    assert.equal(score.total, card.total); assert.equal(score.accepted, 'no');
    assert.equal(score.limited_by, limiting);
    assert.equal(score.panel_support.without_two_carried_edges, unsupported);
    assert.match(score.panel_support.reason, /seams between frame lines/);
    assert.match(score.panel_support.reason, /frame_set with closer rib_spacing_m or purlin_spacing_m/);
    assert.match(score.panel_support.reason, /panel edges land on members.*design_score/);
  };
  reporting(result.score);
  for (const [tool, args] of [['design_score', {}], ['design_describe', {}], ['design_export', { format: 'json' }]] as const) {
    const report = await call(ws, tool, args);
    reporting(report.score ?? report);
    if (tool === 'design_score') assert.deepEqual(report.checks.map(({ id, score, weight }: any) => ({ id, score, weight })),
      card.rows.filter((r: any) => r.status !== 'n/a').map(({ id, score, weight }: any) => ({ id, score, weight })));
    assert.equal(report.preliminary, true);
  }
  assert.equal(card.rows.find((r: any) => r.id === 'panel-min-size').score, 1);
  assert.equal(card.rows.find((r: any) => r.id === 'member-roll-radius').score, 1);
  assert.equal(card.accepted, false);
  assert.match(result.structure_note, /only preliminary span\/depth is checked/);
  // Measure the exported cut independently of the panelisation helper, in metres after mm conversion.
  const exported = await call(ws, 'design_export', { format: 'dxf' });
  const linesDxf = readFileSync(join(ws, exported.files[0].path), 'utf8').trim().split('\n');
  let layer = '', vertex = false, x = 0;
  const cuts = new Map<string, number[][]>();
  for (let i = 0; i < linesDxf.length; i += 2) {
    const code = Number(linesDxf[i]), value = linesDxf[i + 1]!;
    if (code === 0) vertex = value === 'VERTEX';
    if (code === 8) layer = value;
    if (vertex && code === 10) x = Number(value) / 1000;
    if (vertex && code === 20) { if (!cuts.has(layer)) cuts.set(layer, []); cuts.get(layer)!.push([x, Number(value) / 1000]); }
  }
  assert.equal(cuts.size, new Set(doc.panels.items.map((p: any) => p.type)).size);
  for (const [type, points] of cuts) {
    const panel = doc.panels.items.find((p: any) => p.type === type);
    const extent = (axis: number) => Math.max(...points.map(p => p[axis]!)) - Math.min(...points.map(p => p[axis]!));
    assert.ok(Math.abs(extent(0) - panel.developed.width_m) < 0.000002, type + ' width');
    assert.ok(Math.abs(extent(1) - panel.developed.length_m) < 0.000002, type + ' length');
  }
});

test('section-governed crown uses 0.75 m and refuses an undersized cap with a usable remedy', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { surface });
  const framed = await call(ws, 'frame_set', frame);
  assert.match(framed.notes.join(' '), /Crown radius 0.75 m: section rule governs/);
  const doc = await document(ws);
  assert.ok(doc.frame.members.some((m: any) => m.role === 'ring' && m.radius_m === 0.75));
  await assert.rejects(call(ws, 'panels_set', { sheet }), /crown cap.*purlin_section/);
  assert.equal((await document(ws)).spec_hash, doc.spec_hash, 'refused cap leaves stored design intact');
  await call(ws, 'frame_set', { ...frame, purlin_section: 'CHS88.9x4.0' });
  assert.ok((await call(ws, 'panels_set', { sheet })).panels > 0);
});

test('leaning patch deduplicates supports and its deflection fix names actual supports', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { profile: 'robotic-forming', surface: { kind: 'patch', size_m: [8, 5],
    heights_m: [[0, 0, 0, 0], [0.5, 1.5, 2.5, 3.5], [1, 2.5, 4, 5.5], [1.2, 3, 5, 7]] } });
  await call(ws, 'frame_set', { ...frame, rib_section: 'CHS88.9x4.0', purlin_section: 'CHS88.9x4.0', rib_spacing_m: 1.5 });
  await call(ws, 'panels_set', { sheet });
  const doc = await document(ws), scored = await call(ws, 'design_score');
  assert.equal(new Set(doc.frame.supports.map((s: any) => JSON.stringify(s.at))).size, doc.frame.supports.length);
  const deflection = scored.checks.find((c: any) => c.id === 'prelim-purlin-deflection');
  assert.ok(deflection.score < 1); assert.match(deflection.fix, /frame_set supports.*physically supported/);
});

test('surface scope is explicit in guide and tool contract within byte budgets', () => {
  const guide = readFileSync(join(root, 'docs/AGENT-GUIDE.md'), 'utf8');
  assert.match(guide, /one surface/); assert.match(guide, /Closed bodies and joined surfaces are not supported/);
  assert.match(guide, /Overhangs and re-entrant forms are allowed.*penalises self-crossings/);
  const description = definitions.find(d => d.name === 'design_new')!.description;
  assert.match(description, /one surface.*No closed bodies\/joins.*Overhangs\/re-entrant forms allowed.*self-crossings penalised/);
  assert.ok(Buffer.byteLength(JSON.stringify(definitions)) + Buffer.byteLength(instructions) <= 9000);
});
