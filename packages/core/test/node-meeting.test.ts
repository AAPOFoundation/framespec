import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildDoc, registry } from '../src/design.ts';
import { jointPairs, nodeRecord, pathOf, recordNodes } from '../src/modules/framing/node.ts';
import { loadContext, runCheck } from '../../../judge/lib/api.mjs';
import { designChecks } from '../../../judge/lib/score.mjs';
import type { Connection, Member } from '../src/model.ts';

// fs-fix25: a node record is read where the members meet, as the judge reads it (fs-judge27), not at the connection's point, which may stand up to the 10 mm tolerance off each member. The oracle is the judge's member-clearance row (its evidence
// carries the smallest pair angle it reads, `smallest_angle_deg`, and the records it finds false); the product's reading is its own (framing/node.ts).
const root = fileURLToPath(new URL('../../../', import.meta.url)), ctx = loadContext({ root, profile: 'robotic-forming' }), SECTIONS = new Map([['CHS88.9x4.0', { od_mm: 88.9 }]]);
const row = async (doc: object) => runCheck((await designChecks()).find((c: any) => c.id === 'member-clearance'), doc, ctx);
const post = (id: string, half: number, sign: number): Member => ({ id, role: 'post', section: 'CHS88.9x4.0', shape: 'straight', start: [0, 0, 0], end: [2 * Math.cos(half), sign * 2 * Math.sin(half), 0] } as Member);

/** Two posts leaving the origin `deg` degrees apart, joined at a point `offset` m along their bisector (inside the 10 mm tolerance of each). */
async function pair(deg: number, offset: number) {
  const half = deg * Math.PI / 360, members = [post('A', half, 1), post('B', half, -1)], connections = [{ id: 'c1', members: ['A', 'B'], at: [offset, 0, 0], type: 'unresolved' } as Connection];
  recordNodes(members, connections, SECTIONS);
  const judged = await row({ frame: { members }, connections });
  return { connection: connections[0]!, judged, read: judged.evidence.smallest_angle_deg as number, pairs: jointPairs(connections[0]!, new Map(members.map(m => [m.id, { path: pathOf(m), radius_m: 0.04445 }]))) };
}

test('near 30 degrees from below: a 28 degree pair whose point stands off the bisector reads 28 (the point read 31.1), so its record is true and grants no zone', async () => {
  for (const offset of [0.0099, -0.0099, 0]) {
    const { connection, judged, read, pairs } = await pair(28, offset);
    assert.equal(read, 28, 'the judge reads the pair where it meets');
    assert.ok(Math.abs(pairs[0]!.angle_deg! - read) < 0.05, `offset ${offset}: the product reads what the judge reads`);
    assert.equal(connection.node!.angle_deg, 28); assert.equal(connection.node!.zone_m, 0.099, 'under 30 degrees no wider zone: ra + rb + tolerance');
    assert.equal(judged.evidence.false_nodes, 0, `offset ${offset}: ${judged.fix}`);
  }
});

test('near 30 degrees from above: a 31 degree pair whose point stands off the bisector reads 31 (the point read 27.6), so it is recorded with its zone and the judge accepts the joint', async () => {
  for (const offset of [0.0099, -0.0099, 0]) {
    const { connection, judged, read, pairs } = await pair(31, offset);
    assert.equal(read, 31);
    assert.ok(Math.abs(pairs[0]!.angle_deg! - read) < 0.05, `offset ${offset}`);
    assert.equal(connection.node!.angle_deg, 31);
    assert.equal(connection.node!.zone_m, Math.ceil((2 * 0.04445 / (2 * Math.sin(31 * Math.PI / 360)) + 0.01) * 1000 - 1e-9) / 1000, 'the zone of a 31 degree pair');
    assert.equal(judged.evidence.false_nodes, 0, `offset ${offset}: ${judged.fix}`); assert.equal(judged.score, 1, judged.fix);
  }
});

test('a pair whose zone the judge would break is not recorded: a member that turns parallel to its partner inside the zone leaves the connection without the zone it cannot hold', async () => {
  const half = 20 * Math.PI / 180, a = post('A', half, 1), kink = [0.09 * Math.cos(half), -0.09 * Math.sin(half), 0];
  const far = [kink[0]! + 1.5 * Math.cos(half), kink[1]! + 1.5 * Math.sin(half), 0];
  // B leaves 40 degrees from A (zone 0.139 m) and, 0.09 m out, turns to run alongside A
  const b = { id: 'B', role: 'post', section: 'CHS88.9x4.0', shape: 'spline', start: [0, 0, 0], end: far, path: [[0, 0, 0], kink, far] } as unknown as Member;
  const members = [a, b], connections = [{ id: 'c1', members: ['A', 'B'], at: [0, 0, 0], type: 'unresolved' } as Connection];
  const pairs = jointPairs(connections[0]!, new Map(members.map(m => [m.id, { path: pathOf(m), radius_m: 0.04445 }])));
  assert.ok(Math.abs(pairs[0]!.angle_deg! - 40) < 1e-9, `${pairs[0]!.angle_deg}`);
  assert.equal(pairs[0]!.broken, true);
  assert.equal(nodeRecord(pairs), null);
  recordNodes(members, connections, SECTIONS);
  assert.equal(connections[0]!.node, undefined);
  const judged = await row({ frame: { members }, connections });
  assert.equal(judged.evidence.false_nodes, 0); assert.equal(judged.evidence.zones_broken ?? 0, 0, 'no zone is recorded that the judge breaks');
  // the same pair with B running straight keeps its record
  const straight = [a, post('B', half, -1)], c2 = [{ id: 'c1', members: ['A', 'B'], at: [0, 0, 0], type: 'unresolved' } as Connection];
  recordNodes(straight, c2, SECTIONS); assert.equal(c2[0]!.node!.angle_deg, 40);
});

test('a connection with one pair whose zone breaks and one that holds keeps a record read from the pair that holds, when the judge reads it as true of the whole joint; otherwise it carries none', async () => {
  const half = 20 * Math.PI / 180, a = post('A', half, 1), kink = [0.09 * Math.cos(half), -0.09 * Math.sin(half), 0], far = [kink[0]! + 1.5 * Math.cos(half), kink[1]! + 1.5 * Math.sin(half), 0];
  const bent = { id: 'B', role: 'post', section: 'CHS88.9x4.0', shape: 'spline', start: [0, 0, 0], end: far, path: [[0, 0, 0], kink, far] } as unknown as Member;
  const third = (deg: number): Member => ({ id: 'C', role: 'post', section: 'CHS88.9x4.0', shape: 'straight', start: [0, 0, 0], end: [2 * Math.cos((20 + deg) * Math.PI / 180), 2 * Math.sin((20 + deg) * Math.PI / 180), 0] } as Member);
  // C at 40.1 degrees from A: its pair holds and its zone (0.4 mm under the broken pair's) is inside the judge's tolerance of the joint's largest, so the record stands on that pair
  for (const [deg, kept] of [[40.1, true], [48, false]] as const) {
    const members = [a, bent, third(deg)], connections = [{ id: 'c1', members: ['A', 'B', 'C'], at: [0, 0, 0], type: 'unresolved' } as Connection];
    const pairs = jointPairs(connections[0]!, new Map(members.map(m => [m.id, { path: pathOf(m), radius_m: 0.04445 }])));
    assert.deepEqual(pairs.map(p => p.broken), [true, false, false], `${deg}`);
    recordNodes(members, connections, SECTIONS);
    const judged = await row({ frame: { members }, connections });
    assert.equal(judged.evidence.false_nodes, 0, `${deg}: ${judged.fix}`);
    if (kept) { assert.equal(connections[0]!.node!.angle_deg, 40.1); assert.equal(judged.evidence.nodes, 1); }
    else assert.equal(connections[0]!.node, undefined, 'a record read from the holding pair alone would state a zone 1 mm short of the joint\'s largest');
  }
});

test('[2,2,2] cage with bottom-* and y0-0-0 removed: no record is false by the judge\'s reading, and connection-2, whose zone breaks at 29.7 degrees, carries none', async () => {
  const reg = await registry();
  for (const [rib, purlin] of [[3, 1.5], [1.5, 0.75]]) {
    const doc = buildDoc({ id: 'x', profile: 'robotic-forming', surface: { kind: 'cage', box_m: [6, 4, 3], divisions: [2, 2, 2], remove: ['bottom-*', 'y0-0-0'] }, frame: { rib_section: 'CHS88.9x4.0', purlin_section: 'CHS88.9x4.0', rib_spacing_m: rib, purlin_spacing_m: purlin } } as never, reg);
    const nodes = doc.connections.filter(c => c.node).length;
    assert.ok(nodes > 0, `rib ${rib}: the other acute joints keep their records`);
    assert.equal(doc.connections.find(c => c.id === 'connection-2')!.node, undefined, 'the zone of connection-2 does not hold');
    const judged = await row(doc);
    assert.equal(judged.evidence.nodes, nodes); assert.equal(judged.evidence.false_nodes, 0, judged.fix); assert.equal(judged.evidence.zones_broken ?? 0, 0, 'no zone is recorded that the judge breaks');
  }
});
