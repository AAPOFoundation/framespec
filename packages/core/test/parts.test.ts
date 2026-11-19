import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDoc, registry } from '../src/design.ts';
import type { DesignDoc, Panel, Point3, Spec } from '../src/model.ts';
import { NOTICE } from '../src/model.ts';
import exporter from '../src/modules/export/module.ts';
import curve from '../src/modules/curve/module.ts';
import { memberPoints } from '../src/modules/export/geometry.ts';
import { parseCsv } from '../src/modules/export/format.ts';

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
  id: string; kind: 'member' | 'panel'; type_mark: string; type_quantity: number; mass_kg: number;
  material: { section?: string; sheet?: string; grade?: string; source: string; verified: boolean };
  placement: { origin_m: Point3; x_axis: Point3; y_axis: Point3; z_axis: Point3 };
  geometry: { centreline_mm?: Point3[]; section?: { name: string }; outline_mm?: Point3[]; corners_mm?: Point3[]; grid_mm?: Point3[][]; curvature_class?: string };
  operations: { operation: string; length_mm?: number; end_angles_deg?: number[]; basis?: string; at_index?: number;
    radius_mm?: number; angle_deg?: number; plane?: { origin_mm: Point3; normal: Point3 }; process?: string; mould_type?: string | null;
    mould_id?: string | null; outline_mm?: number[][]; space?: string }[];
  drill: unknown[]; unresolved_connection_ids: string[]; assembly: { step: number; predecessors: string[] };
};
type Manifest = {
  design_id: string; spec_hash: string; notice: string; preliminary: boolean; units: object;
  counts: { members: number; panels: number; parts: number; member_types: number; panel_types: number };
  total_masses: { members_kg: number; panels_kg: number; total_kg: number };
  panel_mass_basis: { density_kg_m3: number; source: string; verified: boolean };
  assembly: { touch_tolerance_m: number; disconnected_starts: string[] }; parts: Part[];
};
const near = (a: number, b: number, tolerance = 1e-8) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);
const vector = (a: Point3, b: Point3): Point3 => a.map((v, i) => v - b[i]!) as Point3;
const dot = (a: Point3, b: Point3) => a.reduce((n, v, i) => n + v * b[i]!, 0);
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const distance = (a: Point3, b: Point3) => Math.hypot(...vector(a, b));
function world(part: Part, p: Point3): Point3 {
  const f = part.placement;
  return f.origin_m.map((v, i) => v + (f.x_axis[i]! * p[0] + f.y_axis[i]! * p[1] + f.z_axis[i]! * p[2]) / 1000) as Point3;
}
function pointDistance(p: Point3, path: Point3[], closed: boolean): number {
  const edges = closed ? [...path, path[0]!] : path;
  return Math.min(...edges.slice(1).map((end, i) => {
    const start = edges[i]!, direction = vector(end, start), square = dot(direction, direction);
    const t = square ? Math.max(0, Math.min(1, dot(vector(p, start), direction) / square)) : 0;
    return distance(p, start.map((v, k) => v + t * direction[k]!) as Point3);
  }));
}
function boundary(panel: Panel): Point3[] {
  if (panel.kind !== 'double') return panel.corners;
  const g = panel.grid;
  return [...g[0]!, ...g.slice(1).map(row => row.at(-1)!), ...g.at(-1)!.slice(0, -1).reverse(), ...g.slice(1, -1).reverse().map(row => row[0]!)];
}
function onPanelBoundary(at: Point3, panel: Panel, doc: DesignDoc): boolean {
  if (pointDistance(at, boundary(panel), true) <= 0.001) return true;
  // The vault's crown splice touches a curved panel edge between its corners, not their chord.
  if (panel.kind !== 'cylinder' || doc.surface.kind !== 'extrude') return false;
  for (const segment of curve.api.segmentsOf(doc.surface.profile)) {
    if (segment.type !== 'arc') continue;
    const [x, z] = segment.centre, turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    const angle = (p: Point3) => Math.atan2(p[2] - z, p[0] - x);
    for (const [a, b] of [[panel.corners[0]!, panel.corners[1]!], [panel.corners[3]!, panel.corners[2]!]]) {
      if (Math.abs(Math.hypot(a[0] - x, a[2] - z) - segment.radius_m) > 1e-8) continue;
      const sweep = turn(angle(b!) - angle(a!)), along = turn(angle(at) - angle(a!));
      if (along * Math.sign(sweep) < -1e-10 || Math.abs(along) > Math.abs(sweep) + 1e-10) continue;
      if (Math.hypot(at[1] - a![1], Math.hypot(at[0] - x, at[2] - z) - segment.radius_m) <= 0.001) return true;
    }
  }
  return false;
}
function sourcePaths(doc: DesignDoc) {
  return new Map<string, { points: Point3[]; closed: boolean }>([
    ...doc.frame.members.map(m => [m.id, { points: memberPoints(m, curve.api), closed: false }] as const),
    ...doc.panels.items.map(p => [p.id, { points: boundary(p), closed: true }] as const),
  ]);
}

for (const spec of recipes) {
  // Same registry/buildDoc path as the existing generated-export test, using the published recipes.
  const doc = buildDoc(spec, reg), files = exporter.api.formats.schedule(doc);
  const text = files.find(f => f.name === 'parts.json')!.text, manifest = JSON.parse(text) as Manifest;
  const csv = (name: string) => parseCsv(files.find(f => f.name === name)!.text).slice(1);

  test(`${spec.id}: one manifest record per physical piece, matching scheduled types and catalogue provenance`, () => {
    assert.equal(files.filter(f => f.name === 'parts.json').length, 1);
    assert.equal(manifest.design_id, doc.id); assert.equal(manifest.spec_hash, doc.spec_hash);
    assert.equal(manifest.notice, NOTICE); assert.equal(manifest.preliminary, true);
    assert.deepEqual(manifest.units, { geometry: 'mm', placement: 'm', axes: 'unitless', mass: 'kg', angle: 'deg', building_up: 'z' });
    const types = csv('types.csv'), catalogue = reg.get('catalog').api!;
    assert.deepEqual(manifest.counts, { members: doc.frame.members.length, panels: doc.panels.items.length,
      parts: doc.frame.members.length + doc.panels.items.length,
      member_types: types.filter(t => t[0] === 'member').length, panel_types: types.filter(t => t[0] === 'panel').length });
    assert.equal(new Set(manifest.parts.map(p => p.id)).size, manifest.counts.parts);
    assert.deepEqual(manifest.parts.filter(p => p.kind === 'member').map(p => p.id).sort(), doc.frame.members.map(m => m.id).sort());
    assert.deepEqual(manifest.parts.filter(p => p.kind === 'panel').map(p => p.id).sort(), doc.panels.items.map(p => p.id).sort());
    for (const part of manifest.parts) {
      const type = types.find(t => t[0] === part.kind && t[1] === part.type_mark)!;
      assert.ok(type, `${part.id} type exists`); assert.equal(part.type_quantity, Number(type[2]));
      assert.equal(manifest.parts.filter(p => p.kind === part.kind && p.type_mark === part.type_mark).length, part.type_quantity);
      const row = part.kind === 'member' ? catalogue.section(part.material.section) : catalogue.sheet(part.material.sheet);
      assert.equal(part.material.source, row.source); assert.equal(part.material.verified, row.verified); assert.equal(part.material.grade, row.grade);
      assert.equal(part.material.section ?? part.material.sheet, type[3]);
      assert.deepEqual(part.drill, []);
    }
  });

  test(`${spec.id}: local geometry rebuilds document centrelines, corners and forming grids within 1 mm`, () => {
    for (const part of manifest.parts) {
      const { x_axis: x, y_axis: y, z_axis: z } = part.placement;
      // Nine-decimal axes incur up to 0.5e-9 per component before dot/cross products.
      for (const v of [x, y, z]) near(Math.hypot(...v), 1, 1e-9);
      near(dot(x, y), 0, 2e-9); near(dot(x, z), 0, 2e-9); near(dot(y, z), 0, 2e-9); near(dot(cross(x, y), z), 1, 3e-9);
      if (part.kind === 'member') {
        const member = doc.frame.members.find(m => m.id === part.id)!, path = part.geometry.centreline_mm!.map(p => world(part, p));
        assert.equal(part.geometry.section!.name, member.section);
        // Micrometre rounding of both origin and local coordinates stays below 2 micrometres here.
        near(distance(path[0]!, member.start), 0, 2e-6); near(distance(path.at(-1)!, member.end), 0, 2e-6);
        const expected = memberPoints(member, curve.api);
        for (const p of expected) assert.ok(pointDistance(p, path, false) < 0.001, `${part.id}: missing source point`);
        for (const p of path) assert.ok(pointDistance(p, expected, false) < 0.001, `${part.id}: off centreline`);
        if (member.shape === 'spline') assert.equal(path.length, member.path.length);
      } else {
        const panel = doc.panels.items.find(p => p.id === part.id)!;
        const local = panel.kind === 'double' ? part.geometry.grid_mm!.flat() : part.geometry.corners_mm!;
        const expected = panel.kind === 'double' ? panel.grid.flat() : panel.corners;
        assert.equal(local.length, expected.length);
        local.forEach((p, i) => assert.ok(distance(world(part, p), expected[i]!) < 0.001));
        const outline = part.geometry.outline_mm!.map(p => world(part, p));
        for (const p of boundary(panel)) assert.ok(outline.some(q => distance(p, q) < 0.001), `${part.id}: missing boundary point`);
        assert.equal(part.geometry.curvature_class, panel.kind === 'double' ? 'double' : panel.kind === 'flat' ? 'flat' : 'single');
      }
    }
  });

  test(`${spec.id}: mass sums match members.csv and nominal sheet quantities`, () => {
    const members = manifest.parts.filter(p => p.kind === 'member'), panels = manifest.parts.filter(p => p.kind === 'panel');
    const mass_kg = csv('members.csv').reduce((n, row) => n + Number(row[6]), 0);
    near(members.reduce((n, p) => n + p.mass_kg, 0), mass_kg);
    near(manifest.total_masses.members_kg, mass_kg);
    const sheet = reg.get('catalog').api!.sheet(doc.panels.sheet), density = reg.get('catalog').api!.limit('cladding.density_kg_m3');
    const panel_kg = doc.panels.items.reduce((n, p) => n + p.area_m2 * sheet.thickness_mm / 1000 * density, 0);
    near(panels.reduce((n, p) => n + p.mass_kg, 0), panel_kg); near(manifest.total_masses.panels_kg, panel_kg);
    near(manifest.total_masses.total_kg, mass_kg + panel_kg);
    assert.equal(manifest.panel_mass_basis.density_kg_m3, density); assert.equal(manifest.panel_mass_basis.verified, false);
  });

  test(`${spec.id}: operations retain cuts, bend planes, forming process and unresolved joints`, () => {
    for (const part of manifest.parts) {
      const operations = part.operations;
      if (part.kind === 'member') {
        const m = doc.frame.members.find(m => m.id === part.id)!;
        assert.equal(operations[0]!.operation, 'cut'); near(operations[0]!.length_mm!, m.length_m * 1000, 0.000501);
        assert.deepEqual(operations[0]!.end_angles_deg, [90, 90]); assert.match(operations[0]!.basis!, /unresolved/);
        assert.deepEqual(part.unresolved_connection_ids, doc.connections.filter(c => c.type === 'unresolved' && c.members.includes(m.id)).map(c => c.id).sort());
        if (m.shape === 'straight') assert.equal(operations.length, 1);
        if (m.shape === 'arc') {
          assert.equal(operations[1]!.operation, 'roll'); near(operations[1]!.radius_mm!, m.radius_m * 1000, 0.000501);
          near(operations[1]!.angle_deg!, m.length_m / m.radius_m * 180 / Math.PI);
        }
        for (const op of operations.slice(1)) {
          assert.ok(op.radius_mm! > 0 && op.angle_deg! > 0); near(Math.hypot(...op.plane!.normal), 1, 1e-9);
          if (op.operation === 'bend') assert.ok(op.at_index! > 0 && m.shape === 'spline' && op.at_index! < m.path.length - 1);
        }
      } else {
        const p = doc.panels.items.find(p => p.id === part.id)!, form = operations.find(op => op.operation === 'form')!;
        assert.ok(operations.some(op => op.operation === 'cut' && op.outline_mm!.length >= 3));
        if (p.kind !== 'flat') {
          assert.equal(form.process, p.process ?? (p.kind === 'double' ? 'unresolved' : 'cold-bent'));
          assert.equal(form.mould_id, p.kind === 'double' ? p.mould ?? null : null);
          assert.equal(form.mould_type, p.kind === 'double' ? doc.panels.moulds?.find(m => m.id === p.mould)?.shape.kind ?? null : null);
        }
        if (p.kind === 'double') {
          assert.deepEqual(operations.map(op => op.operation), ['form', 'cut']);
          assert.deepEqual(operations[1]!.outline_mm, part.geometry.outline_mm);
        } else {
          assert.equal(operations[0]!.space, 'flat-pattern');
          const cut = operations[0]!.outline_mm!;
          near(Math.max(...cut.map(q => q[0]!)) - Math.min(...cut.map(q => q[0]!)), p.developed.width_m * 1000, 0.001);
          near(Math.max(...cut.map(q => q[1]!)) - Math.min(...cut.map(q => q[1]!)), p.developed.length_m * 1000, 0.001);
        }
        assert.deepEqual(part.unresolved_connection_ids,
          doc.connections.filter(c => c.type === 'unresolved' && onPanelBoundary(c.at, p, doc)).map(c => c.id).sort());
      }
    }
  });

  test(`${spec.id}: assembly places members before panels and every later part touches an earlier part of its kind`, () => {
    const paths = sourcePaths(doc), placed = new Map<string, Part>(), kinds = new Set<string>();
    assert.deepEqual(manifest.assembly.disconnected_starts, []);
    const touches = (a: string, b: string) => {
      const p = paths.get(a)!, q = paths.get(b)!;
      return p.points.some(v => pointDistance(v, q.points, q.closed) <= 0.001) || q.points.some(v => pointDistance(v, p.points, p.closed) <= 0.001);
    };
    for (const [i, part] of manifest.parts.entries()) {
      assert.equal(part.assembly.step, i + 1);
      if (part.kind === 'member') assert.ok(!kinds.has('panel'));
      if (i) assert.ok(part.assembly.predecessors.length > 0, part.id);
      if (kinds.has(part.kind)) assert.ok(part.assembly.predecessors.some(id => placed.get(id)?.kind === part.kind), part.id);
      for (const id of part.assembly.predecessors) {
        assert.ok(placed.has(id), `${part.id} predecessor ${id} already placed`);
        assert.ok(touches(part.id, id), `${part.id} touches ${id} in document geometry`);
      }
      placed.set(part.id, part); kinds.add(part.kind);
    }
  });

  test(`${spec.id}: repeated exports are byte-identical and leave the frozen document unchanged`, () => {
    const before = JSON.stringify(doc);
    assert.deepEqual(exporter.api.formats.schedule(doc), files);
    assert.equal(JSON.stringify(doc), before);
    assert.doesNotMatch(text, /NaN|Infinity|undefined/);
    assert.doesNotMatch(text, /:\s*-?\d+(?:\.\d+)?e[+-]?\d+/i);
  });

  test(`${spec.id}: numeric output uses field precision without trailing zeros`, () => {
    const precision = (value: unknown, digits: number) => {
      if (Array.isArray(value)) value.forEach(v => precision(v, digits));
      else assert.equal(value, Number((value as number).toFixed(digits)));
    };
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value !== null && typeof value === 'object') for (const [key, v] of Object.entries(value)) {
        if (key.endsWith('_mm')) precision(v, 3);
        if (key === 'origin_m') precision(v, 6);
        if (key.endsWith('_axis') || key === 'normal' || key.endsWith('_deg')) precision(v, 9);
        visit(v);
      }
    };
    visit(manifest);
    JSON.parse(text, (_key, value, context) => {
      if (typeof value === 'number') {
        assert.match(context.source, /^-?\d+(?:\.\d*[1-9])?$/);
        assert.notEqual(context.source, '-0');
      }
      return value;
    });
  });
}
