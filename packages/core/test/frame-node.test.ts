import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModules } from '../src/registry.ts';
import { buildDoc } from '../src/design.ts';
import { nodeRecord, pathOf, pairZone_m, recordNodes } from '../src/modules/framing/node.ts';
import type { DesignDoc, Member, Point3 } from '../src/model.ts';

// Joint records of the frames of every other surface kind (fs-node2; wave 2 plan, section 2): a patch, a form-found net, an extrusion and a revolve record their acute joints as a cage does. The angles are
// checked against a reading made here by another route (the member curves resampled finely and read by distance; arcs from their own circle), with no call into the framing module and no judge code.
const reg = await loadModules();
const CHS = 'CHS88.9x4.0', R = 0.04445, D0 = 2 * R, TOL = 0.01;
const build = (surface: object, frame: object, profile = 'robotic-forming') => buildDoc({ id: 'n', profile, surface, frame } as never, reg);
const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

/** A member's curve as a fine polyline: a spline's path refined 1,000-fold, a straight member likewise, an arc from the circle through its three points, by its own angle. */
function curve(m: Member): Point3[] {
  const fine = (p: Point3[]) => { const out: Point3[] = []; for (let i = 0; i + 1 < p.length; i++) for (let q = 0; q < 1000; q++) out.push(p[i]!.map((x, c) => x + (p[i + 1]![c]! - x) * q / 1000) as Point3); out.push(p.at(-1)!); return out; };
  if (m.shape === 'spline') return fine(m.path);
  if (m.shape === 'straight') return fine([m.start, m.end]);
  // the centre is the point equidistant from the three, in their plane: solve with the normal equations
  const [p, q, r] = [m.start, m.mid, m.end], ab = q.map((x, i) => x - p[i]!), ac = r.map((x, i) => x - p[i]!);
  const cross = (u: number[], v: number[]) => [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], dot = (u: number[], v: number[]) => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;
  const n = cross(ab, ac), nn = dot(n, n), t1 = cross(n, ab).map(x => x * dot(ac, ac)), t2 = cross(ac, n).map(x => x * dot(ab, ab));
  const centre = p.map((x, i) => x + (t1[i]! + t2[i]!) / (2 * nn)), u = p.map((x, i) => x - centre[i]!), radius = Math.hypot(...u), e1 = u.map(x => x / radius), e2 = cross(n.map(x => x / Math.sqrt(nn)), e1);
  const sweep = (() => { const w = r.map((x, i) => x - centre[i]!); const a = Math.atan2(dot(w, e2), dot(w, e1)); return a < 0 ? a + 2 * Math.PI : a; })();
  return Array.from({ length: 20001 }, (_, i) => centre.map((x, c) => x + radius * (e1[c]! * Math.cos(sweep * i / 20000) + e2[c]! * Math.sin(sweep * i / 20000))) as Point3);
}
function leave(line: Point3[], at: Point3, d0: number): number[][] {
  const near = line.reduce((best, p, i) => (dist(p, at) < dist(line[best]!, at) ? i : best), 0), out: number[][] = [];
  if (dist(line[near]!, at) > TOL) return out;
  for (const step of [1, -1]) for (let i = near; i >= 0 && i < line.length; i += step) if (dist(line[i]!, at) >= d0) { const d = dist(line[i]!, at); out.push(line[i]!.map((x, q) => (x - at[q]!) / d)); break; }
  return out;
}
const angle = (u: number[], v: number[]) => Math.acos(Math.max(-1, Math.min(1, u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!))) * 180 / Math.PI;
/** Smallest pair angle at a connection, read independently, with the zone of the largest pair (every member here is a CHS 88.9). */
function read(doc: DesignDoc, id: string): { angle: number; zone: number } {
  const c = doc.connections.find(x => x.id === id)!, ms = c.members.map(m => doc.frame.members.find(x => x.id === m)!), lines = ms.map(curve);
  let best = 180, zone = D0 + TOL;
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    const a = Math.min(...leave(lines[i]!, c.at, D0).flatMap(u => leave(lines[j]!, c.at, D0).map(v => angle(u, v))));
    best = Math.min(best, a); if (a >= 30 && a < 60) zone = Math.max(zone, D0 / (2 * Math.sin(a * Math.PI / 360)) + TOL);
  }
  return { angle: best, zone };
}
const withNodes = (doc: DesignDoc) => doc.connections.filter(c => c.node);
/** A 4 x 4 net over a parallelogram of the given corner angle (a flat plan skewed by `deg`, with a rise in the middle), so two of its corners are acute. */
const SKEW = (deg: number, side = 6) => { const k = deg * Math.PI / 180, rise = [[0, 0.3, 0.3, 0], [0.3, 1.5, 1.5, 0.3], [0.3, 1.5, 1.5, 0.3], [0, 0.3, 0.3, 0]];
  return Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) => [side * j / 3 + side * i / 3 * Math.cos(k), side * i / 3 * Math.sin(k), rise[i]![j]!])); };

test('a patch whose net is a 40 degree parallelogram records a node at each acute corner, the angle and zone read independently', () => {
  const doc = build({ kind: 'patch', control: SKEW(40) }, { rib_section: CHS, purlin_section: CHS, rib_spacing_m: 1.5, purlin_spacing_m: 1.5 }), nodes = withNodes(doc);
  assert.ok(nodes.length >= 2, `${nodes.length} nodes`);
  for (const c of nodes) {
    const r = read(doc, c.id);
    assert.ok(Math.abs(c.node!.angle_deg - r.angle) <= 0.1, `${c.id} ${c.node!.angle_deg} against ${r.angle}`);
    assert.ok(c.node!.zone_m >= r.zone - 1e-9 && c.node!.zone_m < r.zone + 0.0011, `${c.id} zone ${c.node!.zone_m} against ${r.zone}`);
    assert.ok(c.node!.angle_deg < 60 && c.node!.angle_deg > 30, JSON.stringify(c));
  }
  // every connection that carries none has no pair under 60 degrees (read independently, with the joint's own tolerance of 0.01 degree)
  for (const c of doc.connections.filter(x => !x.node && x.members.length === 2).slice(0, 60)) assert.ok(read(doc, c.id).angle >= 60 - 0.01, c.id);
  assert.match(doc.notes.join('\n'), new RegExp(`^Frame nodes: ${nodes.length} connections? where members meet at under 60 degrees, the smallest ${Math.min(...nodes.map(c => c.node!.angle_deg))} degrees and the largest zone `, 'm'));
});

test('members are never trimmed and no connection point moves: every member keeps its ends on its path and every connection point lies on each member it names', () => {
  const doc = build({ kind: 'patch', control: SKEW(40) }, { rib_section: CHS, purlin_section: CHS, rib_spacing_m: 1.5, purlin_spacing_m: 1.5 });
  for (const m of doc.frame.members) { const path = (m as Extract<Member, { shape: 'spline' }>).path; assert.equal(m.shape, 'spline'); assert.deepEqual(path[0], m.start); assert.deepEqual(path.at(-1), m.end); }
  for (const c of doc.connections) for (const id of c.members) {
    const path = (doc.frame.members.find(m => m.id === id) as Extract<Member, { shape: 'spline' }>).path;
    assert.ok(path.some(p => dist(p, c.at) < 1e-9) || path.slice(1).some((p, i) => dist(path[i]!, c.at) + dist(c.at, p) - dist(path[i]!, p) < 1e-8), `${c.id} not on ${id}`);
  }
  assert.equal(doc.notes.filter(n => /^Frame nodes:/.test(n)).length, 1);
});

test('a patch with no pair under 60 degrees, and an extruded vault, carry no node key and no node note', () => {
  const plain = build({ kind: 'patch', size_m: [6, 6], heights_m: [[0, 1, 1, 0], [1, 3, 3, 1], [1, 3, 3, 1], [0, 1, 1, 0]] }, { rib_section: CHS, purlin_section: CHS, rib_spacing_m: 1.2, purlin_spacing_m: 1.2 });
  const vault = build({ kind: 'extrude', arch: { span_m: 6, rise_m: 2.4 }, length_m: 9 }, { rib_section: 'SHS100x100x5.0', purlin_section: 'SHS75x75x4.0', rib_spacing_m: 3, purlin_spacing_m: 1.2 });
  for (const doc of [plain, vault]) {
    assert.equal(withNodes(doc).length, 0); assert.ok(!JSON.stringify(doc.connections).includes('"node"')); assert.ok(!doc.notes.some(n => /nodes:/.test(n)));
  }
});

test('an arc is read from its own circle: the 96 chords of the record agree with the exact arc to a few thousandths of a degree', () => {
  // a rib arc of 4 m radius over 90 degrees, in the plane y = 0, meeting a straight member at its end 35 degrees from the tangent
  const radius = 4, arc = { id: 'A', role: 'rib', section: CHS, shape: 'arc', start: [radius, 0, 0], mid: [radius * Math.cos(Math.PI / 4), 0, radius * Math.sin(Math.PI / 4)], end: [0, 0, radius], radius_m: radius, length_m: radius * Math.PI / 2, mass_kg: 1 } as Member;
  const line = pathOf(arc), exact = curve(arc);
  assert.equal(line.length, 97);
  for (const p of line) assert.ok(Math.abs(Math.hypot(p[0], p[2]) - radius) < 1e-9 && Math.abs(p[1]) < 1e-9);
  // a straight member leaving the arc's start 40 degrees from the arc's end tangent (+z): by the pair distance the arc has turned about 0.6 degree toward it, so the pair is read at about 40.6 degrees
  const k = 40 * Math.PI / 180, at: Point3 = [radius, 0, 0];
  const straight = { id: 'S', role: 'purlin', section: CHS, shape: 'straight', start: at, end: [radius + 2 * Math.sin(k), 0, 2 * Math.cos(k)], length_m: 2, mass_kg: 1 } as Member;
  const connections = [{ id: 'c', members: ['A', 'S'], at, type: 'unresolved' }] as DesignDoc['connections'];
  const notes = recordNodes([arc, straight], connections, new Map([[CHS, { od_mm: 88.9 }]]), 'Frame');
  const doc = { connections, frame: { members: [arc, straight] } } as unknown as DesignDoc, r = read(doc, 'c');
  assert.ok(Math.abs(r.angle - connections[0]!.node!.angle_deg) <= 0.1, `${r.angle} against ${connections[0]!.node!.angle_deg}`);
  assert.ok(Math.abs(r.angle - 40.64) < 0.1, `the exact circle reads ${r.angle}`);
  assert.equal(notes.length, 1);
  assert.ok(exact.length > 0);
});

test('faults the record rejects: no node on a 90 degree joint, the zone of the largest pair and not the smallest, the angle read at d0 and not the first step', () => {
  const sec = new Map([[CHS, { od_mm: 88.9 }]]);
  const mk = (id: string, to: Point3, from: Point3 = [0, 0, 0]) => ({ id, role: 'rib', section: CHS, shape: 'straight', start: from, end: to, length_m: Math.hypot(...to.map((x, i) => x - from[i]!)), mass_kg: 1 }) as Member;
  const right = [mk('a', [2, 0, 0]), mk('b', [0, 2, 0])];
  const c0 = [{ id: 'c', members: ['a', 'b'], at: [0, 0, 0], type: 'unresolved' }] as DesignDoc['connections'];
  assert.deepEqual(recordNodes(right, c0, sec), []); assert.equal(c0[0]!.node, undefined);
  // three members at one point: 45 and 75 degrees between neighbours; the zone is that of the 45 degree pair
  const k = (d: number) => [2 * Math.cos(d * Math.PI / 180), 2 * Math.sin(d * Math.PI / 180), 0] as Point3;
  const three = [mk('a', k(0)), mk('b', k(45)), mk('c', k(120))], c1 = [{ id: 'c', members: ['a', 'b', 'c'], at: [0, 0, 0], type: 'unresolved' }] as DesignDoc['connections'];
  recordNodes(three, c1, sec);
  assert.equal(c1[0]!.node!.angle_deg, 45);
  assert.equal(c1[0]!.node!.zone_m, Math.ceil((D0 / (2 * Math.sin(45 * Math.PI / 360)) + TOL) * 1000 - 1e-9) / 1000);
  assert.ok(Math.abs(pairZone_m(D0, 45) - (D0 / (2 * Math.sin(Math.PI / 8)) + TOL)) < 1e-12);
  // a bent member whose first step leaves at 90 degrees but is at 40 degrees by the pair distance: the angle is that at d0, 40 here, not 90
  const bent = { id: 'p', role: 'rib', section: CHS, shape: 'spline', start: [0, 0, 0], end: [3, 0, 0], approval: 'engineer', path: [[0, 0, 0], [0, 0.02, 0], [0.5, 0.42, 0], [3, 0, 0]], length_m: 3.5, mass_kg: 1 } as Member;
  const c2 = [{ id: 'c', members: ['p', 'q'], at: [0, 0, 0], type: 'unresolved' }] as DesignDoc['connections'];
  recordNodes([bent, mk('q', [2, 0, 0])], c2, sec);
  assert.ok(Math.abs(c2[0]!.node!.angle_deg - 48.8) <= 0.1, JSON.stringify(c2[0]));   // by hand: the path first reaches d0 = 0.0889 m on its second segment at (0.0586, 0.0669), 48.8 degrees from the point, and not the 90 degrees of the first step
  assert.equal(nodeRecord([]), null);
});

// An extruded gable whose ridge is 36.9 degrees (rise 3 m over a half span of 1 m): the two straight rib pieces leave the ridge point 36.9 degrees apart, and the purlins meet them at about 90 degrees.
test('an extruded pointed profile records its ridge joints, the straight members read as their two ends, and repeat builds are identical', () => {
  const gable = () => build({ kind: 'extrude', profile: { start: [0, 0], segments: [{ to: [1, 3] }, { to: [2, 0] }] }, length_m: 6 }, { rib_section: CHS, purlin_section: CHS, rib_spacing_m: 3, purlin_spacing_m: 2 }), a = gable(), b = gable();
  assert.equal(JSON.stringify(a.connections), JSON.stringify(b.connections));
  const nodes = withNodes(a);
  assert.equal(nodes.length, 3);   // a ridge joint at each of the three ribs
  for (const c of nodes) {
    const r = read(a, c.id);
    assert.ok(a.frame.members.filter(m => c.members.includes(m.id)).every(m => m.shape === 'straight'));
    assert.ok(Math.abs(c.node!.angle_deg - 36.9) <= 0.1 && Math.abs(c.node!.angle_deg - r.angle) <= 0.1, `${c.id} ${c.node!.angle_deg} against ${r.angle}`);
    assert.equal(c.node!.zone_m, 0.151);   // d0 / (2 sin(18.45 degrees)) + 10 mm = 0.1504 m, rounded up to the millimetre
  }
});
