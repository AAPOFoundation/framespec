import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOINT_STIFFNESS_REQUIREMENT, NOTICE } from '../../core/src/model.ts';
import { CONNECTED_CROSSINGS } from '../../../judge/lib/score.mjs';
import { root, workspace } from './helpers.ts';

const ws = workspace(), formats = ['json', 'schedule', 'dxf', 'svg'];
let replies: any[];
const contents = (reply: any, name: string) => readFileSync(join(ws, reply.files.find((f: any) => f.path.endsWith('/' + name)).path), 'utf8');

before(() => {
  const { spec } = JSON.parse(readFileSync(join(root, 'judge/pilot/wholeframe-fixtures/hbox10.json'), 'utf8'));
  const calls = [['design_new', { name: 'hbox10', spec }], ['design_score', {}],
    ...formats.map(format => ['design_export', { format, out: format }])];
  const messages = calls.map(([name, args], i) => ({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name, arguments: args } }));
  const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input: messages.map(m => JSON.stringify(m)).join('\n') + '\n', encoding: 'utf8', timeout: 60000,
  });
  assert.equal(child.error, undefined); assert.equal(child.status, 0, child.stderr); assert.equal(child.stderr, '');
  const output = child.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(output.map(r => r.id), messages.map(m => m.id));
  replies = output.map(r => {
    assert.equal(r.error, undefined); assert.equal(r.result.isError, undefined, r.result.content[0].text);
    return JSON.parse(r.result.content[0].text);
  });
});

test('F1: the accepted 10x8x3 cage carries the exact joint statement in all four formats and every preview', () => {
  const names = [['design.json'], ['members.csv'], ['patterns.dxf', 'blanks.dxf', 'forming.csv'], ['plan.svg', 'elevation.svg']];
  for (const [i, reply] of replies.slice(2).entries()) {
    assert.equal(reply.accepted, 'yes'); assert.equal(reply.total, 0.9382);
    for (const name of [...names[i]!, 'preview.html']) {
      const text = contents(reply, name);
      assert.ok(text.includes(NOTICE), name);
      assert.ok(text.includes(JOINT_STIFFNESS_REQUIREMENT), name);
      if (name.endsWith('.svg')) assert.ok(text.includes(`>${JOINT_STIFFNESS_REQUIREMENT}</text>`), 'visible SVG statement');
      if (name.endsWith('.dxf')) assert.ok(text.includes(`999\n${JOINT_STIFFNESS_REQUIREMENT}\n`), 'DXF header statement');
      if (name === 'preview.html') assert.ok(text.includes(`<p class="notice">${NOTICE} ${JOINT_STIFFNESS_REQUIREMENT}`), 'visible preview statement');
    }
  }
});

test('F2: public JSON export retains the accepted whole-frame reading, ratio and joint model', () => {
  const saved = JSON.parse(contents(replies[2], 'design.json'));
  assert.deepEqual(saved.spec.surface.box_m, [10, 8, 3]);
  assert.equal(replies[1].accepted, 'yes'); assert.equal(replies[1].total, 0.9382);
  assert.equal(saved.reading['prelim-purlin-deflection'], 'whole-frame');
  assert.ok(Math.abs(saved.whole_frame_maximum_ratio['prelim-purlin-deflection'] - 0.5340823296695147) < 1e-11);
  assert.equal(saved.reading.assumption, CONNECTED_CROSSINGS);
  assert.match(saved.reading.assumption, /connected crossings.*bolted crossing joints/);
  assert.equal(saved.joint_stiffness_requirement, JOINT_STIFFNESS_REQUIREMENT);
  const stored = JSON.parse(readFileSync(join(ws, 'designs/hbox10/state.json'), 'utf8'));
  assert.equal(stored.reading, undefined); assert.equal(stored.whole_frame_maximum_ratio, undefined);
});
