import test from 'node:test';
import assert from 'node:assert/strict';
import { call, workspace } from './helpers.ts';
import { clashNotes, readCandidate, said } from '../src/levers.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import { context } from '../src/context.ts';
import { designChecks } from '../../../judge/lib/score.mjs';
import { runCheck } from '../../../judge/lib/api.mjs';

// fs-fix23 (review s17 findings 2 and 3): a change is named for a member-clearance clash only when the judge reads the row as 1 on the rebuilt frame and no other critical row falls to 0 because of it, and the search runs for every
// kind of first pair on a cage with removed faces. The pavilion layouts are the review's table, each named change applied over the tools, rebuilt, panelled and scored again.
const FRAME = { rib_section: 'CHS88.9x4.0', rib_spacing_m: 3, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.5 };
const SHEET = { sheet: 'AL5005-3.0-1500x3000' };
const box = (divisions: number[], remove: string[]) => ({ kind: 'cage', box_m: [6, 4, 3], divisions, remove });
const row = (card: any, id: string) => card.checks.find((c: any) => c.id === id);
const clearanceNote = (framed: any) => framed.notes.find((n: string) => n.startsWith('Member clearance:')) as string;
/** The changes a note names: the divisions it moves to, with the smallest angle it quotes. */
const named = (note: string) => [...note.matchAll(/divisions (\[[\d,]+\]) to (\[[\d,]+\]) \(smallest angle of the frame ([\d.]+) degrees\)/g)].map(m => ({ from: JSON.parse(m[1]!), to: JSON.parse(m[2]!), min: Number(m[3]) }));

/** The change applied over the tools as an agent would (design_new with the same name and the new divisions, frame_set, panels_set): the reply of panels_set, and the card when `card` is asked for. */
async function applied(layout: ReturnType<typeof box>, to: number[], card = false) {
  const ws = workspace(); await call(ws, 'design_new', { name: 'p', profile: 'robotic-forming', surface: { ...layout, divisions: to } });
  await call(ws, 'frame_set', FRAME); const panelled = await call(ws, 'panels_set', SHEET);
  return { ...panelled, ...(card ? { card: await call(ws, 'design_score', {}) } : {}) };
}

test('the pilot pavilion with one wall cell removed (div 3-2-1, first pair alongside) names the division that clears it, and that change, applied and panelled, is accepted at 0.971', async () => {
  const ws = workspace(); await call(ws, 'design_new', { name: 'p', profile: 'robotic-forming', surface: box([3, 2, 1], ['bottom-*', 'y0-1-0']) });
  const framed = await call(ws, 'frame_set', FRAME), note = clearanceNote(framed);
  assert.match(note, /^Member clearance: \S+ and \S+ run alongside one another with no shared joint, so no joint zone covers them and they overlap, \d+ mm at the deepest of \d+ pairs; no member is shortened, and member-clearance reads 0 for this frame\. /, note);
  assert.match(note, /Built from the design's own inputs and read again \(frame only, no panels laid\), each of these gives a frame on which member-clearance reads 1 and no other critical row falls to 0: /, note);
  assert.match(note, /divisions \[3,2,1\] to \[3,2,2\] \(smallest angle of the frame 41\.3 degrees\); divisions \[3,2,1\] to \[3,3,1\] \(smallest angle of the frame 33\.4 degrees\); apply one in design_new \(replace true\), then frame_set again\.$/, note);
  const [change] = named(note); assert.deepEqual(change!.to, [3, 2, 2]);
  const done = await applied(box([3, 2, 1], ['bottom-*', 'y0-1-0']), change!.to, true);
  assert.equal(done.score.accepted, 'yes'); assert.ok(Math.abs(done.score.total - 0.971) < 0.0006, `${done.score.total}`);
  assert.equal(row(done.card, 'member-clearance').score, 1);
});

test('the pavilion with two wall cells removed over two height divisions (first pair alongside, full-height opening) names a third height division, which, applied, is accepted at 0.9747', async () => {
  const ws = workspace(); await call(ws, 'design_new', { name: 'p', profile: 'robotic-forming', surface: box([3, 2, 2], ['bottom-*', 'y0-1-0', 'y0-1-1']) });
  const framed = await call(ws, 'frame_set', FRAME), note = clearanceNote(framed);
  assert.match(note, /^Member clearance: \S+ and \S+ run alongside one another with no shared joint/, note);
  const [change] = named(note); assert.deepEqual(change!.to, [3, 2, 3], note);
  const done = await applied(box([3, 2, 2], ['bottom-*', 'y0-1-0', 'y0-1-1']), change!.to, true);
  assert.equal(done.score.accepted, 'yes'); assert.ok(Math.abs(done.score.total - 0.9747) < 0.0006, `${done.score.total}`);
  assert.equal(row(done.card, 'member-clearance').score, 1);
  // and the layout the review found by hand (one wall cell over two height divisions, a 1.44 m entrance) is clear to begin with
  const ws2 = workspace(); await call(ws2, 'design_new', { name: 'p', profile: 'robotic-forming', surface: box([3, 2, 2], ['bottom-*', 'y0-1-0']) });
  assert.equal(clearanceNote(await call(ws2, 'frame_set', FRAME)), undefined);
});

test('a one-division change that clears the angle but leaves a pair overlapping beyond a joint zone is not named; the note says what remains, and the judge reads the applied change as still failing (review s17 finding 2)', async () => {
  const layout = box([2, 2, 1], ['bottom-*', 'y0-0-0']), ws = workspace(); await call(ws, 'design_new', { name: 'p', profile: 'robotic-forming', surface: layout });
  const framed = await call(ws, 'frame_set', FRAME), note = clearanceNote(framed);
  // the first pair of the row on this frame is at 30.7 degrees at a recorded node, so it overlaps beyond the zone: a kind of first pair that finding 3 now searches for too
  assert.match(note, /^Member clearance: \S+ and \S+ meet at (cage vertex \d+|the joint at \([^)]*\) m) 30\.\d degrees apart and still overlap beyond that joint's zone of \d+ mm/, note);
  assert.match(note, /Each change built from the design's own inputs and read again leaves member-clearance at 0 \(one more division along z \(the height\): clears the angle \(smallest 31 degrees\); a pair overlaps beyond a joint's zone[;)].*so none is named\.$/, note);
  assert.deepEqual(named(note), []); assert.doesNotMatch(note, /apply one in design_new/);
  const done = await applied(layout, [2, 2, 2], true);
  assert.equal(row(done.card, 'member-clearance').score, 0, 'the change the old note named is not a remedy'); assert.equal(done.score.accepted, 'no');
});

test('a candidate is charged for another critical row it drops to 0 and not for one that was already 0', async () => {
  const reg = await registry(), ctx = context('robotic-forming'), checks = await designChecks();
  const made = buildDoc({ id: 'x', profile: 'robotic-forming', surface: box([3, 2, 2], ['bottom-*', 'y0-1-0']), frame: FRAME } as never, reg);
  const critical = new Set<string>(ctx.thresholds.suites.design.critical.filter((id: string) => !(ctx.profile.not_critical ?? []).includes(id))), before = new Map<string, number | null>();
  for (const check of checks) { const r = await runCheck(check, made, ctx); before.set(check.id, r.status === 'ok' ? r.score : null); }
  const was = async (id: string) => before.get(id) ?? null;
  assert.deepEqual(await readCandidate(made, 41.3, ctx, critical, was), { clears: true, remains: null });
  // every member's approval flag removed: approval-flagged (critical) reads 0 on the candidate where it read 1
  const unflagged = structuredClone(made); for (const m of unflagged.frame.members) delete (m as { approval?: string }).approval;
  assert.deepEqual(await readCandidate(unflagged, 41.3, ctx, critical, was), { clears: false, remains: 'member-clearance reads 1 and approval-flagged falls to 0' });
  assert.deepEqual(await readCandidate(unflagged, 41.3, ctx, critical, async id => id === 'approval-flagged' ? 0 : before.get(id) ?? null), { clears: true, remains: null }, 'a row that was already 0 does not fall because of the change');
});

test('a change that gives a frame with no joint under 60 degrees is said with its angle as "60 degrees or more"', () => {
  assert.equal(said({ what: 'divisions [3,2,1] to [3,2,2]', min: null }), 'divisions [3,2,1] to [3,2,2] (smallest angle of the frame 60 degrees or more)');
  assert.equal(said({ what: 'divisions [3,2,1] to [3,2,2]', min: 41.3 }), 'divisions [3,2,1] to [3,2,2] (smallest angle of the frame 41.3 degrees)');
});

test('a pair that overlaps beyond a recorded joint\'s zone on a cage with removed faces names the changes that clear the row; with nothing removed it names none', async () => {
  const reg = await registry(), spec = (remove: string[]) => ({ id: 'x', profile: 'robotic-forming', surface: { kind: 'cage', box_m: [8, 5, 3], divisions: [4, 3, 2], remove }, frame: FRAME });
  const open = buildDoc(spec(['bottom-*', 'y0-1-0', 'y0-2-0']) as never, reg), closed = buildDoc({ ...spec([]), surface: { kind: 'cage', box_m: [8, 5, 3], divisions: [4, 3, 2] } } as never, reg), card = (first: string[]) => ({ rows: [{ id: 'member-clearance', score: 0, evidence: { pairs: 2, first, minimum_gap_m: -0.013, nodes: 6 } }] });
  const [beyond] = await clashNotes(open, card(['E20-21', 'E21-35']));
  assert.match(beyond!, /still overlap beyond that joint's zone of 137 mm, 13 mm at the deepest of 2 pairs; no member is shortened, and member-clearance reads 0 for this frame\. /, beyond);
  assert.match(beyond!, /Built from the design's own inputs and read again \(frame only, no panels laid\), each of these gives a frame on which member-clearance reads 1 and no other critical row falls to 0: divisions \[4,3,2\] to \[4,3,3\] /, beyond);
  const [plain] = await clashNotes(closed, card(['E20-21', 'E21-35']));
  assert.match(plain!, /no member is shortened, and member-clearance reads 0 for this frame\. No change to the design was built and read again for this pair, so none is named\.$/, plain);
});
