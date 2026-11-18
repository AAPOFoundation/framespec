import test from 'node:test';
import assert from 'node:assert/strict';
import { call, document, jobsFile, workspace } from './helpers.ts';
import { clashNotes } from '../src/levers.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import { loadContext, runCheck } from '../../../judge/lib/api.mjs';
import { designChecks } from '../../../judge/lib/score.mjs';

// fs-fix20 (review s15 findings 4 and 5): a clash of two ribs at an opening's corner is named in the frame_set note and not trimmed; a form-found surface whose free edge bends too tightly is told the lever that clears it.
const FREE: [string, any][] = jobsFile.jobs.find((j: any) => j.id === 'free').steps;
const FRAME = { ...FREE[1]![1], rib_spacing_m: 3, purlin_spacing_m: 1.5 };
const GUIDE = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1], remove: ['bottom-*'] };
const SIDE = { kind: 'cage', box_m: [8, 5, 3], divisions: [4, 3, 2], remove: ['bottom-*', 'y0-1-0', 'y0-2-0'] };
const row = (card: any, id: string) => card.checks.find((c: any) => c.id === id);

test('the acute joints at an opening corner are recorded as nodes and named in the frame_set notes, the frame is left as laid out (no rib end is shortened), and the clash note is kept for what a node cannot clear', async () => {
  const ws = workspace(); await call(ws, 'design_new', { ...FREE[0]![1], name: 'side', surface: SIDE });
  const framed = await call(ws, 'frame_set', FRAME);
  assert.equal(framed.members, 238);
  const line = framed.notes.find((n: string) => n.startsWith('Cage nodes:'));
  assert.match(line, /^Cage nodes: 6 connections where members meet at under 60 degrees, the smallest 41\.3 degrees and the largest zone 0\.137 m; /, framed.notes.join(' | '));
  // pairs of 41 degrees at a recorded node are for the zone to clear (the judge reads it from fs-judge25 on), so no clash note names them; a note is for a pair under 30 degrees or one with no shared joint
  assert.equal(framed.notes.some((n: string) => n.startsWith('Member clearance:')), false, framed.notes.join(' | '));
  assert.doesNotMatch(framed.notes.join(' '), /stops? short|stop short/);
  const nodes = (await document(ws)).connections.filter((c: any) => c.node);
  assert.equal(nodes.length, 6); assert.deepEqual(nodes.filter((c: any) => c.members.includes('E21-35'))[0].node, { angle_deg: 41.3, zone_m: 0.137 });
});

test('the clash note names what a node cannot clear: a pair under 30 degrees at its cage vertex, a pair with no shared joint, a pair that overlaps beyond a zone the judge reads', async () => {
  const ws = workspace(); await call(ws, 'design_new', { ...FREE[0]![1], name: 'side', surface: SIDE }); await call(ws, 'frame_set', FRAME);
  const doc = await document(ws), card = (first: string[], extra: object = {}) => ({ rows: [{ id: 'member-clearance', score: 0, evidence: { pairs: 2, first, minimum_gap_m: -0.013, ...extra } }] });
  // 41 degrees at a recorded node: nothing to say while the judge has no zone to read, and an overlap beyond the zone once it has
  assert.deepEqual(await clashNotes(doc, card(['E20-21', 'E21-35'])), []);
  const [beyond] = await clashNotes(doc, card(['E20-21', 'E21-35'], { nodes: 6 }));
  assert.match(beyond, /^Member clearance: E20-21 and E21-35 meet at cage vertex 21 41\.\d degrees apart and still overlap beyond that joint's zone of 137 mm, 13 mm at the deepest of 2 pairs; no member is shortened/);
  // no shared joint: the alongside pair
  const [alongside] = await clashNotes(doc, card(['E0-1', 'E3-4']));
  assert.match(alongside, /^Member clearance: E0-1 and E3-4 run alongside one another with no shared joint, so no joint zone covers them and they overlap, 13 mm at the deepest of 2 pairs; /);
  assert.doesNotMatch(alongside, /SHS|RHS|box section/);
  // a member turned to leave cage vertex 21 at 20 degrees from its neighbour: under 30 degrees no zone applies
  const at = doc.connections.find((c: any) => c.members.includes('E21-35')).at, moved = structuredClone(doc), a = moved.frame.members.find((m: any) => m.id === 'E20-21'), b = moved.frame.members.find((m: any) => m.id === 'E21-35');
  const toward = (m: any) => { const far = Math.hypot(...m.start.map((x: number, i: number) => x - at[i])) < 1e-6 ? m.path[1] : m.path.at(-2); return far.map((x: number, i: number) => x - at[i]); };
  const u = toward(a), len = Math.hypot(...u), e = u.map((x: number) => x / len), w = [-e[1], e[0], 0], k = Math.PI / 9, wl = Math.hypot(...w);
  b.start = at; b.end = at.map((x: number, i: number) => x + 3 * (Math.cos(k) * e[i] + Math.sin(k) * w[i] / wl)); b.path = [b.start, b.end];
  const [acute] = await clashNotes(moved, card(['E20-21', 'E21-35']));
  assert.match(acute, /^Member clearance: E20-21 and E21-35 leave cage vertex 21 (19\.[6-9]|20(\.[0-4])?) degrees apart, under the 30 degrees to which a recorded node's zone reaches, so they overlap beyond the joint, 13 mm at the deepest of 2 pairs; no member is shortened, and member-clearance reads 0 for this frame\. /);
  assert.match(acute, /Built from the design's own inputs and read again \(frame only, no panels laid\), each of these gives a frame on which member-clearance reads 1 and no other critical row falls to 0: divisions \[4,3,2\] to \[4,3,3\] \(smallest angle of the frame [\d.]+ degrees\)/);
  assert.doesNotMatch(acute, /removing some of the faces|a smaller section|fewer divisions|SHS|box section/);
  assert.deepEqual(await clashNotes({ ...doc, surface: { kind: 'extrude' } } as never, card(['E20-21', 'E21-35'])), []);
});

test('a cage whose corners are clear carries no clearance note: the guide box keeps its 101 members and its two notes', async () => {
  const ws = workspace(); await call(ws, 'design_new', { ...FREE[0]![1], name: 'guide', surface: GUIDE });
  const framed = await call(ws, 'frame_set', FRAME);
  assert.equal(framed.members, 101);
  assert.equal(framed.notes.length, 2); assert.doesNotMatch(framed.notes.join(' '), /Member clearance/);
});

// fs-node, second pass: a pair under 30 degrees is told only the changes that were built from the design's own inputs and read again; five forms of the 6 x 4 x 3 m box, each measured at two frame spacings.
// measured: the least angle of a recorded node. fs-fix25: a joint whose zone the judge would break (the 30.4 degree joint of [3,2,1] at rib 1.5, a member comes within 27.8 degrees of its partner inside the zone, read on main) is no longer recorded, so the least record there is 37.3 degrees.
const FIVE: [string, number[], string[], number[]][] = [
  ['[3,2,1] y0-1-0', [3, 2, 1], ['bottom-*', 'y0-1-0'], [25.9, 37.3]], ['[3,2,2] y0-1-0', [3, 2, 2], ['bottom-*', 'y0-1-0'], [41.3, 38.5]], ['[4,3,2] y0-1-0', [4, 3, 2], ['bottom-*', 'y0-1-0'], [43.5, 41]],
  ['[3,2,2] y0-1-0 y0-1-1', [3, 2, 2], ['bottom-*', 'y0-1-0', 'y0-1-1'], [25.8, 24.4]], ['[2,2,1] y0-0-0', [2, 2, 1], ['bottom-*', 'y0-0-0'], [25.2, 26.9]],
];
test('the five opening forms each get the note their measurement gives, and every change a note names, applied, gives a frame on which the judge reads member-clearance as 1', async () => {
  const reg = await registry(), seen: string[] = [], ctx = loadContext({ root: new URL('../../../', import.meta.url).pathname, profile: 'robotic-forming' }), clearance = (await designChecks()).find((c: any) => c.id === 'member-clearance');
  for (const [i, [rib, purlin]] of [[3, 1.5], [1.5, 0.75]].entries()) for (const [name, divisions, remove, measured] of FIVE) {
    const spec = { id: 'x', profile: 'robotic-forming', surface: { kind: 'cage', box_m: [6, 4, 3], divisions, remove }, frame: { rib_section: 'CHS88.9x4.0', purlin_section: 'CHS88.9x4.0', rib_spacing_m: rib, purlin_spacing_m: purlin } } as any;
    const doc = buildDoc(spec, reg), nodes = doc.connections.filter(c => c.node), least = Math.min(...nodes.map(c => c.node!.angle_deg));
    assert.equal(least, measured[i], `${name} at rib ${rib}`);
    const at = nodes.find(c => c.node!.angle_deg === least)!, ids = at.members, notes: string[] = [];
    for (let x = 0; x < ids.length; x++) for (let y = x + 1; y < ids.length; y++) notes.push(...await clashNotes(doc as any, { rows: [{ id: 'member-clearance', score: 0, evidence: { pairs: 1, first: [ids[x], ids[y]], minimum_gap_m: -0.01 } }] }));
    if (least >= 30) { assert.equal(notes.length, 0, `${name} at rib ${rib}: a node clears ${least} degrees`); continue; }
    const note = notes.find(n => new RegExp(`leave cage vertex \\d+ ${least.toFixed(1).replace('.', '\\.')}\\d? degrees apart`).test(n) || / degrees apart, under the 30 degrees/.test(n));
    assert.ok(note, `${name} at rib ${rib}: ${notes.join(' | ')}`); seen.push(note);
    if (name === '[2,2,1] y0-0-0' && i === 0) {
      // (at the finer spacing of the second round the same change does clear the row, and the loop below holds it to the judge's reading)
      // review s17 finding 2: one more division along the height reads 31 degrees and no longer names a change, since a pair still overlaps beyond a joint's zone on the rebuilt frame (member-clearance reads 0 there; the judge's first pair, E0-3 and x0-0-0:s1, shares a recorded joint whose members come within 29.7 degrees, under the 30 degree least node angle)
      assert.match(note, /Each change built from the design's own inputs and read again leaves member-clearance at 0 \(one more division along z \(the height\): clears the angle \(smallest 3[01](\.\d)? degrees\); a pair overlaps beyond a joint's zone[;)].*so none is named\.$/, note);
      assert.doesNotMatch(note, /apply one in design_new/);
      const made = buildDoc({ ...spec, surface: { ...spec.surface, divisions: [2, 2, 2] } }, reg), judged = await runCheck(clearance, made, ctx);
      assert.equal(judged.score, 0, `${name} at rib ${rib}: [2,2,2] is not a remedy`); assert.equal(judged.evidence.first.length, 2);
      continue;
    }
    assert.match(note, /Built from the design's own inputs and read again \(frame only, no panels laid\), each of these gives a frame on which member-clearance reads 1 and no other critical row falls to 0: /, note);
    const named = [...note.matchAll(/(?:divisions (\[[\d,]+\]) to (\[[\d,]+\])|remove (\[[^\]]*\]) in place of \[[^\]]*\]) \(smallest angle of the frame ([\d.]+) degrees\)/g)];
    assert.ok(named.length >= 1, note);
    for (const [, from, to, left, said] of named) {
      const changed = to ? { divisions: JSON.parse(to) } : { remove: JSON.parse(left!) };
      const made = buildDoc({ ...spec, surface: { ...spec.surface, ...changed } }, reg), least2 = Math.min(60, ...made.connections.filter(c => c.node).map(c => c.node!.angle_deg));
      assert.ok(least2 >= 30 && Math.abs(least2 - Number(said)) < 0.05, `${name} at rib ${rib}: ${to ?? left} reads ${least2}, the note says ${said}`);
      const judged = await runCheck(clearance, made, ctx);
      assert.equal(judged.score, 1, `${name} at rib ${rib}: ${to ?? left} is named and the judge reads member-clearance ${judged.score}: ${judged.fix}`);
    }
  }
  assert.equal(seen.length, 5, 'five of the ten cases are under 30 degrees');
  const head = /^Member clearance: \S+ and \S+ leave (?:cage vertex \d+|the joint at \([^)]*\) m) 25\.9 degrees apart, under the 30 degrees to which a recorded node's zone reaches, so they overlap beyond the joint, 10 mm at the deepest of 1 pair; /;
  assert.match(seen[0]!, head);
  assert.match(seen[0]!, /no member is shortened, and member-clearance reads 0 for this frame\. Built from the design's own inputs and read again \(frame only, no panels laid\), each of these gives a frame on which member-clearance reads 1 and no other critical row falls to 0: /);
  assert.match(seen[0]!, /divisions \[3,2,1\] to \[3,2,2\] \(smallest angle of the frame 41\.3 degrees\); divisions \[3,2,1\] to \[3,3,1\] \(smallest angle of the frame 33\.4 degrees\); apply one in design_new \(replace true\), then frame_set again\.$/);
  assert.doesNotMatch(seen.join(' '), /removing some of the faces/);
});

// A form-found net on two supported edges whose free edges v0 and v1 sag, below the bar for other rows as well (a 12 x 10 m net, rise 3 m, edge_q_ratio 0.8: the sagging free edge bends a panel to 0.28 m).
const NET = (edge_q_ratio: number) => ({ kind: 'formfind', plan: { size_m: [12, 10] }, grid: [12, 10], supports: { edges: ['u0', 'u1'], corners: [] }, q_ratio: [1, 1], edge_q_ratio, rise_m: 3, load_kpa: 1 });
const NET_FRAME = { rib_section: 'CHS88.9x4.0', rib_spacing_m: 1, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1 };

// The pilot-1 pavilion of pilot-fix8.test.ts (12 x 8 m on edges v0 and v1) with its free edges at edge_q_ratio 0.8: the bend radius of a panel on the free edge u1 limits the total, and the three lowest rows are others.
const PAVILION = (edge_q_ratio: number) => ({ profile: 'robotic-forming', surface: { kind: 'formfind', plan: { size_m: [12, 8] }, grid: [9, 7], supports: { edges: ['v0', 'v1'], corners: [] }, q_ratio: [1, 1.5], edge_q_ratio, rise_m: 2.5, load_kpa: 0.5 },
  frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 2, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.5, supports: 'low' }, panels: { sheet: 'AL5005-3.0-1200x2400', joint_m: 0.01, max_length_m: 2.4, max_width_m: 0.8 } });

test('the row that limits a form-found design is in the reply of the call that built it, with the lever that was re-run, though three other rows score lower', async () => {
  const ws = workspace(), made = await call(ws, 'design_new', { name: 'pavilion', spec: PAVILION(0.8) });
  assert.equal(made.score.limited_by, 'panel-bend-radius');
  const bend = made.score.worst.find((w: any) => w.id === 'panel-bend-radius');
  assert.ok(bend, JSON.stringify(made.score.worst));
  assert.doesNotMatch(bend.fix, /crown ring/); assert.ok(Buffer.byteLength(bend.fix) <= 300, bend.fix);
  assert.equal(row(await call(ws, 'design_score', {}), 'panel-bend-radius').fix, bend.fix, 'design_score names the same lever');
  const named = /along the free edge u1, a curve of the surface itself: raise edge_q_ratio from 0\.8 to ([\d.]+) in design_new \(replace true\), then frame_set and panels_set \(re-run: panel-bend-radius clears, \d+ panels\)/.exec(bend.fix);
  assert.ok(named, bend.fix);
  const fixed = await call(workspace(), 'design_new', { name: 'pavilion', spec: PAVILION(Number(named![1])) });
  assert.notEqual(fixed.score.limited_by, 'panel-bend-radius'); assert.ok(fixed.score.total > made.score.total, `${fixed.score.total} against ${made.score.total}`);
});

test('design_new, frame_set and panels_set offer design_export only to a design that is accepted', async () => {
  const ws = workspace();
  const made = await call(ws, 'design_new', { name: 'guide', spec: { profile: 'robotic-forming', surface: GUIDE, frame: FRAME, panels: { joint_m: 0.01, ...FREE[2]![1] } } });
  assert.equal(made.score.accepted, 'yes'); assert.equal(made.next, 'design_export');
  const below = await call(workspace(), 'design_new', { name: 'net', spec: { profile: 'robotic-forming', surface: NET(0.8), frame: NET_FRAME, panels: { joint_m: 0.01, sheet: 'AL5005-3.0-1500x3000' } } });
  assert.equal(below.score.accepted, 'no'); assert.equal(below.next, 'design_score');
});

// The second live pilot (12 x 8 m on edges v0 and v1, grid 24 x 16, rise 2.2 m, 1.5 kPa) framed with supports perimeter: every rib and purlin is then a supported line, no purlin rests on a rib, and purlin-2 spans 11.13 m.
const SHELL = { kind: 'formfind', plan: { size_m: [12, 8] }, grid: [24, 16], supports: { edges: ['v0', 'v1'], corners: ['u0v0', 'u1v0', 'u0v1', 'u1v1'] }, q_ratio: [1, 2.5], edge_q_ratio: 2, rise_m: 2.2, load_kpa: 1.5 };
const SHELL_FRAME = (supports: string) => ({ rib_section: 'CHS88.9x4.0', rib_spacing_m: 1.5, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1, supports });

test('a purlin that deflects because supports perimeter holds every line at its ends is told supports low, re-run, and the named frame clears the row', async () => {
  const ws = workspace(), spec = { profile: 'robotic-forming', surface: SHELL, frame: SHELL_FRAME('perimeter'), panels: { joint_m: 0.01, sheet: 'AL5005-3.0-1500x3000' } };
  const made = await call(ws, 'design_new', { name: 'shell', spec });
  const deflection = made.score.worst.find((w: any) => w.id === 'prelim-purlin-deflection');
  assert.ok(deflection, JSON.stringify(made.score.worst)); assert.equal(made.score.accepted, 'no'); assert.equal(made.next, 'design_score');
  assert.match(deflection.fix, /^purlin-\d+ deflects \d+ mm against \d+ mm \(preliminary\) over a span of [\d.]+ m: supports perimeter holds every rib and purlin at its ends, so no purlin rests on a rib; frame_set supports low \(re-run: prelim-purlin-deflection clears\); keep perimeter only where the free edges are physically supported$/, deflection.fix);
  assert.equal(row(await call(ws, 'design_score', {}), 'prelim-purlin-deflection').fix, deflection.fix, 'design_score names the same lever');
  const fixed = await call(workspace(), 'design_new', { name: 'shell', spec: { ...spec, frame: SHELL_FRAME('low') } });
  assert.equal(fixed.score.accepted, 'yes'); assert.equal(fixed.next, 'design_export');
  assert.ok(!fixed.score.worst.some((w: any) => w.id === 'prelim-purlin-deflection'), 'the row clears');
  assert.ok(fixed.score.total > made.score.total + 0.2, `${fixed.score.total} against ${made.score.total}`);
});
