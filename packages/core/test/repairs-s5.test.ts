import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { buildDoc, registry } from '../src/design.ts';
import type { Spec } from '../src/model.ts';
import { insetSector, sectorBox } from '../src/modules/panels/geometry.ts';
import { problemPanels } from '../src/modules/export/problems.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign } from '../../../judge/lib/score.mjs';
import { dxfOutlines, runPreview } from './preview-harness.ts';
const reg = await registry(), framing = reg.get('framing').api!, panels = reg.get('panels').api!, surface = reg.get('surface').api!;
const rules = { rib_section: 'SHS75x75x4.0', rib_spacing_m: 1.5, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 };
const sheet = 'AL5005-3.0-1500x3000', profile = reg.get('profiles').api!.get('conventional-2026');
const revolve = (start: number[], segments: object[]) => surface.normalise({ kind: 'revolve', profile: { start, segments } });

test('review spire, chimney, horn and descending pit refuse a misleading flat crown in both directions', () => {
  const cases = [revolve([1, 0], [{ to: [0, 6] }]), revolve([5, 0], [{ to: [0.5, 2] }, { to: [0.5, 12] }, { to: [0, 12.2] }]),
    revolve([5, 0], [{ to: [0, 5], radius_m: 5, bulge: 'left' }]), revolve([4, 0], [{ to: [0.6, 2] }, { to: [0, -1] }])];
  for (const s of cases) for (const reverse of [false, true]) {
    const input = structuredClone(s);
    if (reverse) {
      const points = [s.profile.start, ...s.profile.segments.map((g: any) => g.to)];
      input.profile = { start: points.at(-1), segments: s.profile.segments.map((g: any, i: number) => ({ ...g, to: points[i],
        ...(g.bulge ? { bulge: g.bulge === 'left' ? 'right' : 'left' } : {}) })).reverse() };
    }
    assert.throws(() => framing.frame(input, rules, { crown_radius_m: 0.7112 }), /crown skin departs.*asked .* m, built .* m, skin left out .* m2; (lower the crown|set arc \d radius_m [\d.]+.* to centre it, or lower the crown).*end the profile at the ring/);
  }
  assert.throws(() => framing.frame(cases[2], rules), /\(arc 1 centre 5000\.0 mm off the axis, over the 12\.5 mm limit; arc 1 concave\).*set arc 1 radius_m 5\.000 and the other bulge side to centre it/);
  // A needle inside the ring radius earlier on the profile is built skin, not omitted skin: the crown rule does not
  // measure it (fs-fix7), and the rafters that crowd its tip are refused by the crowding rule instead.
  const needle = revolve([3, 0], [{ to: [0.2, 8] }, { to: [2, 4] }, { to: [0, 4.001] }]);
  assert.doesNotThrow(() => framing.frame(needle, rules));
  assert.throws(() => framing.frame(needle, rules, { check_crowding: true }), /rafters leave .* mm between centres at the 0\.2000 m smallest ring/);
});

test('retained crown notes measure the built and requested heights and omitted skin', () => {
  const f = framing.frame(revolve([3, 0], [{ to: [0.8, 1] }, { to: [0, 1.001] }]), rules, { crown_radius_m: 0.7112 });
  assert.match(f.notes.join(' '), /Asked-for height 1.001000 m; built height 1.000111 m; highest point after crown cut 1.000111 m; skin left out [1-9]/);
});

test('review rib-spacing series fits the sheet and keeps both meridian edges carried', () => {
  // End at the ring to test sheet support independently of the newly refused dome cap.
  const r = 5, crown = 0.7112, z = Math.sqrt(r * r - crown * crown);
  const s = revolve([r, 0], [{ to: [crown, z], radius_m: r, bulge: 'right' }]);
  for (const rib_spacing_m of [1.5, 1.6, 1.8, 2, 2.4]) {
    const f = framing.frame(s, { ...rules, rib_spacing_m });
    const p = panels.panelise(s, { sheet }, { ...f.rules, ...f.layout }, profile);
    assert.ok(f.rules.rib_spacing_m <= 1.46);
    const bays = f.layout.v_bays;
    for (const item of p.items) for (const corner of item.corners) {
      let angle = Math.atan2(corner[1], corner[0]); if (angle < 0) angle += 2 * Math.PI;
      const bay = angle / (2 * Math.PI) * bays;
      assert.ok(Math.abs(bay - Math.round(bay)) < 1e-7, item.id + ' has a mid-bay seam');
    }
    assert.match(f.notes.join(' '), /rib_spacing_m.*usable sheet width/);
  }
});

test('developable cylindrical patch stays single curved and flat nonuniform patch repeats metre-sized panels', () => {
  const s = surface.normalise({ kind: 'patch', control: [[0, 0], [2, 4], [4, 4], [6, 0]].map(([x, z]) => [0, 2, 4, 6].map(y => [x, y, z])) });
  const p = panels.panelise(s, { sheet }, null, profile);
  assert.ok(p.items.length > 0 && p.items.every((p: any) => p.kind === 'cylinder'));
  for (const item of p.items) assert.ok(item.radius_m > 0 && item.uv);
  const transposed = { kind: 'patch', control: s.control[0].map((_: unknown, j: number) => s.control.map((row: any[]) => row[j])) };
  const rotated = panels.panelise(transposed, { sheet }, null, profile);
  assert.ok(rotated.items.every((p: any) => p.kind === 'cylinder' && p.developed.width_m <= 1.46 && p.developed.length_m <= 2.96));
  const doc = { surface: s, panels: p, frame: { members: [], rules: {}, supports: [] }, id: 'cylinder-preview', notice: '', units: {} };
  const html = reg.get('export').api!.preview(doc, { total: 0, problems: {} }).text;
  assert.ok(html.includes('"columns":2'));
  const plane = surface.normalise({ kind: 'patch', size_m: [6, 6], heights_m: Array.from({ length: 6 }, () => Array(6).fill(0)) });
  const f = framing.frame(plane, { ...rules, rib_spacing_m: 1.2, supports: 'perimeter' });
  const flat = panels.panelise(plane, { sheet }, { ...f.rules, ...f.layout }, profile);
  assert.ok(flat.items.every((p: any) => p.kind === 'flat'));
  assert.equal(new Set(flat.items.map((p: any) => p.type)).size, 1);
  for (const p of flat.items) assert.ok(Math.abs(p.developed.width_m - 1.19) < 0.00002);
});

test('P25 exact parallel cone inset measures 713.4 mm and DXF shares its cut extents', () => {
  const doc = JSON.parse(readFileSync(new URL('../../../judge/fixtures/design/base/review-cone-exact.json', import.meta.url), 'utf8'));
  const p = doc.panels.items.find((p: any) => p.id === 'P25');
  const box = sectorBox(insetSector(p.sector, doc.panels.joint_m));
  assert.ok(Math.abs(box.width_m * 1000 - 713.4) < 0.1);
  p.developed = box; doc.panels.items = [p];
  const out = reg.get('export').api!.formats.dxf(doc).find((f: any) => f.name === 'patterns.dxf');
  const points = [...dxfOutlines(out.text).values()][0]!;
  assert.ok(Math.abs(Math.max(...points.map(p => p[0]!)) - Math.min(...points.map(p => p[0]!)) - box.width_m * 1000) < 0.002);
});

test('millimetre-scaled patch refuses before stock-piece allocation in under one second', () => {
  const source = `import {registry} from ${JSON.stringify(new URL('../src/design.ts', import.meta.url).href)};
    const r=await registry(),s=r.get('surface').api.normalise({kind:'patch',size_m:[6000,6000],heights_m:[[0,1000,1000,0],[1000,3000,3000,1000],[1000,3000,3000,1000],[0,1000,1000,0]]});
    const t=performance.now();try{r.get('framing').api.frame(s,${JSON.stringify({ ...rules, rib_spacing_m: 1.2 })});process.exitCode=1}catch(e){console.log(JSON.stringify({ms:performance.now()-t,error:e.message}))}`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', source], { encoding: 'utf8', timeout: 2000, maxBuffer: 4096 });
  assert.equal(result.status, 0, String(result.error ?? result.stderr));
  const response = JSON.parse(result.stdout);
  assert.ok(response.ms < 1000, response.ms); assert.match(response.error, /member count.*exceeds limit 20000|work estimate.*exceeds budget/);
});

test('preview shows actual bar and decision, scoped problems, and unshifted equals zoom', async () => {
  const spec: Spec = { id: 'preview-repair', profile: 'conventional-2026', surface: { kind: 'extrude', length_m: 2, profile: { start: [0, 0], segments: [{ to: [2, 0] }] } },
    frame: rules, panels: { sheet, joint_m: 0.01 } };
  const doc = buildDoc(spec, reg), ctx = loadContext({ root: new URL('../../../', import.meta.url).pathname, profile: doc.profile });
  const card = await scoreDesign(doc, ctx), problems = await problemPanels(doc, ctx, card);
  const html = reg.get('export').api!.preview(doc, { total: card.total, problems }).text;
  assert.ok(html.includes(`Bar: ${card.bar.toFixed(4)} · ${card.accepted ? 'Accepted' : 'Below'}`));
  assert.ok(!html.includes('No listed problem'));
  const view = await runPreview(html), before = view.matrices.at(-1);
  view.fire('view', 'keydown', { key: '=' }); await view.flush();
  assert.notDeepEqual(view.matrices.at(-1), before);
  view.nodes.get('mode').value = 'problem'; view.fire('mode', 'change');
  assert.ok(view.nodes.get('legend').children.some((n: any) => n.textContent === 'Problems shown: support, size, deviation; other limits listed in the score'));
});
