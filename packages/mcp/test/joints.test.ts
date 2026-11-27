import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign } from '../../../judge/lib/score.mjs';
import { registry } from '../../core/src/design.ts';
import { JOINT_STIFFNESS_REQUIREMENT } from '../../core/src/model.ts';
import type { DesignDoc } from '../../core/src/model.ts';
import { parseCsv } from '../../core/src/modules/export/format.ts';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const fixtures: { source: string; profile: string; total: number; accepted: boolean; document?: string }[] = read('./fixtures/joint-sensitive.json');
const reg = await registry();
const formats = reg.get('export').api!.formats;

test('R42/R43 corpus contains all 19 accepted entries and the retained cap in both profiles', () => {
  assert.equal(JOINT_STIFFNESS_REQUIREMENT, 'Moment-resisting joints are assumed throughout; pinned or bolted joints have not been checked; a licensed structural engineer must confirm the joint design.');
  assert.equal(fixtures.filter(row => row.accepted).length, 19);
  assert.deepEqual(fixtures.filter(row => !row.accepted).map(row => [row.source, row.profile]), [
    ['base/review7-cap10-20-SHS100.json', 'conventional-2026'],
    ['base/review7-cap10-20-SHS100.json', 'robotic-forming'],
  ]);
});

for (const row of fixtures) test(`joint requirement: ${row.source} (${row.profile})`, async () => {
  const doc: DesignDoc = read(row.document ? `./fixtures/${row.document}` : `../../../judge/fixtures/design/${row.source}`);
  const before = JSON.stringify(doc);
  const exported = JSON.parse(formats.json(doc)[0].text);
  const members = formats.schedule(doc).find((file: { name: string }) => file.name === 'members.csv');
  assert.equal(exported.joint_stiffness_requirement, JOINT_STIFFNESS_REQUIREMENT);
  const rows = parseCsv(members.text);
  assert.ok(rows[0]!.at(-1)!.startsWith(`notice: ${doc.notice}; ${JOINT_STIFFNESS_REQUIREMENT}`));
  assert.deepEqual(rows.slice(1).map(row => row.slice(0, -1)), doc.frame.members.map(m =>
    [m.id, m.role, m.section, m.shape, String(m.length_m), m.shape === 'arc' ? String(m.radius_m) : '', String(m.mass_kg)]),
  'R42 leaves every member schedule value and total unchanged');
  // R62 export notice; unchanged geometry and verdict inventory: .agent-work/MEASURE.md.
  const { joint_stiffness_requirement: _statement, interim_deflection_margin: _margin, ...unchanged } = exported;
  assert.deepEqual(unchanged, doc, 'R42 adds only the stated assumption to the exported document');
  assert.equal(JSON.stringify(doc), before, 'export does not change the source design');
  const card = await scoreDesign(exported, loadContext({ profile: row.profile }));
  assert.equal(card.total, row.total, 'the pre-R42 product total is unchanged');
  assert.equal(card.accepted, row.accepted, 'the pre-R42 acceptance is unchanged');
  if (!row.accepted) assert.equal(card.limited_by, 'prelim-purlin-deflection');
});
