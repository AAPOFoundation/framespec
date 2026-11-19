import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDoc, registry } from '../src/design.ts';
import { NOTICE } from '../src/model.ts';
import type { Member, Point3, Spec } from '../src/model.ts';
import exporter from '../src/modules/export/module.ts';
import { parseCsv } from '../src/modules/export/format.ts';
import { bendNc1 } from '../src/modules/export/bend-nc1.ts';

const reg = await registry();
const recipes = [
  { id: 'box', profile: 'robotic-forming', surface: { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1], remove: ['bottom-*'] },
    frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 3, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.5 } },
  { id: 'vault', profile: 'conventional-2026', surface: { kind: 'extrude', arch: { span_m: 6, rise_m: 2.4 }, length_m: 9 },
    frame: { rib_section: 'SHS100x100x5.0', rib_spacing_m: 3, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.2 } },
  { id: 'free', profile: 'robotic-forming', surface: { kind: 'patch', size_m: [6, 6],
    heights_m: [[0, 1, 1, 0], [1, 3, 3, 1], [1, 3, 3, 1], [0, 1, 1, 0]] },
    frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 1.2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2, supports: 'perimeter' } },
].map(s => ({ ...s, panels: { sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01 } }) as unknown as Spec);
type Part = {
  id: string; kind: string; type_mark: string; type_quantity: number;
  material: { section: string; grade?: string };
  geometry: { centreline_mm: Point3[]; section: { family: string; d_mm?: number; b_mm?: number; od_mm?: number; t_mm?: number } };
  placement: { origin_m: Point3; x_axis: Point3; y_axis: Point3; z_axis: Point3 };
  operations: { operation: string; length_mm: number; end_angles_deg: number[]; plane?: { normal: Point3 } }[];
};
const sub = (a: Point3, b: Point3): Point3 => a.map((v, i) => v - b[i]!) as Point3;
const dot = (a: Point3, b: Point3) => a.reduce((sum, v, i) => sum + v * b[i]!, 0);
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Point3): Point3 => v.map(x => x / Math.hypot(...v)) as Point3;
const distance = (a: Point3, b: Point3) => Math.hypot(...sub(a, b));
const near = (a: number, b: number, tolerance = 0.001) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);
function world(part: Part, local: Point3): Point3 {
  const f = part.placement;
  return f.origin_m.map((v, k) => v + (f.x_axis[k]! * local[0] + f.y_axis[k]! * local[1] + f.z_axis[k]! * local[2]) / 1000) as Point3;
}
function sourceDistance(point: Point3, member: Member): number {
  if (member.shape === 'arc') {
    // Independent 3D circle from the document's three points (no exporter geometry helpers).
    const u = unit(sub(member.end, member.start)), normal = unit(cross(sub(member.mid, member.start), u)), v = cross(normal, u);
    const b = sub(member.mid, member.start), x = dot(b, u), y = dot(b, v), cx = distance(member.start, member.end) / 2;
    const cy = (dot(b, b) - 2 * x * cx) / (2 * y);
    const local = sub(point, member.start);
    const turn = (angle: number) => (angle + 2 * Math.PI) % (2 * Math.PI);
    const startAngle = Math.atan2(-cy, -cx), sweep = turn(Math.atan2(-cy, cx) - startAngle);
    const at = turn(Math.atan2(dot(local, v) - cy, dot(local, u) - cx) - startAngle);
    if (at > sweep) return Math.min(distance(point, member.start), distance(point, member.end));
    return Math.hypot(dot(local, normal), Math.hypot(dot(local, u) - cx, dot(local, v) - cy) - Math.hypot(cx, cy));
  }
  const path = member.shape === 'spline' ? member.path : [member.start, member.end];
  return Math.min(...path.slice(1).map((b, i) => {
    const a = path[i]!, ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(point, a), ab) / dot(ab, ab)));
    return distance(point, a.map((v, k) => v + t * ab[k]!) as Point3);
  }));
}

// Positional ST reader: preserve the empty phase, ignore only DSTV ** comments,
// and reject any machining block between the full 20-field header and EN.
function readNc1(text: string) {
  const lines = text.trimEnd().split('\n').filter(line => !line.startsWith('**')).map(line => line.trim());
  assert.equal(lines[0], 'ST'); assert.equal(lines.at(-1), 'EN'); assert.equal(lines.length, 22);
  const numeric = lines.slice(9, 21).map(Number);
  assert.ok(numeric.every(Number.isFinite));
  return { order: lines[1], drawing: lines[2], phase: lines[3], mark: lines[4], grade: lines[5], quantity: Number(lines[6]),
    profile: lines[7], code: lines[8], length_mm: numeric[0], dimensions_mm: numeric.slice(1, 6), saw_deg: numeric.slice(8) };
}
function omissions(text: string): { mark: string; section: string; reason: string }[] {
  return JSON.parse(parseCsv(text)[0]!.at(-1)!.match(/nc1_omitted: (\[.*?\]);/)![1]!);
}

for (const spec of recipes) {
  const doc = buildDoc(spec, reg), files = exporter.api.formats.schedule(doc);
  const manifest = JSON.parse(files.find(f => f.name === 'parts.json')!.text) as { parts: Part[] };
  const members = manifest.parts.filter(p => p.kind === 'member'), bending = files.find(f => f.name === 'bending.csv')!;

  test(`${spec.id}: every curved piece rebuilds from chord stations and manifest planes within 1 mm`, () => {
    const records = parseCsv(bending.text), rows = records.slice(1), covered = new Set<string>();
    assert.deepEqual(records[0]!.slice(0, -1), ['mark', 'section', 'developed_length_mm', 'part_ids', 'plane_operation', 'station_mm', 'offset_mm', 'out_of_plane_mm']);
    assert.ok(records[0]!.at(-1)!.includes(NOTICE)); assert.deepEqual(omissions(bending.text), []);
    for (const row of rows) { assert.equal(row.length, records[0]!.length); assert.equal(row.at(-1), NOTICE); }
    for (const part of members) {
      const selected = rows.filter(row => (JSON.parse(row[3]!) as string[]).includes(part.id));
      const m = doc.frame.members.find(m => m.id === part.id)!;
      if (m.shape === 'straight' || !part.operations.some(op => op.plane)) { assert.equal(selected.length, 0); continue; }
      covered.add(part.type_mark); assert.ok(selected.length >= 2, part.id);
      const start = part.geometry.centreline_mm[0]!, end = part.geometry.centreline_mm.at(-1)!, chord = unit(sub(end, start));
      near(Number(selected[0]![5]), 0); near(Number(selected.at(-1)![5]), distance(start, end));
      selected.forEach((row, i) => {
        assert.equal(row[0], part.type_mark); assert.equal(row[1], part.material.section);
        assert.equal(Number(row[2]), part.operations[0]!.length_mm);
        if (i < selected.length - 1) assert.equal(Number(row[5]), i * 250);
        const op = part.operations[Number(row[4])]!; assert.ok(op.plane);
        const s = unit(cross(op.plane.normal, chord)), t = cross(chord, s);
        const point = start.map((v, k) => v + Number(row[5]) * chord[k]! + Number(row[6]) * s[k]! + Number(row[7]) * t[k]!) as Point3;
        const p = world(part, point);
        assert.ok(sourceDistance(p, m) <= 0.001, `${part.id} station ${row[5]} off document centreline`);
        // Check location as well as proximity: every row is on the requested chord station.
        near(dot(sub(point, start), chord), Number(row[5]));
        if (i === 0) assert.ok(distance(p, m.start) < 0.001);
        if (i === selected.length - 1) assert.ok(distance(p, m.end) < 0.001);
      });
    }
    assert.deepEqual([...new Set(rows.map(row => row[0]))].sort(), [...covered].sort());
    if (spec.id === 'box') assert.ok(rows.some(row => Math.abs(Number(row[7])) > 1), 'spatial cage bends retain their second offset');
    if (spec.id === 'vault' || spec.id === 'free') {
      assert.ok(rows.every(row => Math.abs(Number(row[7])) <= 0.001));
      for (const mark of covered) assert.equal(new Set(rows.filter(row => row[0] === mark).map(row => row[3])).size, 1, 'one table per congruent type');
    }
  });

  test(`${spec.id}: NC1 parses to manifest profiles, grades, quantities, lengths and end cuts, exactly once per type`, () => {
    const types = new Map<string, Part>();
    for (const p of members) if (!types.has(p.type_mark)) types.set(p.type_mark, p);
    const nc1 = files.filter(f => f.name.endsWith('.nc1'));
    assert.deepEqual(nc1.map(f => f.name).sort(), [...types.keys()].map(mark => `${mark}.nc1`).sort());
    assert.ok(nc1.every(f => /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(f.name)));
    for (const file of nc1) {
      const nc = readNc1(file.text), p = types.get(nc.mark!)!, cut = p.operations[0]!;
      assert.equal(nc.order, doc.id); assert.equal(nc.drawing, doc.id); assert.equal(nc.phase, '');
      assert.equal(nc.profile, p.material.section); assert.equal(nc.grade, p.material.grade);
      assert.equal(nc.quantity, p.type_quantity); assert.equal(nc.length_mm, cut.length_mm);
      assert.equal(nc.code, p.geometry.section.family === 'CHS' ? 'RO' : 'M');
      assert.deepEqual(nc.saw_deg, [...cut.end_angles_deg.map(a => 90 - a), 0, 0]);
      assert.ok(file.text.includes('** ' + NOTICE)); assert.ok(file.text.includes(doc.spec_hash!));
    }
    assert.deepEqual(exporter.api.formats.schedule(doc), files, 'repeat output is deterministic');
  });
}

test('RHS maps to M; unmapped sections are listed and excluded without losing their bending table', () => {
  const spec = structuredClone(recipes[1]!); spec.frame!.purlin_section = 'RHS100x50x4.0';
  const doc = structuredClone(buildDoc(spec, reg));
  const original = doc.frame.members[0]!;
  doc.frame.members[0] = { ...original, section: 'unmapped-section' };
  const files = exporter.api.formats.schedule(doc), manifest = JSON.parse(files.find(f => f.name === 'parts.json')!.text);
  const members = manifest.parts.filter((p: Part) => p.kind === 'member') as Part[];
  const text = files.find(f => f.name === 'bending.csv')!.text, omitted = omissions(text);
  assert.deepEqual(omitted, [{ mark: 'M1', section: 'unmapped-section', reason: 'no DSTV section mapping' }]);
  assert.ok(parseCsv(text).slice(1).some(row => row[0] === 'M1'));
  const nc1 = files.filter(f => f.name.endsWith('.nc1'));
  assert.deepEqual(nc1.map(f => readNc1(f.text).mark).sort(), [...new Set(members.map(p => p.type_mark))].filter(mark => mark !== 'M1').sort());
  const rhs = readNc1(nc1.find(f => f.text.includes('RHS100x50x4.0'))!.text);
  assert.equal(rhs.code, 'M'); assert.deepEqual(rhs.dimensions_mm.slice(0, 4), [100, 50, 4, 4]);
});

test('NC1 converts manifest saw angles and omits an unspecified steel grade', () => {
  const doc = buildDoc(recipes[1]!, reg), source = exporter.api.formats.schedule(doc).find(f => f.name === 'parts.json')!;
  const manifest = JSON.parse(source.text), member = manifest.parts.find((p: Part) => p.kind === 'member');
  member.operations[0].end_angles_deg = [60, 75];
  const files = bendNc1({ ...source, text: JSON.stringify(manifest) });
  assert.deepEqual(readNc1(files.find(f => f.name === `${member.type_mark}.nc1`)!.text).saw_deg, [30, 15, 0, 0]);
  for (const part of manifest.parts.filter((p: Part) => p.type_mark === member.type_mark && p.kind === 'member')) delete part.material.grade;
  const missing = bendNc1({ ...source, text: JSON.stringify(manifest) });
  assert.ok(!missing.some(f => f.name === `${member.type_mark}.nc1`));
  assert.deepEqual(omissions(missing[0]!.text), [{ mark: member.type_mark, section: member.material.section, reason: 'steel grade unspecified in parts.json' }]);
});
