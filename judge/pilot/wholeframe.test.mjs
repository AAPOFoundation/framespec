import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { loadContext } from '../lib/api.mjs';
import { scoreDesign } from '../lib/score.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const fixtures = fileURLToPath(new URL('./wholeframe-fixtures/', import.meta.url));
const expected = JSON.parse(readFileSync(join(fixtures, 'expected.json'), 'utf8'));
const purlinRows = ['prelim-purlin-deflection', 'prelim-purlin-bending'];

// W4's public score evidence contract, fixed before the implementation:
// reading names the passing reading; whole_frame_maximum_ratio is the maximum
// over the entire frame, not the former beam's governing member. An inadmissible
// solve reports an explicit null, never a finite diagnostic or a rigid-only pass.
// All documents and oracle values are frozen; this test imports no frame solver.
for (const fixture of expected.cases) {
  test(fixture.label ?? fixture.id, async t => {
    const bytes = readFileSync(join(fixtures, fixture.file));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), fixture.sha256, 'measured document is unchanged');
    const doc = JSON.parse(bytes);
    const score = await scoreDesign(doc, loadContext({ root, data: join(root, fixture.data), profile: fixture.profile }));
    assert.deepEqual(score.rows.filter(row => row.status === 'error'), [], 'a check error is not a structural refusal');
    const row = id => {
      const found = score.rows.find(row => row.id === id);
      assert.ok(found, `${id} is reported by scoreDesign`);
      return found;
    };

    await t.test(fixture.accepted ? 'accepted' : 'refused', () => assert.equal(score.accepted, fixture.accepted));
    if (fixture.accepted && !fixture.no_whole_frame_reading) {
      await t.test('whole-frame maximum agrees with the independent SciPy oracle within 2%', () => {
        const ratio = row('prelim-purlin-deflection').evidence?.whole_frame_maximum_ratio;
        assert.ok(Number.isFinite(ratio), `score must report a finite whole-frame maximum, got ${ratio}`);
        assert.ok(Math.abs(ratio / fixture.oracle_ratio - 1) <= 0.02, `${ratio} against oracle ${fixture.oracle_ratio}`);
      });
    }
    if (fixture.accepted) {
      await t.test('fabrication total agrees with the independent measurements within 0.005', () => {
        assert.ok(Math.abs(score.total - fixture.fabrication_total) <= 0.005, `${score.total} against ${fixture.fabrication_total}`);
      });
      await t.test('passing rows name beam or whole-frame', () => {
        for (const [id, reading] of [[purlinRows[0], fixture.deflection_reading], [purlinRows[1], fixture.bending_reading]]) {
          const passed = row(id);
          assert.equal(passed.status, 'ok');
          assert.equal(passed.score, 1);
          assert.equal(passed.preliminary, true);
          assert.equal(passed.evidence?.reading, reading, `${id} names the reading that passed`);
        }
      });
    }
    if (fixture.no_whole_frame_reading) {
      await t.test('neither beam row reports a whole-frame reading', () => {
        for (const id of purlinRows) assert.equal(row(id).evidence?.whole_frame_maximum_ratio, null, `${id}: no whole-frame reading must be explicit`);
      });
    }
    if (fixture.native_rows) {
      await t.test('frame-only document keeps both native beam rows and its total', () => {
        assert.equal(doc.panels?.items?.length ?? 0, 0);
        assert.equal(score.total, fixture.native_total);
        for (const id of purlinRows) {
          assert.equal(row(id).status, 'ok');
          assert.equal(row(id).score, fixture.native_rows[id]);
          assert.equal(row(id).preliminary, true);
          assert.equal(row(id).evidence?.reading, null, 'a failing beam row is not promoted');
        }
      });
    }
    if (fixture.id === 'replacement-s23-hbox10') {
      await t.test('class-B replacement retains its refusal total', () => assert.equal(score.total, fixture.native_total));
    }
  });
}
