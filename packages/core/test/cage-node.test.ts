import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { loadModules } from '../src/registry.ts';
import { buildDoc } from '../src/design.ts';
import { cageFrame } from '../src/modules/framing/cage.ts';
import type { CageData } from '../src/modules/framing/cage.ts';
import type { DesignDoc, Member, Point3 } from '../src/model.ts';

// Joint records of a cage frame (wave 2 plan, section 2, definitions 1 to 5), checked against angles computed here by another route: the member paths are resampled finely and read by distance, with no
// call into the framing module and no judge code.
const reg = await loadModules();
const CHS = { rib_section: 'CHS88.9x4.0', purlin_section: 'CHS88.9x4.0' }, FRAME = { ...CHS, rib_spacing_m: 3, purlin_spacing_m: 1.5 };
const R = 0.04445, D0 = 2 * R, TOL = 0.01;   // CHS 88.9: circumscribed radius 44.45 mm; two of them give d0 = 88.9 mm
const SIDE = { kind: 'cage', box_m: [8, 5, 3], divisions: [4, 3, 2], remove: ['bottom-*', 'y0-1-0', 'y0-2-0'] };
const GUIDE = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1], remove: ['bottom-*'] }, TORUS = { kind: 'cage', torus_m: [6, 2], divisions: [6, 4] };
type Spline = Extract<Member, { shape: 'spline' }>;
const build = (surface: object, frame: object = FRAME) => buildDoc({ id: 'n', profile: 'robotic-forming', surface, frame } as never, reg);
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
/** The unit directions in which a path leaves `at`: the 6 steps of its curve either side of the path point nearest `at` are resampled 1,000-fold and read from the sample nearest `at` outwards to the first sample at distance d0. */
function leave(path: Point3[], at: Point3, d0: number): number[][] {
  const out: number[][] = [], k = path.reduce((best, p, i) => (dist(p, at) < dist(path[best]!, at) ? i : best), 0), lo = Math.max(0, k - 6), hi = Math.min(path.length - 1, k + 6), fine: Point3[] = [];
  for (let i = lo; i < hi; i++) for (let q = 0; q < 1000; q++) fine.push(path[i]!.map((x, c) => x + (path[i + 1]![c]! - x) * q / 1000) as Point3);
  fine.push(path[hi]!);
  const near = fine.reduce((best, p, i) => (dist(p, at) < dist(fine[best]!, at) ? i : best), 0);
  if (dist(fine[near]!, at) > TOL) return out;
  for (const step of [1, -1]) {
    for (let i = near; i >= 0 && i < fine.length; i += step) if (dist(fine[i]!, at) >= d0) { const d = dist(fine[i]!, at); out.push(fine[i]!.map((x, q) => (x - at[q]!) / d)); break; }
  }
  return out;
}
const angle = (u: number[], v: number[]) => Math.acos(Math.max(-1, Math.min(1, u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!))) * 180 / Math.PI;
/** The circumscribed radius of each section the tests use, from its catalogue dimensions (CHS: od / 2; SHS and RHS: the half diagonal of b by d). */
const RADIUS: Record<string, number> = { 'CHS88.9x4.0': 88.9 / 2000, 'CHS168.3x6.4': 168.3 / 2000, 'SHS150x150x6.0': Math.hypot(150, 150) / 2000, 'SHS75x75x4.0': Math.hypot(75, 75) / 2000 };
/** Every pair angle at a connection, the smallest between any direction of one member and any of the other, read at that pair's own distance d0 (the sum of the two radii). */
const held = new WeakMap<object, Map<string, { angle: number; zone: number }[]>>();
function pairs(doc: { connections: DesignDoc['connections']; frame: { members: Member[] } }, id: string): { angle: number; zone: number }[] {
  const memo = held.get(doc) ?? (held.set(doc, new Map()), held.get(doc)!);
  if (!memo.has(id)) memo.set(id, pairsOf(doc, id));
  return memo.get(id)!;
}
function pairsOf(doc: { connections: DesignDoc['connections']; frame: { members: Member[] } }, id: string): { angle: number; zone: number }[] {
  const c = doc.connections.find(x => x.id === id)!, out: { angle: number; zone: number }[] = [], ms = c.members.map(m => doc.frame.members.find(x => x.id === m) as Spline);
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    const d0 = RADIUS[ms[i]!.section]! + RADIUS[ms[j]!.section]!, u = leave(ms[i]!.path, c.at, d0), v = leave(ms[j]!.path, c.at, d0), a = Math.min(...u.flatMap(p => v.map(q => angle(p, q))));
    out.push({ angle: a, zone: a >= 30 && a < 60 ? d0 / (2 * Math.sin(a * Math.PI / 360)) + TOL : d0 + TOL });
  }
  return out;
}
const acute = (doc: DesignDoc) => doc.connections.filter(c => pairs(doc, c.id).some(p => p.angle < 60 - 0.01));

test('a side-opening box records a node at each opening corner and at the edge-lattice joints beside it, with the angles and zones read independently', () => {
  const doc = build(SIDE), nodes = doc.connections.filter(c => c.node);
  assert.equal(doc.frame.members.length, 238);
  assert.equal(nodes.length, 6);
  const corners = nodes.filter(c => c.members.some(m => m === 'E21-35' || m === 'E23-37'));
  assert.equal(corners.length, 2);
  for (const c of nodes) {
    const read = pairs(doc, c.id), smallest = Math.min(...read.map(p => p.angle)), zone = Math.max(...read.map(p => p.zone));
    assert.ok(Math.abs(c.node!.angle_deg - smallest) <= 0.1, `${c.id} ${c.node!.angle_deg} against ${smallest}`);
    assert.ok(c.node!.zone_m >= zone - 1e-9 && c.node!.zone_m < zone + 0.0011, `${c.id} zone ${c.node!.zone_m} against ${zone}`);
  }
  for (const c of corners) assert.ok(Math.abs(c.node!.angle_deg - 41.3) <= 0.1 && c.node!.zone_m === 0.137, JSON.stringify(c));
  for (const c of nodes.filter(x => !corners.includes(x))) assert.ok(c.node!.angle_deg >= 56.7 && c.node!.angle_deg <= 57.9, JSON.stringify(c));
});

test('a joint carries a node exactly when a pair of its members leaves it under 60 degrees: none on the 90 degree joints, and the zone is that of the largest pair', () => {
  for (const surface of [SIDE, GUIDE, { ...SIDE, divisions: [3, 2, 1] }]) {
    const doc = build(surface), want = new Set(acute(doc).map(c => c.id)), have = new Set(doc.connections.filter(c => c.node).map(c => c.id));
    assert.deepEqual([...have].sort(), [...want].sort());
    for (const c of doc.connections) if (c.node) assert.ok(c.members.length >= 2 && c.node.angle_deg < 60 && c.node.zone_m > D0 + TOL - 1e-9);
  }
  // the four members at a corner of the opening include pairs of 41 degrees and of 90 or more: the zone follows the 41 degree pair, which is larger than the zone of any pair of the joint at 60 or more
  const doc = build(SIDE), corner = doc.connections.find(c => c.node && c.members.includes('E21-35'))!, read = pairs(doc, corner.id);
  assert.ok(read.some(p => p.angle > 85) && read.some(p => p.angle < 45));
  assert.ok(corner.node!.zone_m > D0 + TOL + 0.02);
});

test('box sections: the radius is the half diagonal of the section, and a rib of one section meets a purlin of another at that pair\'s own distance', () => {
  const doc = build(SIDE, { rib_section: 'SHS150x150x6.0', purlin_section: 'SHS75x75x4.0', rib_spacing_m: 3, purlin_spacing_m: 1.5 }), nodes = doc.connections.filter(c => c.node);
  assert.ok(nodes.length >= 6);
  const mixed = nodes.filter(c => new Set(c.members.map(m => (doc.frame.members.find(x => x.id === m) as Spline).section)).size === 2);
  assert.ok(mixed.length > 0, 'a joint of a rib and a purlin');
  assert.deepEqual([...doc.connections.filter(c => !c.node && acute(doc).includes(c))], []);
  for (const c of nodes) {
    const read = pairs(doc, c.id), smallest = Math.min(...read.map(p => p.angle)), zone = Math.max(...read.map(p => p.zone));
    assert.ok(Math.abs(c.node!.angle_deg - smallest) <= 0.1, `${c.id} ${c.node!.angle_deg} against ${smallest}`);
    assert.ok(c.node!.zone_m >= zone - 1e-9 && c.node!.zone_m < zone + 0.0011, `${c.id} zone ${c.node!.zone_m} against ${zone}`);
  }
  assert.ok(Math.max(...nodes.map(c => c.node!.zone_m)) > 0.2);   // SHS150 pairs: d0 0.212 m, so every zone exceeds the 0.099 m of CHS 88.9
});

test('the guide box and torus carry no node, no note and no key: their whole documents hash as they did on main before nodes were recorded', () => {
  const panels = { sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01 };
  for (const [id, surface, hash] of [['a', GUIDE, '4f9ae0d7b724a47b'], ['b', { kind: 'cage', torus_m: [3.5, 1.5], divisions: [8, 4] }, '545af49cf871bc49']] as const) {
    const doc = buildDoc({ id, profile: 'robotic-forming', surface, frame: FRAME, panels } as never, reg);
    assert.ok(doc.connections.length > 100 && doc.connections.every(c => !('node' in c)));
    assert.equal(doc.notes.length, 2); assert.doesNotMatch(doc.notes.join(' '), /Cage nodes/);
    assert.equal(sha(doc).slice(0, 16), hash);
  }
  const torus = build(TORUS);
  assert.ok(torus.connections.every(c => !c.node) && torus.notes.length === 2);
});

test('a build repeats exactly, and the record survives the json export and a reload from the stored spec', () => {
  const doc = build(SIDE), again = build(SIDE);
  assert.equal(JSON.stringify(again.frame), JSON.stringify(doc.frame)); assert.equal(JSON.stringify(again.connections), JSON.stringify(doc.connections));
  const exported = JSON.parse((reg.get('export').api as { formats: Record<string, (d: DesignDoc) => { text: string }[]> }).formats.json!(doc)[0]!.text) as DesignDoc;
  assert.deepEqual(exported.connections.filter(c => c.node), doc.connections.filter(c => c.node));
  const reloaded = buildDoc((doc as DesignDoc & { spec: never }).spec, reg);
  assert.deepEqual(reloaded.connections, doc.connections);
  assert.match(doc.notes.join('\n'), /^Cage nodes: 6 connections where members meet at under 60 degrees, the smallest 41\.3 degrees and the largest zone 0\.137 m;/m);
  const rows = (reg.get('export').api as { formats: Record<string, (d: DesignDoc) => { name: string; text: string }[]> }).formats.schedule!(doc);
  assert.match(rows.find(f => f.name === 'members.csv')!.text, /nodes: 6 connections where members meet under 60 degrees \(smallest 41\.3 degrees, largest zone 0\.137 m\)/);
  assert.doesNotMatch((reg.get('export').api as { formats: Record<string, (d: DesignDoc) => { name: string; text: string }[]> }).formats.schedule!(build(GUIDE)).find(f => f.name === 'members.csv')!.text, /nodes:/);
});

test('members are never trimmed: the members, the supports and the connection points of the side-opening box are those main laid out before nodes were recorded', () => {
  const doc = build(SIDE);   // hashes of the same build on main (93787dc)
  assert.equal(sha(doc.frame.members).slice(0, 16), '13957a608a6d01f2'); assert.equal(sha(doc.frame.supports).slice(0, 16), 'a51f17af7d19f9b2');
  assert.equal(sha(doc.connections.map(({ node, ...c }) => c)).slice(0, 16), 'a9f131f86e0cea4e');
});

// A single face that is a rhombus of 25 degrees: a cage of one quad whose limit point is bilinear, so two edges leave each acute vertex 25 degrees apart.
test('a frame with a 25 degree pair carries the record and the note', () => {
  const k = Math.PI * 25 / 180, side = 3, vertices: Point3[] = [[0, 0, 0], [side, 0, 0], [side + side * Math.cos(k), side * Math.sin(k), 0], [side * Math.cos(k), side * Math.sin(k), 0]];
  const cage: CageData = { vertices, faces: [{ id: 'f', v: [0, 1, 2, 3] }], sharp: [] };
  const point = (_: unknown, __: string, [s, t]: [number, number]): Point3 => [0, 1, 2].map(q => (1 - s) * (1 - t) * vertices[0]![q]! + s * (1 - t) * vertices[1]![q]! + s * t * vertices[2]![q]! + (1 - s) * t * vertices[3]![q]!) as Point3;
  const sections = new Map([['CHS88.9x4.0', { od_mm: 88.9 }]]);
  const frame = cageFrame({}, { ...FRAME, rib_spacing_m: 4, purlin_spacing_m: 4 }, { cage: () => cage, point }, { rib_kg_m: 8, purlin_kg_m: 8 }, 12, {}, sections);
  const nodes = frame.connections.filter(c => c.node);
  assert.equal(nodes.length, 2);
  for (const c of nodes) { assert.ok(Math.abs(c.node!.angle_deg - 25) < 0.05, JSON.stringify(c)); assert.equal(c.node!.zone_m, 0.099); }   // under 30 degrees a pair gets no wider zone: d0 + 10 mm
  assert.ok(frame.connections.filter(c => !c.node).every(c => c.members.length >= 2));
  assert.equal(frame.notes.at(-1), 'Cage nodes: 2 connections where members meet at under 60 degrees, the smallest 25 degrees and the largest zone 0.099 m; each carries a `node` record in connections, members run whole to the point and are coped there, and the detail is for an engineer.');
});

// A member is the polyline through its path, so the angle at distance d0 differs from that of its first step only where d0 reaches past the first step: here CHS 168.3 pairs (d0 0.168 m) on cells of 0.3 m (steps of
// 75 mm), with one edge of the 25 degree rhombus bowed into a parabola, so the direction at d0 is about a degree from the end tangent.
test('the angle is read at the pair distance along each path, not from the end tangents', () => {
  const k = Math.PI * 25 / 180, side = 3, flat: Point3[] = [[0, 0, 0], [side, 0, 0], [side + side * Math.cos(k), side * Math.sin(k), 0], [side * Math.cos(k), side * Math.sin(k), 0]];
  const cage: CageData = { vertices: flat, faces: [{ id: 'f', v: [0, 1, 2, 3] }], sharp: [] };
  const point = (_: unknown, __: string, [s, t]: [number, number]): Point3 => [0, 1, 2].map(q => (1 - s) * (1 - t) * flat[0]![q]! + s * (1 - t) * flat[1]![q]! + s * t * flat[2]![q]! + (1 - s) * t * flat[3]![q]! + (q === 1 ? 3 * s * (1 - s) * (1 - t) : 0)) as Point3;
  const frame = cageFrame({}, { ...FRAME, rib_section: 'CHS168.3x6.4', purlin_section: 'CHS168.3x6.4', rib_spacing_m: 0.3, purlin_spacing_m: 0.3 }, { cage: () => cage, point }, { rib_kg_m: 8, purlin_kg_m: 8 }, 12, {}, new Map([['CHS168.3x6.4', { od_mm: 168.3 }]]));
  const corner = frame.connections.find(c => c.members.includes('E0-1') && c.members.includes('E0-3'))!, own = { connections: frame.connections, frame: { members: frame.members } }, read = pairs(own, corner.id)[0]!;
  const tangent = (id: string) => { const p = (frame.members.find(m => m.id === id) as Spline).path, v = p[1]!.map((x, q) => x - p[0]![q]!), n = Math.hypot(...v); return v.map(x => x / n); };
  const endTangents = angle(tangent('E0-1'), tangent('E0-3'));
  assert.ok(Math.abs(endTangents - read.angle) > 0.5, `${endTangents} against ${read.angle}`);
  assert.ok(Math.abs(corner.node!.angle_deg - read.angle) <= 0.1, `${corner.node!.angle_deg} against ${read.angle}`);
});
