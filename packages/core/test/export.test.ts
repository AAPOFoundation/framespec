import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import exporter from '../src/modules/export/module.ts';
import curve from '../src/modules/curve/module.ts';
import { fixed, parseCsv } from '../src/modules/export/format.ts';
import { gridRadius, memberPoints } from '../src/modules/export/geometry.ts';
import type { DesignDoc, Member, Panel, Point2, Point3 } from '../src/model.ts';
import { JOINT_STIFFNESS_REQUIREMENT } from '../src/model.ts';
import { DEFLECTION_MARGIN } from '../src/deflection-margin.ts';

const names = ['vault-good', 'cone-good', 'shell-free', 'vault-tight', 'vault-long-bay'];
const fixture = (name = 'vault-good'): DesignDoc => JSON.parse(readFileSync(
  new URL(`../../../judge/fixtures/design/base/${name}.json`, import.meta.url), 'utf8'));
const requested: string[] = [];
exporter.init(id => { requested.push(id); assert.equal(id, 'curve'); return curve; });
const { formats } = exporter.api;
const near = (a: number, b: number, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);
const sum = (rows: string[][], column: number) => rows.reduce((n, row) => n + Number(row[column]), 0);
const csvRows = (text: string) => parseCsv(text).slice(1);
const file = (files: { name: string; text: string }[], name: string) => files.find(f => f.name === name)!.text;

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze); }
  return value;
}
type Polyline = { layer: string; closed: boolean; points: Point2[] };
function polylines(text: string): Polyline[] {
  const lines = text.trimEnd().split('\n'), out: Polyline[] = [];
  let poly: Polyline | undefined, vertex: Point2 | undefined, entity = '';
  assert.equal(lines.length % 2, 0);
  for (let i = 0; i < lines.length; i += 2) {
    const code = Number(lines[i]), value = lines[i + 1]!;
    if (code === 0) {
      if (vertex) { poly!.points.push(vertex); vertex = undefined; }
      entity = value;
      if (value === 'POLYLINE') { poly = { layer: '', closed: false, points: [] }; out.push(poly); }
      if (value === 'VERTEX') vertex = [0, 0];
      if (value === 'SEQEND') poly = undefined;
    }
    if (entity === 'POLYLINE' && code === 8) poly!.layer = value;
    if (entity === 'POLYLINE' && code === 70) poly!.closed = (Number(value) & 1) !== 0;
    if (vertex && code === 10) vertex[0] = Number(value);
    if (vertex && code === 20) vertex[1] = Number(value);
  }
  return out;
}
function bbox(points: Point2[]) {
  return { x0: Math.min(...points.map(p => p[0])), x1: Math.max(...points.map(p => p[0])),
    y0: Math.min(...points.map(p => p[1])), y1: Math.max(...points.map(p => p[1])) };
}
function circle(a: Point2, b: Point2, c: Point2) {
  const q = (p: Point2) => p[0] * p[0] + p[1] * p[1];
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const x = (q(a) * (b[1] - c[1]) + q(b) * (c[1] - a[1]) + q(c) * (a[1] - b[1])) / d;
  const y = (q(a) * (c[0] - b[0]) + q(b) * (a[0] - c[0]) + q(c) * (b[0] - a[0])) / d;
  return { x, y, radius: Math.hypot(a[0] - x, a[1] - y) };
}
function xmlBalanced(text: string) {
  const stack: string[] = [];
  for (const match of text.matchAll(/<([^>]+)>/g)) {
    const tag = match[1]!;
    if (tag.startsWith('?') || tag.startsWith('!')) continue;
    if (tag.startsWith('/')) assert.equal(stack.pop(), tag.slice(1));
    else if (!tag.endsWith('/')) stack.push(tag.split(/\s/)[0]!);
  }
  assert.deepEqual(stack, []);
  assert.doesNotMatch(text, /&(?!amp;|lt;|gt;|quot;|apos;|#\d+;)/);
}

test('module exposes the exact export interface and resolves curve through init', () => {
  assert.equal(exporter.id, 'export'); assert.equal(exporter.kind, 'export');
  assert.deepEqual(exporter.requires, ['curve']); assert.deepEqual(requested, ['curve']);
  assert.deepEqual(Object.keys(formats), ['json', 'schedule', 'dxf', 'svg', 'isf', 'robot']);
});

for (const name of names) {
  test(`${name}: schedules preserve every stored value, count and total`, () => {
    const doc = fixture(name), files = formats.schedule(doc);
    assert.deepEqual(files.map(f => f.name), ['members.csv', 'panels.csv', 'types.csv', 'parts.json', 'bending.csv',
      ...csvRows(files[2]!.text).filter(row => row[0] === 'member' && !(name === 'vault-long-bay' && row[1] === 'M2')).map(row => `${row[1]}.nc1`)]);
    const members = csvRows(files[0]!.text), panels = csvRows(files[1]!.text), types = csvRows(files[2]!.text);
    assert.equal(members.length, doc.frame.members.length); assert.equal(panels.length, doc.panels.items.length);
    doc.frame.members.forEach((m, i) => assert.deepEqual(members[i]!.slice(0, -1),
      [m.id, m.role, m.section, m.shape, String(m.length_m), m.shape === 'arc' ? String(m.radius_m) : '', String(m.mass_kg)]));
    doc.panels.items.forEach((p, i) => assert.deepEqual(panels[i]!.slice(0, -1), [p.id, p.type, p.kind, String(p.developed.width_m),
      String(p.developed.length_m), p.kind === 'cylinder' ? String(p.radius_m) : '', String(p.area_m2)]));
    const mass_kg = doc.frame.members.reduce((n, m) => n + m.mass_kg, 0), area_m2 = doc.panels.items.reduce((n, p) => n + p.area_m2, 0);
    near(sum(members, 6), mass_kg, 0.01); near(sum(panels, 6), area_m2, 0.001);
    const memberTypes = types.filter(r => r[0] === 'member'), panelTypes = types.filter(r => r[0] === 'panel');
    assert.equal(sum(memberTypes, 2), members.length); assert.equal(sum(panelTypes, 2), panels.length);
    near(sum(memberTypes, 7), mass_kg, 0.01); near(sum(panelTypes, 8), area_m2, 0.001);
    assert.equal(types.slice(0, memberTypes.length).every(row => row[0] === 'member'), true);
    for (const f of files.filter(f => f.name.endsWith('.csv'))) {
      const records = parseCsv(f.text);
      assert.match(records[0]!.at(-1)!, /^notice: Preliminary/);
      assert.doesNotMatch(f.text, /^#/m, 'generic CSV readers must not import comment rows as parts');
      assert.ok(records.every(row => row.length === records[0]!.length), 'rectangular CSV including metadata');
    }
    const probe = exporter.probes['export.schedule_totals']({ doc });
    assert.deepEqual(probe, { members: members.length, panels: panels.length, mass_kg: sum(members, 6), area_m2: sum(panels, 6) });
  });
  test(`${name}: all formats are deterministic, leave the input unchanged and preserve the JSON document`, () => {
    const doc = freeze(fixture(name)), before = JSON.stringify(doc);
    for (const format of Object.values(formats)) assert.deepEqual(format(doc), format(doc));
    // R62 adds the export-only margin notice; geometry/verdict inventory is in .agent-work/MEASURE.md.
    const expected = { ...doc, joint_stiffness_requirement: JOINT_STIFFNESS_REQUIREMENT, interim_deflection_margin: DEFLECTION_MARGIN };
    assert.deepEqual(formats.json(doc), [{ name: 'design.json', text: JSON.stringify(expected) }]);
    assert.deepEqual(JSON.parse(formats.json(doc)[0]!.text), expected); assert.equal(JSON.stringify(doc), before);
  });
  test(`${name}: drawings are valid XML and all files carry only finite figures and the original notice`, () => {
    const doc = fixture(name);
    for (const output of formats.svg(doc)) {
      xmlBalanced(output.text); assert.ok(Buffer.byteLength(output.text) < 400_000);
      assert.ok(output.text.includes(doc.notice)); assert.match(output.text, /width="1000"/);
      assert.match(output.text, /data-scale-m="[\d.]+"/); assert.ok(output.text.includes(doc.id));
      assert.equal((output.text.match(/<polyline /g) ?? []).length, doc.frame.members.length);
      assert.equal((output.text.match(/<polygon /g) ?? []).length, doc.panels.items.length);
    }
    for (const format of Object.values(formats)) for (const output of format(doc)) {
      assert.doesNotMatch(output.text, /NaN|undefined|Infinity|\r/);
      const screening = 'Preliminary AS/NZS 1170.2 screening placeholder (Region A2 ref); not certified; licensed engineer must verify wind/uplift and anchors.';
      assert.doesNotMatch(output.text.replaceAll(doc.notice, '').replaceAll(screening, ''), /certified/i);
      if (output.name.endsWith('.csv')) assert.match(parseCsv(output.text)[0]!.at(-1)!, /^notice: Preliminary/);
    }
  });
}

test('CSV quotes commas, quotes, newlines and comment-like marks without changing them', () => {
  const doc = fixture(), marks = ['R,one', 'R"two', '#Rthree', 'R\nfour'];
  doc.frame.members.slice(0, marks.length).forEach((m, i) => { m.id = marks[i]!; m.approval = 'engineer'; });
  const text = formats.schedule(doc)[0]!.text;
  assert.ok(text.includes('"R,one",')); assert.ok(text.includes('"R""two",'));
  assert.deepEqual(csvRows(text).slice(0, 4).map(row => row[0]), marks);
  assert.equal(exporter.probes['export.schedule_totals']({ doc }).members, doc.frame.members.length);
});

test('engineer and out-of-catalogue marks appear unchanged in a closing approval block', () => {
  const doc = fixture();
  doc.frame.members[0]!.approval = 'engineer'; doc.frame.members[1]!.section = 'SHS25x25x2.0';
  const text = formats.schedule(doc)[0]!.text;
  assert.ok(parseCsv(text)[0]!.at(-1)!.includes('needs engineer approval: R1, R2'));
  assert.equal(csvRows(text)[1]![0], 'R2');
  assert.doesNotMatch(formats.schedule(fixture())[0]!.text, /needs engineer approval/);
});

test('member types distinguish shape, section and radius, grouping dimensions to the millimetre', () => {
  const doc = fixture(), original = doc.frame.members[0]!;
  assert.equal(original.shape, 'arc');
  doc.frame.members = [
    { ...original, id: 'a', length_m: 1.0001, mass_kg: 2 }, { ...original, id: 'b', length_m: 1.0004, mass_kg: 3 },
    { ...original, id: 'c', length_m: 1.0006 }, { ...original, id: 'd', section: 'custom' },
    { ...original, id: 'e', radius_m: 10 } as Member, { ...original, id: 'f', shape: 'straight' },
    { ...original, id: 'g', shape: 'spline', path: [original.start, original.end] },
  ];
  const rows = csvRows(file(formats.schedule(doc), 'types.csv')).filter(row => row[0] === 'member');
  assert.equal(rows.length, 6); assert.equal(rows[0]![2], '2');
  assert.equal(rows[0]![4], '1.0001'); assert.equal(rows[0]![7], '5.000000');
});

test('derived decimals never use exponent notation, and stored small numbers keep their precision', () => {
  assert.equal(fixed(1e22, 1), '10000000000000000000000.0'); assert.equal(fixed(-0.00001, 1), '0.0');
  const doc = fixture(); doc.frame.members[0]!.length_m = 1.23456789012345; doc.frame.members[0]!.mass_kg = 1e-8;
  const row = csvRows(formats.schedule(doc)[0]!.text)[0]!;
  assert.equal(row[4], '1.23456789012345'); assert.equal(row[6], '1e-8');
});

test('vault cutting pattern has one closed rectangle at the developed millimetre dimensions', () => {
  const doc = fixture(), text = file(formats.dxf(doc), 'patterns.dxf'), lines = polylines(text);
  assert.ok(text.startsWith('999\n' + doc.notice + '\n')); assert.match(text, /\$INSUNITS\n70\n4\n/);
  assert.equal(lines.length, 1); assert.equal(lines[0]!.closed, true); assert.equal(lines[0]!.layer, 'T1');
  const box = bbox(lines[0]!.points), panel = doc.panels.items[0]!;
  near(box.x1 - box.x0, panel.developed.width_m * 1000, 0.051);
  near(box.y1 - box.y0, panel.developed.length_m * 1000, 0.051);
  assert.equal(lines[0]!.points.length, 4);
});

test('flat and cylindrical types are laid out left to right with an exact 50 mm gap', () => {
  const doc = fixture(), p = doc.panels.items[0]!;
  doc.panels.items = [p, { ...p, id: 'P2', type: 'T2', kind: 'flat', corners: [[0, 0, 0], [1, 0, 0], [1, 2, 0], [0, 2, 0]],
    developed: { width_m: 1.123456, length_m: 2 } }];
  const lines = polylines(file(formats.dxf(doc), 'patterns.dxf'));
  assert.deepEqual(lines.map(p => p.layer), ['T1', 'T2']); assert.equal(bbox(lines[1]!.points).x0 - bbox(lines[0]!.points).x1, 50);
  near(bbox(lines[1]!.points).x1 - bbox(lines[1]!.points).x0, 1123.456, 0.051);
});

test('cone cutting pattern has 16 chords on each of two concentric arcs and the correct slant length', () => {
  const doc = fixture('cone-good'), p = doc.panels.items[0]!;
  assert.equal(p.kind, 'cone'); if (p.kind !== 'cone') return;
  const lines = polylines(file(formats.dxf(doc), 'patterns.dxf'));
  assert.equal(lines.length, 1); assert.equal(lines[0]!.closed, true);
  const vertices = lines[0]!.points; assert.equal(vertices.length, 34);
  const outer = circle(vertices[0]!, vertices[8]!, vertices[16]!);
  const radii = vertices.map(v => Math.hypot(v[0] - outer.x, v[1] - outer.y));
  near(outer.radius, (p.sector.outer_radius_m - doc.panels.joint_m / 2) * 1000, 2);
  near(radii[0]! - radii[33]!, (p.sector.outer_radius_m - p.sector.inner_radius_m - doc.panels.joint_m) * 1000, 0.1);
  for (const r of radii.slice(0, 17)) near(r, radii[0]!, 0.11);
  for (const r of radii.slice(17)) near(r, radii[33]!, 0.11);
  const a = vertices[0]!, b = vertices[16]!;
  const sweep_deg = Math.acos(((a[0] - outer.x) * (b[0] - outer.x) + (a[1] - outer.y) * (b[1] - outer.y)) /
    (radii[0]! * radii[16]!)) * 180 / Math.PI;
  near(sweep_deg, p.sector.angle_deg - 2 * Math.asin(doc.panels.joint_m / (2 * p.sector.outer_radius_m - doc.panels.joint_m)) * 180 / Math.PI, 0.02);
});

test('a cone reaching its apex uses a single origin vertex', () => {
  const doc = fixture('cone-good'), p = doc.panels.items[0]!;
  if (p.kind !== 'cone') throw new Error('fixture');
  p.sector.inner_radius_m = 0; doc.panels.joint_m = 0; doc.panels.items = [p];
  const points = polylines(file(formats.dxf(doc), 'patterns.dxf'))[0]!.points;
  assert.equal(points.length, 18);
  near(points[17]![1], 0);
});

test('double-curved types get forming figures and no cutting polyline', () => {
  const doc = fixture('shell-free'), files = formats.dxf(doc), text = file(files, 'patterns.dxf');
  assert.equal(polylines(text).length, 0); assert.match(text, /999\nno flat pattern: T1, T2/);
  const rows = csvRows(file(files, 'forming.csv'));
  assert.equal(rows.length, new Set(doc.panels.items.map(p => p.type)).size);
  assert.equal(sum(rows, 1), doc.panels.items.length);
  rows.forEach((row, i) => {
    const p = doc.panels.items[i]!; if (p.kind !== 'double') throw new Error('fixture');
    assert.deepEqual(row.slice(0, 4), [p.type, '1', String(p.grid.length), String(p.grid[0]!.length)]);
    assert.ok(Number(row[4]) > 0); assert.equal(row[5], String(p.developed.width_m)); assert.equal(row[6], String(p.developed.length_m));
  });
  assert.match(file(files, 'forming.csv'), /preliminary: true/);
});

test('mixed panel schedules omit only double-curved types and preserve their counts', () => {
  const doc = fixture(), double = fixture('shell-free').panels.items[0]!;
  doc.panels.items.push({ ...double, type: 'FORM1' }, { ...double, id: 'copy', type: 'FORM1' });
  const files = formats.dxf(doc);
  assert.deepEqual(polylines(file(files, 'patterns.dxf')).map(p => p.layer), ['T1']);
  assert.equal(csvRows(file(files, 'forming.csv'))[0]![1], '2');
});

test('forming radius estimates recover a known circular grid, leaving planar grids blank', () => {
  const panel = fixture('shell-free').panels.items[0]!; if (panel.kind !== 'double') throw new Error('fixture');
  panel.grid = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j): Point3 =>
    [2 * Math.cos(i / 10), j / 10, 2 * Math.sin(i / 10)]));
  near(gridRadius(panel)!, 2, 1e-10);
  panel.grid = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j): Point3 => [i, j, 0]));
  assert.equal(gridRadius(panel), null);
  const doc = fixture(); doc.panels.items = [panel];
  assert.equal(csvRows(file(formats.dxf(doc), 'forming.csv'))[0]![4], '');
});

test('SVG projection uses x-y for plan and x-z for elevation with an equal scale on both axes', () => {
  const doc = fixture(); doc.panels.items = [];
  doc.frame.members = [{ ...doc.frame.members[0]!, shape: 'straight', start: [0, 2, 3], end: [4, 6, 5] }];
  const files = formats.svg(doc);
  assert.match(file(files, 'plan.svg'), /points="40.0,980.0 960.0,60.0"/);
  assert.match(file(files, 'elevation.svg'), /points="40.0,520.0 960.0,60.0"/);
  // R62 adds another 16 px notice line; the pinned projection points and scale stay fixed.
  assert.match(file(files, 'plan.svg'), /height="1098.0"/);
  assert.match(file(files, 'elevation.svg'), /height="638.0"/);
});

test('arc sampling follows the actual circle in 3D and includes its midpoint', () => {
  for (const name of ['vault-good', 'cone-good', 'vault-tight']) {
    const m = fixture(name).frame.members.find(m => m.shape === 'arc')!;
    if (m.shape !== 'arc') throw new Error('fixture');
    const points = memberPoints(m, curve.api); assert.equal(points.length, 33);
    assert.deepEqual(points[0], m.start); assert.deepEqual(points[16], m.mid); assert.deepEqual(points[32], m.end);
    const plane = name === 'cone-good' ? [0, 1] : [0, 2];
    const project = (p: Point3): Point2 => [p[plane[0]!]!, p[plane[1]!]!];
    const centre = circle(project(m.start), project(m.mid), project(m.end));
    for (const p of points) { const v = project(p); near(Math.hypot(v[0] - centre.x, v[1] - centre.y), centre.radius, 1e-7); }
  }
});

test('SVG escapes XML markup in the design id and visible notice', () => {
  const doc = fixture(); doc.id = 'vault <A> & "B"'; doc.notice = 'Preliminary <draft> & engineer\'s "review".';
  for (const f of formats.svg(doc)) {
    xmlBalanced(f.text); assert.ok(f.text.includes('vault &lt;A&gt; &amp; &quot;B&quot;'));
    assert.ok(f.text.includes('Preliminary &lt;draft&gt; &amp; engineer&apos;s &quot;review&quot;.'));
  }
});

test('large repeated panel schedules thin SVG outlines to types and disclose the reduction', () => {
  const doc = fixture(), p = doc.panels.items[0]!;
  doc.panels.items = Array.from({ length: 8000 }, (_, i) => ({ ...p, id: `P${i}` }));
  for (const f of formats.svg(doc)) {
    assert.ok(Buffer.byteLength(f.text) < 400_000); assert.match(f.text, /<desc>.*Panel outlines thinned to one representative per type/);
    assert.equal((f.text.match(/<polygon /g) ?? []).length, 1);
    assert.equal((f.text.match(/<polyline /g) ?? []).length, doc.frame.members.length); xmlBalanced(f.text);
  }
});

test('empty documents still export headers, finite drawings, notices and zero totals', () => {
  const doc = fixture(); doc.frame.members = []; doc.panels.items = [];
  assert.deepEqual(exporter.probes['export.schedule_totals']({ doc }), { members: 0, panels: 0, mass_kg: 0, area_m2: 0 });
  for (const f of formats.schedule(doc).filter(f => f.name.endsWith('.csv'))) assert.equal(csvRows(f.text).length, 0);
  assert.equal(polylines(file(formats.dxf(doc), 'patterns.dxf')).length, 0);
  for (const f of formats.svg(doc)) { xmlBalanced(f.text); assert.doesNotMatch(f.text, /NaN|Infinity|undefined/); }
});

test('schedules split a reused cylinder label by millimetre radius and retain cone sector identity', () => {
  const doc = fixture(), p = doc.panels.items[0]!;
  assert.equal(p.kind, 'cylinder');
  doc.panels.items = [{ ...p, radius_m: 4 } as Panel, { ...p, id: 'P2', radius_m: 6 } as Panel];
  const rows = csvRows(file(formats.schedule(doc), 'types.csv')).filter(r => r[0] === 'panel');
  assert.equal(rows.length, 2); assert.deepEqual(rows.map(r => Number(r[6])), [4, 6]);
  assert.deepEqual(rows.map(r => Number(r[2])), [1, 1]);
  const cone = fixture('cone-good'), c = cone.panels.items[0]!;
  if (c.kind !== 'cone') return assert.fail('expected cone');
  cone.panels.items = [c, { ...c, id: 'another', sector: { ...c.sector, angle_deg: c.sector.angle_deg + 1 } }];
  assert.equal(csvRows(file(formats.schedule(cone), 'types.csv')).filter(r => r[0] === 'panel').length, 2);
});

test('drum DXF exports cylinders; cone cut extents equal scheduled boxes; every format carries identity', async () => {
  const { buildDoc, registry } = await import('../src/design.ts');
  const doc = buildDoc({ id: 'drum', profile: 'conventional-2026', surface: { kind: 'revolve', sweep_deg: 360,
    profile: { start: [2.5, 0], segments: [{ to: [2.5, 2.2] }, { to: [0.6, 3.2] }] } },
    frame: { rib_section: 'SHS75x75x4.0', purlin_section: 'CHS88.9x4.0', rib_spacing_m: 1.2, purlin_spacing_m: 1 },
    panels: { sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01 } }, await registry());
  assert.ok(doc.panels.items.some(p => p.kind === 'cylinder'));
  assert.ok(doc.panels.items.some(p => p.kind === 'cone'));
  const text = file(formats.dxf(doc), 'patterns.dxf'), outlines = polylines(text);
  assert.ok(text.includes('0\nTEXT\n8\nNOTICE\n'));
  assert.ok(text.includes('999\nspec_hash: ' + doc.spec_hash));
  for (const poly of outlines) {
    const p = doc.panels.items.find(p => p.type === poly.layer)!;
    const box = bbox(poly.points);
    near((box.x1 - box.x0) / 1000, p.developed.width_m, 2e-6);
    near((box.y1 - box.y0) / 1000, p.developed.length_m, 2e-6);
    if (p.kind === 'cone') {
      const expectedInner = p.sector.inner_radius_m + doc.panels.joint_m / 2;
      const expectedOuter = p.sector.outer_radius_m - doc.panels.joint_m / 2;
      const half = p.sector.angle_deg * Math.PI / 360;
      const outerAngle = half - Math.asin(doc.panels.joint_m / (2 * expectedOuter));
      const innerAngle = half - Math.asin(doc.panels.joint_m / (2 * expectedInner));
      near(p.developed.width_m, 2 * expectedOuter * Math.sin(outerAngle));
      near(p.developed.length_m, expectedOuter - expectedInner * Math.cos(innerAngle));
    }
  }
  for (const kind of ['schedule', 'svg', 'dxf'] as const) for (const f of formats[kind](doc)) {
    assert.ok(f.text.includes(doc.id)); assert.ok(f.text.includes(doc.spec_hash!)); assert.ok(f.text.includes(doc.notice));
  }
  assert.match(formats.schedule(doc)[0]!.text, /centreline lengths; connections unresolved/);
});

test('legacy cone without a sector still exports a rectangular pattern', () => {
  const doc = fixture('cone-good'), p = doc.panels.items[0]!;
  doc.panels.items = [{ ...p, sector: undefined } as unknown as Panel];
  const outlines = polylines(file(formats.dxf(doc), 'patterns.dxf'));
  assert.equal(outlines.length, 1); assert.equal(outlines[0]!.points.length, 4);
  const box = bbox(outlines[0]!.points);
  near((box.x1 - box.x0) / 1000, p.developed.width_m, 1e-6);
  near((box.y1 - box.y0) / 1000, p.developed.length_m, 1e-6);
});

test('a grid shell (patch or form-found, ribs and purlins) states in the schedule notes that its crossings must be moment-rigid; an extrusion does not (review s20 finding 4)', () => {
  const note = /grid shell: the ribs and purlins carry the load through their crossings, which must be moment-rigid/;
  const shell = fixture('free-purlins');
  assert.equal(shell.surface.kind, 'patch'); assert.ok(shell.frame.members.some(m => m.role === 'rib') && shell.frame.members.some(m => m.role === 'purlin'));
  assert.match(formats.schedule(shell)[0]!.text, note);
  const found = fixture('formfind-four-edges'); assert.equal(found.surface.kind, 'formfind');
  assert.match(formats.schedule(found)[0]!.text, note);
  assert.doesNotMatch(formats.schedule(fixture('vault-good'))[0]!.text, note);
  const ribsOnly = fixture('shell-free'); assert.equal(ribsOnly.surface.kind, 'patch'); assert.doesNotMatch(formats.schedule(ribsOnly)[0]!.text, note);
});
