import test from 'node:test';
import assert from 'node:assert/strict';
import { call, workspace } from './helpers.ts';

// fs-node2: the frame_set notes of a form-found frame carry the node line and, for a pair its records cannot clear, the clash note (a pair under 30 degrees names only changes that were built and read again: none for this kind).
const shell = { kind: 'formfind', plan: { size_m: [6, 6] }, grid: [8, 8], supports: { edges: [], corners: ['u0v0', 'u1v0', 'u0v1', 'u1v1'] }, q_ratio: [1, 1], rise_m: 2, load_kpa: 1 };
const frame = { rib_section: 'CHS88.9x4.0', rib_spacing_m: 1, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 0.75, supports: 'low' };

test('a four-corner form-found shell: the 4 degree corner pairs get the clash note naming the joint and no change, and the frame is whole', async () => {
  const ws = workspace(); await call(ws, 'design_new', { name: 's', profile: 'robotic-forming', surface: shell });
  const framed = await call(ws, 'frame_set', { design: 's', ...frame });
  const note = framed.notes.find((n: string) => n.startsWith('Member clearance:'));
  assert.match(note, /^Member clearance: (rib|purlin)-\d+ and (rib|purlin)-\d+ leave the joint at \([^)]*\) m \d+(\.\d)? degrees apart, under the 30 degrees to which a recorded node's zone reaches, so they overlap beyond the joint/, framed.notes.join(' | '));
  assert.match(note, /No change to the design was built and read again for this pair, so none is named\.$/);
  assert.ok(!/cage vertex/.test(note));
});

test('a 12 x 8 m form-found pavilion on two long edges carries the node line and no clash note', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'p', profile: 'robotic-forming', surface: { kind: 'formfind', plan: { size_m: [12, 8] }, grid: [24, 16], supports: { edges: ['v0', 'v1'], corners: ['u0v0', 'u1v0', 'u0v1', 'u1v1'] }, q_ratio: [1, 2], edge_q_ratio: 0.8, rise_m: 3, load_kpa: 0.75 } });
  const framed = await call(ws, 'frame_set', { design: 'p', rib_section: 'CHS88.9x4.0', rib_spacing_m: 1.5, purlin_section: 'SHS50x50x3.0', purlin_spacing_m: 1, supports: 'low' });
  assert.ok(framed.notes.some((n: string) => /^Frame nodes: \d+ connections where members meet at under 60 degrees, the smallest \d+(\.\d)? degrees and the largest zone 0\.\d{3} m; /.test(n)), framed.notes.join(' | '));
  assert.ok(!framed.notes.some((n: string) => n.startsWith('Member clearance:')));
});
