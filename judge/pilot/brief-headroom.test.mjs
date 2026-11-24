import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { briefFault, headroomOf, measureBrief } from '../lib/brief.mjs';
import { loadContext } from '../lib/api.mjs';
import { scoreArchitecture } from '../lib/score.mjs';
import { compareBrief, scoreEvidence } from './brief-score.mjs';
import { perfectDocument, perfectTranscript } from './unseen-fixtures/perfect.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const brief = { use: 'room', area_m2: 12, height_max_m: 2.5 };
const task = { id: 'headroom-room', expected_brief: brief, targets: brief };

test('height limits lower only the unstated use default', () => {
  for (const use of [undefined, 'studio', 'room', 'workshop', 'other', 'pavilion', 'shelter', 'kiosk']) {
    const b = use === undefined ? {} : { use };
    const standard = ['pavilion', 'shelter', 'kiosk'].includes(use) ? 2.1 : 2.4;
    assert.equal(headroomOf(b), standard);
    assert.equal(headroomOf({ ...b, height_max_m: 4 }), standard);
    assert.equal(headroomOf({ ...b, height_max_m: 2.5 }), Math.min(standard, 2.2));
    assert.equal(briefFault({ ...b, height_max_m: 2.5 }), null);
  }
});

test('a stated headroom cannot be lowered to fit a ceiling', async () => {
  const stated = { ...brief, headroom_m: 2.4 };
  assert.equal(headroomOf(stated), 2.4);
  assert.equal(briefFault(stated), 'brief.height_max_m');
  const doc = await perfectDocument(task);
  // Seed a product that rewrites the stated requirement to the derived default.
  assert.equal(compareBrief({ ...stated, headroom_m: 2.2 }, stated).ok, false);
  const score = await scoreEvidence({ doc, transcript: perfectTranscript(task), exported: true },
    { ...task, expected_brief: stated, targets: stated }, { root });
  assert.equal(score.accepted, false);
});

test('a ceiling that would derive headroom below 1.8 m is refused', async () => {
  assert.equal(briefFault({ ...brief, height_max_m: 2.1 }), null);
  assert.equal(headroomOf({ ...brief, height_max_m: 2.1 }), 1.8);
  const low = { ...brief, height_max_m: 2.0 };
  assert.ok(headroomOf(low) >= 1.8);
  assert.equal(briefFault(low), 'brief.height_max_m');
  assert.equal(briefFault({ ...low, headroom_m: 1.7 }), 'brief.headroom_m');
  const doc = await perfectDocument(task);
  const score = await scoreArchitecture({ ...doc, brief: low }, loadContext({ root, profile: doc.profile }));
  assert.equal(score.accepted, false);
  assert.equal(score.rows.find(row => row.id === 'brief-headroom').evidence.fault, 'brief.height_max_m');
});

test('a U38-like room at 2.5 m is accepted and architecture evidence reports derived 2.2 m', async () => {
  assert.equal(briefFault(brief), null);
  assert.equal(headroomOf(brief), 2.2);
  // Follow the pilot export path, retaining only stated fields in the stored brief.
  const doc = JSON.parse(JSON.stringify(await perfectDocument(task)));
  assert.deepEqual(doc.brief, brief);
  assert.equal(measureBrief(doc).headroom_m, 2.2);
  assert.ok(Math.abs(doc.brief_measured.usable_m2 - 12) < 0.01);
  const score = await scoreEvidence({ doc, transcript: perfectTranscript(task), exported: true }, task, { root });
  assert.equal(score.accepted, true, JSON.stringify(score.reasons));
  for (const id of ['brief-headroom', 'brief-floor-area']) {
    const row = score.architecture.rows.find(row => row.id === id);
    assert.equal(row.status, 'ok');
    assert.equal(row.evidence.headroom_m, 2.2, `${id} must disclose the derived headroom`);
  }
});
