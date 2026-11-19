// Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDoc, registry } from '../src/design.ts';
import { NOTICE } from '../src/model.ts';
import type { DesignDoc, Point2, Spec } from '../src/model.ts';
import exporter from '../src/modules/export/module.ts';
import { parseCsv } from '../src/modules/export/format.ts';

type Pair = [number, string];
type Entity = { kind: string; fields: Pair[] };
type Block = { name: string; base: Point2; entities: Entity[] };
type Insert = { block: string; at: Point2; mark: string };
const value = (entity: Entity, code: number) => entity.fields.find(p => p[0] === code)?.[1];
const position = (entity: Entity): Point2 => [Number(value(entity, 10)), Number(value(entity, 20))];

/** A standalone group-code reader: no calls to the writer's geometry or grouping helpers. */
function readDxf(text: string) {
  const lines = text.trimEnd().split('\n'), pairs: Pair[] = [], records: Entity[] = [];
  assert.equal(lines.length % 2, 0);
  for (let i = 0; i < lines.length; i += 2) {
    const code = Number(lines[i]); assert.ok(Number.isInteger(code)); pairs.push([code, lines[i + 1]!]);
  }
  for (const [code, field] of pairs) {
    if (code === 0) records.push({ kind: field, fields: [] });
    else if (records.length) records.at(-1)!.fields.push([code, field]);
  }
  assert.equal(records.at(-1)!.kind, 'EOF');
  const units = pairs.findIndex(([code, field]) => code === 9 && field === '$INSUNITS');
  assert.ok(units >= 0); assert.deepEqual(pairs[units + 1], [70, '4']);
  assert.ok(pairs.some(([code, field]) => code === 999 && field === NOTICE));
  const blocks = new Map<string, Block>(), inserts: Insert[] = [], notes: string[] = [];
  let section = '', block: Block | undefined;
  for (let i = 0; i < records.length; i++) {
    const entity = records[i]!;
    if (entity.kind === 'SECTION') { section = value(entity, 2)!; continue; }
    if (entity.kind === 'ENDSEC') { assert.equal(block, undefined); section = ''; continue; }
    if (section === 'BLOCKS') {
      if (entity.kind === 'BLOCK') {
        assert.equal(block, undefined);
        const name = value(entity, 2)!; assert.ok(name); assert.ok(!blocks.has(name), 'unique block per type');
        block = { name, base: position(entity), entities: [] }; blocks.set(name, block);
      } else if (entity.kind === 'ENDBLK') { assert.ok(block); block = undefined; }
      else { assert.ok(block); block.entities.push(entity); }
    } else if (section === 'ENTITIES') {
      if (entity.kind === 'TEXT') notes.push(value(entity, 1)!);
      else {
        assert.equal(entity.kind, 'INSERT'); assert.equal(value(entity, 66), '1');
        assert.equal(Number(value(entity, 41) ?? 1), 1); assert.equal(Number(value(entity, 42) ?? 1), 1);
        assert.equal(Number(value(entity, 50) ?? 0), 0);
        const attribute = records[++i]!; assert.equal(attribute.kind, 'ATTRIB'); assert.equal(value(attribute, 2), 'MARK');
        assert.equal(records[++i]!.kind, 'SEQEND');
        inserts.push({ block: value(entity, 2)!, at: position(entity), mark: value(attribute, 1)! });
      }
    }
  }
  for (const insert of inserts) assert.ok(blocks.has(insert.block), 'INSERT references a defined block');
  return { blocks, inserts, notes };
}
function polygon(block: Block): Point2[] {
  assert.ok(block.entities.every(e => ['LWPOLYLINE', 'TEXT', 'ATTDEF'].includes(e.kind)));
  const lines = block.entities.filter(e => e.kind === 'LWPOLYLINE'); assert.equal(lines.length, 1);
  const line = lines[0]!, points: Point2[] = [];
  assert.equal(Number(value(line, 70)) & 1, 1, 'outline must be closed');
  for (let i = 0; i < line.fields.length; i++) {
    const [code, field] = line.fields[i]!;
    if (code === 10) {
      const y = line.fields[++i]!; assert.equal(y[0], 20);
      points.push([Number(field), Number(y[1])]);
    }
  }
  assert.equal(points.length, Number(value(line, 90))); assert.ok(points.length >= 3);
  assert.ok(points.flat().every(Number.isFinite));
  assert.ok(line.fields.every(([code, field]) => code !== 42 || Number(field) === 0), 'straight polygon edges');
  return points;
}
const area = (points: Point2[]) => Math.abs(points.reduce((sum, p, i) => {
  const q = points[(i + 1) % points.length]!; return sum + p[0] * q[1] - q[0] * p[1];
}, 0)) / 2;
const bounds = (points: Point2[]) => ({ x0: Math.min(...points.map(p => p[0])), x1: Math.max(...points.map(p => p[0])),
  y0: Math.min(...points.map(p => p[1])), y1: Math.max(...points.map(p => p[1])) });
type Part = { id: string; kind: string; type_mark: string; type_quantity: number;
  operations: { operation: string; space?: string; outline_mm?: Point2[] }[] };
const cut = (p: Part) => p.operations.find(op => op.operation === 'cut' && op.space === 'flat-pattern');
const relativeArea = (actual: number, expected: number) => {
  assert.ok(expected > 0); assert.ok(Math.abs(actual - expected) / expected <= 0.005, `${actual} vs ${expected} mm²`);
};
const file = (files: { name: string; text: string }[], name: string) => {
  const matches = files.filter(f => f.name === name); assert.equal(matches.length, 1); return matches[0]!.text;
};

const reg = await registry();
const recipeText = readFileSync(new URL('../../../docs/RECIPES.md', import.meta.url), 'utf8');
const blocks = [...recipeText.matchAll(/^```json\n([\s\S]*?)^```/gm)].map(m => JSON.parse(m[1]!));
const recipes = blocks.filter(Array.isArray);
const recipeSpec = (index: number): Spec => {
  const [, first] = recipes[index][0];
  return { id: first.name, profile: first.profile ?? 'conventional-2026', surface: first.surface,
    frame: recipes[index][1][1], panels: recipes[index][2][1] };
};
const vault = recipeSpec(0), cone = recipeSpec(2), free = recipeSpec(3);
const { supports: _supports, ...cageFrame } = free.frame!;
const specs: Spec[] = [vault, cone, free,
  { ...free, id: 'box', surface: blocks.find(b => b.kind === 'cage' && b.box_m),
    frame: { ...cageFrame, rib_spacing_m: 3, purlin_spacing_m: 1.5 } },
  { ...vault, id: 'flat', surface: { kind: 'extrude', length_m: 9,
    profile: { start: [-3, 0], segments: [{ to: [3, 0] }] } } },
  { ...cone, id: 'drum', surface: { kind: 'revolve', sweep_deg: 360,
    profile: { start: [2.5, 0], segments: [{ to: [2.5, 2.2] }, { to: [0.6, 3.2] }] } },
    frame: { ...cone.frame!, purlin_spacing_m: 1 } },
  { ...cone, id: 'dome', surface: { kind: 'revolve', sweep_deg: 360,
    profile: { start: [5, 0], segments: [{ to: [0, 5], radius_m: 5, bulge: 'right' }] } },
    frame: { ...cone.frame!, rib_spacing_m: 2, purlin_spacing_m: 1.2 } },
];

function check(doc: DesignDoc) {
  const files = exporter.api.formats.dxf(doc), text = file(files, 'blanks.dxf'), parsed = readDxf(text);
  const schedule = exporter.api.formats.schedule(doc), manifest = JSON.parse(file(schedule, 'parts.json')) as { parts: Part[] };
  const panels = manifest.parts.filter(p => p.kind === 'panel'), ready = panels.filter(p => cut(p)), unresolved = panels.filter(p => !cut(p));
  const types = [...new Set(ready.map(p => p.type_mark))].sort();
  assert.deepEqual([...parsed.blocks.keys()].sort(), types);
  assert.deepEqual(parsed.inserts.map(p => p.mark).sort(), ready.map(p => p.id).sort());
  const rows = parseCsv(file(schedule, 'panels.csv')), header = rows.shift()!;
  const nominal = new Map(rows.map(row => [row[header.indexOf('mark')]!, Number(row[header.indexOf('area_m2')]) * 1e6]));
  for (const type of types) {
    const block = parsed.blocks.get(type)!, points = polygon(block), polygonArea = area(points);
    const parts = ready.filter(p => p.type_mark === type), inserts = parsed.inserts.filter(p => p.block === type);
    assert.equal(inserts.length, parts.length);
    const texts = block.entities.filter(e => e.kind === 'TEXT').map(e => value(e, 1)!);
    assert.ok(texts.includes(type));
    const areaText = texts.find(t => t.startsWith('area_mm2: ')); assert.ok(areaText);
    relativeArea(Number(areaText.slice('area_mm2: '.length)), polygonArea);
    const markDefinition = block.entities.filter(e => e.kind === 'ATTDEF'); assert.equal(markDefinition.length, 1);
    assert.equal(value(markDefinition[0]!, 2), 'MARK');
    assert.deepEqual(points, cut(parts[0]!)!.outline_mm, 'block keeps the manifest cutting frame and precision');
    for (const part of parts) {
      assert.equal(inserts.length, part.type_quantity); assert.ok(inserts.some(i => i.mark === part.id));
      relativeArea(polygonArea, area(cut(part)!.outline_mm!));
      assert.ok(nominal.get(part.id)! > 0);
      // CSV is nominal before joints; only zero-joint blanks have the same area basis.
      if (doc.panels.joint_m === 0) relativeArea(polygonArea, nominal.get(part.id)!);
    }
  }
  const boxes = parsed.inserts.map(insert => {
    const block = parsed.blocks.get(insert.block)!;
    return bounds(polygon(block).map(p => [p[0] + insert.at[0] - block.base[0], p[1] + insert.at[1] - block.base[1]]));
  });
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i]!, b = boxes[j]!;
    assert.ok(a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0, 'INSERT bounding boxes must not overlap');
  }
  assert.deepEqual(parsed.notes.filter(t => t.startsWith('Unresolved flat blank: ')).map(t => t.slice('Unresolved flat blank: '.length)).sort(),
    unresolved.map(p => p.id).sort());
  assert.ok(parsed.notes.includes(NOTICE));
  assert.ok(parsed.notes.includes(`design_id: ${doc.id}`)); assert.ok(parsed.notes.includes(`spec_hash: ${doc.spec_hash}`));
  return files;
}

for (const spec of specs) test(`${spec.id}: blanks round-trip as closed mm blocks, manifest quantities/marks/areas, disjoint inserts and unresolved notes`, () => {
  const doc = buildDoc(spec, reg), before = JSON.stringify(doc), files = check(doc);
  assert.deepEqual(exporter.api.formats.dxf(doc), files, 'deterministic output'); assert.equal(JSON.stringify(doc), before);
  assert.deepEqual(files.map(f => f.name), ['patterns.dxf', ...(doc.panels.items.some(p => p.kind === 'double') ? ['forming.csv'] : []), 'blanks.dxf']);
  if (spec.id === 'flat') assert.ok(doc.panels.items.every(p => p.kind === 'flat'));
  if (spec.id === 'drum') for (const kind of ['cylinder', 'cone']) assert.ok(doc.panels.items.some(p => p.kind === kind));
  if (spec.id === 'dome') assert.ok(doc.panels.items.some(p => p.disc));
});

test('untrimmed flat, cylindrical and conical blanks also agree with the panels.csv nominal area within 0.5%', () => {
  for (const spec of [specs.find(s => s.id === 'flat')!, vault, cone]) check(buildDoc({ ...spec, panels: { ...spec.panels!, joint_m: 0 } }, reg));
});
