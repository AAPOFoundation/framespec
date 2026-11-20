import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dxfOutlines, previewData, runPreview } from '../../core/test/preview-harness.ts';
import { call, document, jobsFile, root, workspace, jobRun } from './helpers.ts';
import { parseCsv } from '../../core/src/modules/export/format.ts';
import { memberPoints } from '../../core/src/modules/export/geometry.ts';
import { registry } from '../../core/src/design.ts';
import { problemPanels } from '../../core/src/modules/export/problems.ts';
import { context, scored } from '../src/common.ts';
import { designChecks } from '../../../judge/lib/score.mjs';
import { runCheck } from '../../../judge/lib/api.mjs';
import { definitions, instructions } from '../src/tools/index.ts';

const previews = join(root, '.agent-work/fs-view/previews');
mkdirSync(previews, { recursive: true });
const near = (a: number, b: number, tolerance = 1e-8) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);
async function exported(ws: string, name: string, format = 'schedule') {
  const result = await call(ws, 'design_export', { format });
  const path = result.files.find((f: any) => f.path.endsWith('/preview.html')).path;
  const html = readFileSync(join(ws, path), 'utf8');
  assert.match(result.preview, /Open .*preview.html for the user/);
  writeFileSync(join(previews, name + '.html'), html);
  return { html, data: previewData(html), result };
}

for (const job of jobsFile.jobs) test(`${job.id}: preview matches schedules, true paths, forming grids and DXF types`, async () => {
  const { ws } = await jobRun(job), doc = await document(ws), { html, data, result } = await exported(ws, job.id);
  const reg = await registry(), curve = reg.get('curve').api!;
  const rows = (name: string) => parseCsv(readFileSync(join(ws, result.files.find((f: any) => f.path.endsWith(name)).path), 'utf8')).slice(1);
  assert.deepEqual(data.members.map((m: any) => m.id), rows('members.csv').map(r => r[0]));
  assert.deepEqual(data.panels.map((p: any) => p.id), rows('panels.csv').map(r => r[0]));
  doc.frame.members.forEach((m: any, i: number) => {
    const points = data.members[i].points;
    assert.deepEqual(points, memberPoints(m, curve as any));
    const length = points.slice(1).reduce((sum: number, p: number[], j: number) =>
      sum + Math.hypot(...p.map((v, k) => v - points[j][k])), 0);
    near(length, Number(rows('members.csv')[i]![4]), Math.max(0.00001, m.length_m * 0.002));
  });
  doc.panels.items.forEach((p: any, i: number) => {
    const mesh = data.panels[i]; assert.equal(data.types[mesh.type], rows('panels.csv')[i]![1]);
    if (p.kind === 'double') assert.deepEqual(mesh.points, p.grid.flat());
    else for (const corner of p.corners) assert.ok(mesh.points.some((point: number[]) => point.every((v, k) => Math.abs(v - corner[k]) < 1e-8)));
    if (p.kind === 'cylinder' && doc.surface.kind === 'extrude') {
      const arc = curve.segmentsOf(doc.surface.profile).find((s: any) => s.type === 'arc' &&
        Math.abs(s.radius_m - p.radius_m) < 1e-8 &&
        Math.abs(Math.hypot(p.corners[0][0] - s.centre[0], p.corners[0][2] - s.centre[1]) - s.radius_m) < 1e-8);
      for (const point of mesh.points) near(Math.hypot(point[0] - arc.centre[0], point[2] - arc.centre[1]), p.radius_m);
    }
    if (p.kind === 'cone') for (const point of mesh.points) {
      // The cone reference is r = 3 - 4z/3, independently of the export tessellator.
      near(Math.hypot(point[0], point[1]), 3 - point[2] * 4 / 3);
    }
  });
  const dxf = await call(ws, 'design_export', { format: 'dxf' });
  const patterns = readFileSync(join(ws, dxf.files.find((f: any) => f.path.endsWith('.dxf')).path), 'utf8');
  const outlines = dxfOutlines(patterns);
  for (const type of data.types) {
    if (doc.panels.items[0].kind !== 'double') {
      const points = outlines.get(type)!; assert.ok(points);
      const row = rows('panels.csv').find(r => r[1] === type)!;
      const dimensions = [0, 1].map(k => (Math.max(...points.map(p => p[k]!)) - Math.min(...points.map(p => p[k]!))) / 1000).sort((a, b) => a - b);
      const scheduled = [Number(row[3]), Number(row[4])].sort((a, b) => a - b);
      dimensions.forEach((v, i) => near(v, scheduled[i]!, 0.000002));
    }
    else {
      const forming = readFileSync(join(ws, dxf.files.find((f: any) => f.path.endsWith('forming.csv')).path), 'utf8');
      assert.ok(parseCsv(forming).some(r => r[0] === type));
    }
  }
  assert.equal((await exported(ws, job.id)).html, html);
  for (const format of ['json', 'dxf', 'svg']) assert.equal((await exported(ws, job.id, format)).html, html);
  assert.doesNotMatch(html, /https?:|src\s*=|@import|fetch\s*\(/i);
  assert.equal(data.total, result.total); assert.equal(data.profile, doc.profile);
  assert.match(html, /Preliminary; not a strength check/);
  const run = await runPreview(html), before = run.matrices.at(-1);
  assert.ok(before![10]! < 0, 'initial camera looks down at the roof; higher z is nearer');
  run.fire('view', 'pointerdown'); run.fire('view', 'pointermove', { clientX: 30, clientY: 10 });
  run.fire('view', 'pointerup'); await run.flush(); assert.notDeepEqual(run.matrices.at(-1), before);
  run.fire('view', 'wheel', { deltaY: 120 }); await run.flush();
  run.fire('view', 'pointerdown', { pointerType: 'touch' });
  run.fire('view', 'pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 50 });
  const beforePinch = run.matrices.at(-1);
  run.fire('view', 'pointermove', { pointerId: 2, clientX: 90 }); await run.flush();
  assert.notDeepEqual(run.matrices.at(-1), beforePinch);
  run.fire('view', 'pointercancel'); run.fire('view', 'lostpointercapture', { pointerId: 2 });
  run.nodes.get('mode').value = 'problem'; run.fire('mode', 'change'); await run.flush();
  run.nodes.get('frame').checked = false; run.fire('frame', 'change');
  run.nodes.get('panels').checked = false; run.fire('panels', 'change'); await run.flush();
  run.fire('view', 'keydown', { key: 'ArrowUp' }); await run.flush();
  run.fire('reset', 'click'); await run.flush(); assert.deepEqual(run.matrices.at(-1), before);
});

test('open-crown dome preview agrees with the repaired seam support census', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'dome', profile: 'robotic-forming', surface: { kind: 'revolve',
    profile: { start: [5, 0], segments: [{ to: [0.7112, Math.sqrt(25 - 0.7112 ** 2)], radius_m: 5, bulge: 'right' }] } } });
  await call(ws, 'frame_set', { rib_section: 'SHS100x100x5.0', rib_spacing_m: 2, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.2 });
  await call(ws, 'panels_set', { sheet: 'AL5005-3.0-1500x3000' });
  const doc = await document(ws), { data } = await exported(ws, 'validator-dome');
  const check = (await designChecks()).find((r: any) => r.id === 'panel-support'), ctx = context(doc.profile);
  const expected: string[] = [];
  for (const panel of doc.panels.items) {
    const row = await runCheck(check, { ...doc, panels: { ...doc.panels, items: [panel] } }, ctx);
    if (row.evidence?.unsupported) expected.push(panel.id);
  }
  assert.equal(expected.length, 0);
  assert.deepEqual(data.panels.filter((p: any) => p.problem & 1).map((p: any) => p.id), expected);
  assert.equal(data.panels.filter((p: any) => p.problem & 2).length, 0);
  assert.equal(data.panels.filter((p: any) => p.problem & 4).length, 0);
});

test('minimum size and deviation colours use the existing checks, including overlapping problems', async () => {
  const { ws } = await jobRun(), doc = await document(ws);
  doc.spec_hash = 'preview-mutated';
  const panel = doc.panels.items[0];
  panel.kind = 'flat'; panel.corners = [[0, 0, 20], [0.02, 0, 20], [0.02, 1, 20], [0, 1, 20]];
  const card = await scored(doc), problems = await problemPanels(doc, context(doc.profile), card);
  assert.equal(problems[panel.id], 7);
  for (const [id, field, bit] of [['panel-support', 'unsupported', 1], ['panel-min-size', 'slivers', 2], ['panel-surface-deviation', 'over', 4]] as const) {
    assert.equal(Object.values(problems).filter(p => p & bit).length, card.rows.find((r: any) => r.id === id).evidence[field]);
  }
});

test('preview is discoverable alongside brief_set inside the eight-tool contract budget', () => {
  assert.equal(definitions.length, 8);
  assert.ok(definitions.some(d => d.name === 'brief_set'));
  assert.ok(Buffer.byteLength(JSON.stringify(definitions)) + Buffer.byteLength(instructions) <= 9000);
  assert.match(definitions.find(d => d.name === 'design_export')!.description, /preview.html/);
});
