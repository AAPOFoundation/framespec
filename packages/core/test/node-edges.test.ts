import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { pairZone_m, recordNodes, jointPairs, nodeRecord } from '../src/modules/framing/node.ts';
import { loadContext, runCheck } from '../../../judge/lib/api.mjs';
import { designChecks } from '../../../judge/lib/score.mjs';
import type { Connection, Member } from '../src/model.ts';

// fs-fix23 (review s17 finding 5): the two joints at which the product wrote a record that the judge reads as false, each scored by the judge's own member-clearance row (the judge's reading of the record) and by the product's reading.
const root = fileURLToPath(new URL('../../../', import.meta.url)), ctx = loadContext({ root, profile: 'robotic-forming' }), SECTIONS = new Map([['CHS88.9x4.0', { od_mm: 88.9 }], ['SHS150x150x6.0', { b_mm: 150, d_mm: 150 }]]);
const row = async (doc: object) => runCheck((await designChecks()).find((c: any) => c.id === 'member-clearance'), doc, ctx);
const post = (id: string, half: number, sign: number, length = 2, section = 'CHS88.9x4.0'): Member => ({ id, role: 'post', section, shape: 'straight', start: [0, 0, 0], end: [length * Math.cos(half), sign * length * Math.sin(half), 0] } as Member);
const joint = (members: Member[]): Connection[] => [{ id: 'c1', members: members.map(m => m.id), at: [0, 0, 0], type: 'unresolved' } as Connection];

test('a pair laid at exactly 30 degrees is recorded with the zone of a 30 degree pair, which the judge reads as true (atan2 gives 29.999999999999993)', async () => {
  for (const deg of [30, 30.00001, 45]) {
    const members = [post('A', deg * Math.PI / 360, 1), post('B', deg * Math.PI / 360, -1)], connections = joint(members);
    const lines = recordNodes(members, connections, SECTIONS);
    assert.equal(lines.length, 1);
    const d0 = 2 * 0.04445, want = d0 / (2 * Math.sin(deg * Math.PI / 360)) + 0.01, record = connections[0]!.node!;
    assert.equal(record.angle_deg, Math.round(deg * 10) / 10);
    assert.equal(record.zone_m, Math.ceil(want * 1000 - 1e-9) / 1000, `${deg} degrees`);
    const judged = await row({ frame: { members }, connections });
    assert.equal(judged.score, 1, `${deg} degrees: ${judged.fix}`); assert.equal(judged.evidence.false_nodes, 0);
  }
  assert.ok(Math.abs(pairZone_m(0.0889, 29.999999999999993) - pairZone_m(0.0889, 30)) < 1e-12);
  assert.ok(pairZone_m(0.0889, 29.99) < pairZone_m(0.0889, 30), 'under 30 degrees by more than the roundoff the zone is today\'s radius');
});

test('a member shorter than d0 from the joint has no leaving direction, its pairs count at d0 + tolerance in the record\'s largest zone (definition 5), and the judge reads the record as true', async () => {
  for (const length of [0.1, 0.3]) {
    const a = post('A', 25 * Math.PI / 180, 1), b = post('B', 25 * Math.PI / 180, -1), stub: Member = { id: 'C', role: 'post', section: 'SHS150x150x6.0', shape: 'straight', start: [0, 0, 0], end: [0, 0, length] } as Member;
    const members = [a, b, stub], connections = joint(members);
    recordNodes(members, connections, SECTIONS);
    // d0 of the CHS and the SHS150 pair is 0.04445 + 0.106066 = 0.150516, so 0.161 with the 10 mm tolerance, whatever the stub's length (0.3 m reaches d0 and gives the pair an angle of 90 degrees)
    assert.deepEqual(connections[0]!.node, { angle_deg: 50, zone_m: 0.161 }, `stub ${length} m`);
    const judged = await row({ frame: { members }, connections });
    assert.equal(judged.score, 1, `stub ${length} m: ${judged.fix}`); assert.equal(judged.evidence.false_nodes, 0);
  }
  // the pairs: the 0.1 m stub's two have no angle and the zone d0 + tolerance; the 0.3 m stub's two have 90 degrees
  const byId = (length: number) => new Map([['A', { path: [[0, 0, 0], [2 * Math.cos(25 * Math.PI / 180), 2 * Math.sin(25 * Math.PI / 180), 0]] as never, radius_m: 0.04445 }], ['B', { path: [[0, 0, 0], [2 * Math.cos(25 * Math.PI / 180), -2 * Math.sin(25 * Math.PI / 180), 0]] as never, radius_m: 0.04445 }], ['C', { path: [[0, 0, 0], [0, 0, length]] as never, radius_m: 0.106066 }]]);
  const short = jointPairs({ members: ['A', 'B', 'C'], at: [0, 0, 0] }, byId(0.1)), long = jointPairs({ members: ['A', 'B', 'C'], at: [0, 0, 0] }, byId(0.3));
  assert.deepEqual(short.map(p => p.angle_deg === null ? null : Math.round(p.angle_deg)), [50, null, null]); assert.deepEqual(long.map(p => Math.round(p.angle_deg!)), [50, 90, 90]);
  assert.ok(Math.abs(short[1]!.zone_m - 0.160516) < 1e-6);
  assert.deepEqual(nodeRecord(short.slice(1)), null, 'pairs with no angle alone make no node');
});

test('a member that does not pass through the connection\'s point is left out of its pairs, as the judge leaves it out', async () => {
  const a = post('A', 25 * Math.PI / 180, 1), b = post('B', 25 * Math.PI / 180, -1), far: Member = { id: 'D', role: 'post', section: 'SHS150x150x6.0', shape: 'straight', start: [1, 1, 0], end: [1, 1, 0.05] } as Member;
  const members = [a, b, far], connections = joint(members);
  recordNodes(members, connections, SECTIONS);
  assert.deepEqual(connections[0]!.node, { angle_deg: 50, zone_m: 0.116 });
  assert.equal((await row({ frame: { members }, connections })).score, 1);
});
