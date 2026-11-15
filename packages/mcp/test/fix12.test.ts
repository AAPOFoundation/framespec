import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call, document, jobsFile, root, workspace } from './helpers.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign } from '../../../judge/lib/score.mjs';

// Repairs from review s10 (fs-fix12): cold-bent bending strain, the report that agrees with the score, steep-patch refusals, depot columns.
const free = jobsFile.jobs.find((j: any) => j.id === 'free').steps as [string, any][];
const sheet = 'AL5005-3.0-1500x3000';
async function freeBuild(profile: string) {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'form', profile, surface: free[0]![1].surface });
  await call(ws, 'frame_set', free[1]![1]);
  return { ws, result: await call(ws, 'panels_set', free[2]![1]) };
}

// A 6 m patch whose cross-section is a ridge about 0.6 m in radius with a 30 mm sag along it (review s10 case tightcyl-rob).
const ridge = [0, 0.55, 1, 1.15, 1, 0.55, 0], sag = [0, 0.021213203435596423, 0.03, 0.021213203435596423, 0];
const tight = { kind: 'patch', control: [-3, -1.5, 0, 1.5, 3].map((x, i) => [-1.2, -0.9, -0.45, 0, 0.45, 0.9, 1.2].map((y, j) => [x, y, ridge[j]! + sag[i]!])) };

test('a cold-bent double panel is held to bending strain s kappa / 2: no panel of the tight ridge is recorded cold-bent below R 0.75 m on 3 mm sheet', async () => {
  const ws = workspace(), steps: [string, any][] = [['design_new', { name: 'tc', profile: 'robotic-forming', surface: tight }],
    ['frame_set', { rib_section: 'CHS88.9x4.0', rib_spacing_m: 1, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 0.6 }], ['panels_set', { sheet }]];
  let last: any;
  for (const [tool, args] of steps) last = await call(ws, tool, args);
  const doc = await document(ws), cold = doc.panels.items.filter((p: any) => p.kind === 'double' && p.process === 'cold-bent');
  assert.ok(doc.panels.items.some((p: any) => p.process === 'robotic'), 'the tight panels are robotic');
  assert.ok(cold.length > 0, 'the gentle panels stay cold-bent');
  const reg = await registry(), api = reg.get('surface').api!, S = reg.get('surface').api!.normalise(doc.surface), at = (u: number, v: number) => api.point(S, u, v);
  // The largest principal curvature of the design surface by finite differences (first and second fundamental forms), independent of the product's grid fit.
  const kmax = (u: number, v: number) => {
    const h = 1e-3, c = Math.min(Math.max(u, h), 1 - h), d = Math.min(Math.max(v, h), 1 - h), P = at(c, d);
    const D1 = (a: number[], b: number[]) => a.map((x, i) => (x - b[i]!) / (2 * h)), D2 = (a: number[], b: number[]) => a.map((x, i) => (x - 2 * P[i]! + b[i]!) / (h * h));
    const su = D1(at(c + h, d), at(c - h, d)), sv = D1(at(c, d + h), at(c, d - h)), suu = D2(at(c + h, d), at(c - h, d)), svv = D2(at(c, d + h), at(c, d - h));
    const pp = at(c + h, d + h), pm = at(c + h, d - h), mp = at(c - h, d + h), mm = at(c - h, d - h), suv = pp.map((x, i) => (x - pm[i]! - mp[i]! + mm[i]!) / (4 * h * h));
    const dot = (a: number[], b: number[]) => a.reduce((n, x, i) => n + x * b[i]!, 0), n0 = [su[1]! * sv[2]! - su[2]! * sv[1]!, su[2]! * sv[0]! - su[0]! * sv[2]!, su[0]! * sv[1]! - su[1]! * sv[0]!];
    const n = n0.map(x => x / Math.hypot(...n0)), E = dot(su, su), F = dot(su, sv), G = dot(sv, sv), L = dot(suu, n), M = dot(suv, n), N = dot(svv, n);
    const K = (L * N - M * M) / (E * G - F * F), H = (E * N - 2 * F * M + G * L) / (2 * (E * G - F * F)), root = Math.sqrt(Math.max(0, H * H - K));
    return Math.max(Math.abs(H + root), Math.abs(H - root));
  };
  for (const p of cold) {
    const [u0, v0, u1, v1] = p.uv as number[];
    let k = 0;
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) k = Math.max(k, kmax(u0! + (u1! - u0!) * i / 8, v0! + (v1! - v0!) * j / 8));
    assert.ok(1 / k >= 0.75, `${p.id} is cold-bent at R ${(1 / k).toFixed(3)} m`);
  }
  assert.equal(last.rationalised.unformable, 0);
});

test('the rationalised report states the judge\'s kink and divergence, so it equals the score\'s evidence', async () => {
  const reg = await registry();
  for (const profile of ['robotic-forming', 'conventional-2026']) {
    const { ws, result } = await freeBuild(profile), doc = await document(ws);
    const card = await scoreDesign(buildDoc(doc.spec ?? doc, reg), loadContext({ root, profile })), evidence = (id: string) => card.rows.find((r: any) => r.id === id).evidence;
    assert.equal(result.rationalised.worst_kink_deg, evidence('kink-angle').kink_deg, profile);
    assert.equal(result.rationalised.worst_divergence_mm, evidence('divergence').gap_mm, profile);
  }
});

const steep = { kind: 'patch', size_m: [6, 6], heights_m: [[0, 4, 4, 0], [4, 9, 9, 4], [4, 9, 9, 4], [0, 4, 4, 0]] };
const frame = { rib_section: 'CHS88.9x4.0', rib_spacing_m: 1.2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 };
async function refusal(panels: object): Promise<string> {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'steep', profile: 'robotic-forming', surface: steep });
  await call(ws, 'frame_set', frame);
  try { await call(ws, 'panels_set', { sheet, ...panels }); } catch (error) { return (error as Error).message; }
  throw new Error('panels_set was expected to refuse the steep patch');
}
test('a steep patch is refused with one message that names the cell, its figures and a remedy that builds', async () => {
  // fs-fix13 (review s11 finding 6): the message states the splits the cell was given (a double-curved cell is halved along u only), and names the
  // joint only where the joint consumed the strip.
  const shape = /^panels_set\.max_width_m: cell u \d+ of \d+, v \d+ of \d+ \([\d.]+ x [\d.]+ m\): halved \d+ times along u, never along v, it leaves [\d.]+ mm off the surface against 5 mm; the [\d.]+ mm strip is (under the [\d.]+ mm joint|where the 12 halvings allowed end); /;
  const byDefault = await refusal({}), noJoint = await refusal({ joint_m: 0 }), narrow = await refusal({ max_width_m: 0.8, max_length_m: 0.8 });
  for (const text of [byDefault, noJoint, narrow]) { assert.match(text, shape); assert.doesNotMatch(text, /reduce joint_m|ruled surface/); assert.ok(Buffer.byteLength(text) <= 300, text); }
  assert.match(byDefault, /under the 10 mm joint/); assert.doesNotMatch(noJoint, /mm joint/); assert.match(noJoint, /12 halvings allowed end/);
  for (const [text, args] of [[byDefault, {}], [noJoint, { joint_m: 0 }], [narrow, { max_width_m: 0.8, max_length_m: 0.8 }]] as [string, object][]) {
    // The remedy was run before it was named: laying the frame at that spacing and calling panels_set again builds the panel count it states.
    const found = /frame_set rib_spacing_m and purlin_spacing_m to ([\d.]+) \(re-run: (\d+) panels\)/.exec(text);
    assert.ok(found, text);
    const ws = workspace();
    await call(ws, 'design_new', { name: 'steep', profile: 'robotic-forming', surface: steep });
    await call(ws, 'frame_set', { ...frame, rib_spacing_m: Number(found[1]), purlin_spacing_m: Number(found[1]) });
    const built = await call(ws, 'panels_set', { sheet, ...args });
    assert.equal(built.panels, Number(found[2]), text);
  }
});

test('the mould depot lists length as the longer of the mould\'s x and y spans and width as the shorter', async () => {
  const { ws } = await freeBuild('conventional-2026'), out = await call(ws, 'design_export', { format: 'schedule' }), doc = await document(ws);
  const rows = readFileSync(join(ws, out.files.find((f: any) => f.path.endsWith('moulds.csv')).path), 'utf8').split('\n').filter(l => /^M\d+,/.test(l)).map(l => l.split(','));
  assert.equal(rows.length, doc.panels.moulds.length);
  let swapped = 0;
  for (const row of rows) {
    const mould = doc.panels.moulds.find((m: any) => m.id === row[0]), pts = mould.shape.control.flat() as number[][], span = (k: number) => Math.max(...pts.map(q => q[k]!)) - Math.min(...pts.map(q => q[k]!));
    assert.ok(Number(row[3]) >= Number(row[4]), `${row[0]}: length ${row[3]} is not under width ${row[4]}`);
    assert.ok(Math.abs(Number(row[3]) - Math.max(span(0), span(1))) < 1e-5 && Math.abs(Number(row[4]) - Math.min(span(0), span(1))) < 1e-5);
    if (span(0) < span(1) - 1e-6) swapped++;
  }
  assert.ok(swapped > 0, 'a mould whose x span is the shorter is listed with the spans swapped');
});
