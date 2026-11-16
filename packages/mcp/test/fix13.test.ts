import test from 'node:test';
import assert from 'node:assert/strict';
import { call, document, jobsFile, root, workspace } from './helpers.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import { CALL_LIMIT_S, callSeconds, ESTIMATE_MARGIN, netOf, overBudget, tenths } from '../../core/src/budget.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign } from '../../../judge/lib/score.mjs';

// Repairs from review s11 (fs-fix13): outer-fibre strain over the whole panel, the call budget, the report's bounds, the steep refusal.
const sheet = 'AL5005-3.0-1500x3000';
const refusal = async (promise: Promise<unknown>) => { try { await promise; } catch (error) { return (error as Error).message; } assert.fail('expected a refusal'); };
// CPU seconds of this process, which parallel test files do not inflate the way wall time is (as pilot-fix8.test.ts reads it).
async function timed<T>(promise: () => Promise<T>) { const before = process.cpuUsage(), result = await promise(), used = process.cpuUsage(before); return { result, cpu_s: (used.user + used.system) / 1e6 }; }

/**
 * Outer-fibre strain of a double panel: membrane |K|max min(r^2 / 6, A(y1, g1), A(y2, g2)) (fs-judge16 revision 2; fs-fix14 repair 1) plus bending s kappa_max / 2, from the
 * principal curvatures of the design surface by finite differences (first and second fundamental forms), independent of the product's own reading. K is read
 * at the 17 x 17 lattice of the panel's uv and on every interior knot line crossing it; kappa_max at the lattice; r and y from the lattice's points
 * S(u0 + (u1 - u0) a / 16, v0 + (v1 - v0) b / 16) (r the greatest distance from the middle point, y1 and y2 the longest polylines from a middle line to a border, g1 and g2 the middle lines' geodesic curvatures).
 */
async function outerFibre(doc: any, p: any, s = 0.003): Promise<number> {
  const api = (await registry()).get('surface').api!, S = api.normalise(doc.surface), at = (u: number, v: number) => api.point(S, u, v);
  const [u0, v0, u1, v1] = p.uv as number[], rows = S.control.length, cols = S.control[0].length;
  const knots = (count: number, a: number, b: number) => Array.from({ length: Math.max(0, count - 4) }, (_, k) => (k + 1) / (count - 3)).filter(k => k > a + 1e-9 && k < b - 1e-9);
  const uni = (a: number, b: number) => Array.from({ length: 17 }, (_, i) => a + (b - a) * i / 16);
  const us = [...uni(u0!, u1!), ...knots(rows, u0!, u1!)], vs = [...uni(v0!, v1!), ...knots(cols, v0!, v1!)];
  let K = 0, kmax = 0;
  us.forEach((u, i) => vs.forEach((v, j) => {
    const h = 1e-3, c = Math.min(Math.max(u, h), 1 - h), d = Math.min(Math.max(v, h), 1 - h), P = at(c, d);
    const D1 = (a: number[], b: number[]) => a.map((x, k) => (x - b[k]!) / (2 * h)), D2 = (a: number[], b: number[]) => a.map((x, k) => (x - 2 * P[k]! + b[k]!) / (h * h));
    const su = D1(at(c + h, d), at(c - h, d)), sv = D1(at(c, d + h), at(c, d - h)), suu = D2(at(c + h, d), at(c - h, d)), svv = D2(at(c, d + h), at(c, d - h));
    const pp = at(c + h, d + h), pm = at(c + h, d - h), mp = at(c - h, d + h), mm = at(c - h, d - h), suv = pp.map((x, k) => (x - pm[k]! - mp[k]! + mm[k]!) / (4 * h * h));
    const dot = (a: number[], b: number[]) => a.reduce((t, x, k) => t + x * b[k]!, 0), n0 = [su[1]! * sv[2]! - su[2]! * sv[1]!, su[2]! * sv[0]! - su[0]! * sv[2]!, su[0]! * sv[1]! - su[1]! * sv[0]!];
    const nn = n0.map(x => x / Math.hypot(...n0)), E = dot(su, su), F = dot(su, sv), G = dot(sv, sv), L = dot(suu, nn), M = dot(suv, nn), N = dot(svv, nn);
    const k = (L * N - M * M) / (E * G - F * F), H = (E * N - 2 * F * M + G * L) / (2 * (E * G - F * F)), root = Math.sqrt(Math.max(0, H * H - k));
    K = Math.max(K, Math.abs(k));
    if (i < 17 && j < 17) kmax = Math.max(kmax, Math.abs(H + root), Math.abs(H - root));
  }));
  const X = Array.from({ length: 17 }, (_, a) => Array.from({ length: 17 }, (_, b) => at(u0! + (u1! - u0!) * a / 16, v0! + (v1! - v0!) * b / 16)));
  const dist = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - b[i]!)), mid = X[8]![8]!;
  const sub = (a: number[], b: number[]) => a.map((x, i) => x - b[i]!), unit = (a: number[]) => a.map(x => x / Math.hypot(...a));
  const cross = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!], dotp = (a: number[], b: number[]) => a.reduce((t, x, i) => t + x * b[i]!, 0);
  let r = 0, y1 = 0, y2 = 0, g1 = 0, g2 = 0;
  for (const row of X) for (const x of row) r = Math.max(r, dist(x, mid));
  const reach = (pt: (k: number) => number[]) => { let lo = 0, hi = 0; for (let k = 0; k < 8; k++) lo += dist(pt(k + 1), pt(k)); for (let k = 8; k < 16; k++) hi += dist(pt(k + 1), pt(k)); return Math.max(lo, hi); };
  for (let m = 0; m <= 16; m++) { y1 = Math.max(y1, reach(k => X[k]![m]!)); y2 = Math.max(y2, reach(k => X[m]![k]!)); }
  // Geodesic curvature of a middle line (fs-judge16 revision 2): points four lattice steps either side, the component of the chord curvature along N x T.
  const geodesic = (line: (q: number) => number[], normal: (q: number) => number[]) => {
    let g = 0;
    for (let q = 4; q <= 12; q++) {
      const p0 = line(q - 4), p1 = line(q), p2 = line(q + 4), l1 = dist(p1, p0), l2 = dist(p2, p1);
      const k = sub(sub(p2, p1).map(x => x / l2), sub(p1, p0).map(x => x / l1)).map(x => 2 * x / (l1 + l2));
      g = Math.max(g, Math.abs(dotp(k, cross(normal(q), unit(sub(p2, p0))))));
    }
    return g;
  };
  g1 = geodesic(q => X[8]![q]!, q => unit(cross(sub(X[9]![q]!, X[7]![q]!), sub(X[8]![q + 1]!, X[8]![q - 1]!))));
  g2 = geodesic(q => X[q]![8]!, q => unit(cross(sub(X[q]![9]!, X[q]![7]!), sub(X[q + 1]![8]!, X[q - 1]![8]!))));
  const strip = (y: number, g: number) => (g * y < 1 ? y * y * (0.5 + g * y / 6) / (1 - g * y) : Infinity);
  return K * Math.min(r * r / 6, strip(y1, g1), strip(y2, g2)) + s * kmax / 2;
}
const limit = 0.002;

// The review's tight cylinder under robotic-forming with a purlin spacing that puts a panel border on the ridge (s11 case tc-rob-p0.4).
const ridge = [0, 0.55, 1, 1.15, 1, 0.55, 0], sag = [0, 0.021213203435596423, 0.03, 0.021213203435596423, 0];
const tight = { kind: 'patch', control: [-3, -1.5, 0, 1.5, 3].map((x, i) => [-1.2, -0.9, -0.45, 0, 0.45, 0.9, 1.2].map((y, j) => [x, y, ridge[j]! + sag[i]!])) };
const pavilion = { kind: 'formfind', plan: { size_m: [12, 8] }, grid: [25, 17], supports: { edges: ['v0', 'v1'], corners: [] }, q_ratio: [1, 1.5], rise_m: 2.5, load_kpa: 0.5 };
const formfind = (edges: string[]) => ({ kind: 'formfind', plan: { size_m: [6, 6] }, grid: [8, 8], supports: { edges, corners: [] }, q_ratio: [1, 1], edge_q_ratio: 4, rise_m: 1, load_kpa: 1 });
const chs = { rib_section: 'CHS88.9x4.0', purlin_section: 'CHS88.9x4.0' };
const cases: { name: string; surface: any; frame: object; panels: object }[] = [
  { name: 'tc-rob-p0.4', surface: tight, frame: { ...chs, rib_spacing_m: 1, purlin_spacing_m: 0.4 }, panels: { sheet } },
  { name: 'ff2-rob', surface: formfind(['u0', 'u1']), frame: { ...chs, rib_spacing_m: 1.2, purlin_spacing_m: 1.2 }, panels: { sheet } },
  { name: 'ff4-rob', surface: formfind(['u0', 'u1', 'v0', 'v1']), frame: { ...chs, rib_spacing_m: 1.2, purlin_spacing_m: 1.2 }, panels: { sheet } },
  { name: 'pavilion-corners', surface: pavilion, frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 2, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.5, supports: 'low' },
    panels: { sheet: 'AL5005-3.0-1200x2400', joint_m: 0.01, max_width_m: 0.5, max_length_m: 2.4 } },
];
for (const c of cases) {
  test(`${c.name}: no double panel is recorded cold-bent beyond the strain limit, membrane plus bending, over the whole panel`, async () => {
    const ws = workspace();
    await call(ws, 'design_new', { name: 'f13', profile: 'robotic-forming', surface: c.surface });
    await call(ws, 'frame_set', c.frame);
    const made = await call(ws, 'panels_set', c.panels), doc = await document(ws);
    const cold = doc.panels.items.filter((p: any) => p.kind === 'double' && p.process === 'cold-bent');
    assert.ok(cold.length > 0 && doc.panels.items.some((p: any) => p.process === 'robotic'), `${cold.length} cold-bent, the rest robotic`);
    for (const p of cold) { const strain = await outerFibre(doc, p); assert.ok(strain <= limit * 1.001, `${p.id} is cold-bent at outer-fibre strain ${strain.toFixed(5)} against ${limit}`); }
    assert.equal(made.rationalised.unformable, 0);
  });
}

const free = jobsFile.jobs.find((j: any) => j.id === 'free').steps as [string, any][];
test('the rationalised report gives the bounds the rows score beside the sampled figures', async () => {
  const reg = await registry();
  for (const profile of ['robotic-forming', 'conventional-2026']) {
    const ws = workspace();
    await call(ws, 'design_new', { name: 'form', profile, surface: free[0]![1].surface });
    await call(ws, 'frame_set', free[1]![1]);
    const r = (await call(ws, 'panels_set', free[2]![1])).rationalised, doc = await document(ws);
    const card = await scoreDesign(buildDoc(doc.spec ?? doc, reg), loadContext({ root, profile })), evidence = (id: string) => card.rows.find((x: any) => x.id === id).evidence;
    assert.equal(r.worst_kink_bound_deg, evidence('kink-angle').bound_deg, profile); assert.equal(r.worst_divergence_bound_mm, evidence('divergence').bound_mm, profile);
    assert.equal(r.worst_kink_deg, evidence('kink-angle').kink_deg, profile); assert.equal(r.worst_divergence_mm, evidence('divergence').gap_mm, profile);
    assert.ok(r.worst_kink_bound_deg >= r.worst_kink_deg && r.worst_divergence_bound_mm >= r.worst_divergence_mm, JSON.stringify(r));
  }
});

// The call budget counts moulds: each costs the judge a surface-deviation bound and the seam projections of every panel on it.
const rationalNet = (w: number) => [[[-3, -3, 0, 1], [-3, -1, 1, 1], [-3, 1, 1, 1], [-3, 3, 0, 1]], [[-1, -3, 1, 1], [-1, -1, 3, w], [-1, 1, 3, w], [-1, 3, 1, 1]],
  [[1, -3, 1, 1], [1, -1, 3, w], [1, 1, 3, w], [1, 3, 1, 1]], [[3, -3, 0, 1], [3, -1, 1, 1], [3, 1, 1, 1], [3, 3, 0, 1]]];
const formNet = { controls: 8 * 8, spread: 1 };   // a form-found net is fitted as an 8 x 8 patch
// fs-fix15: the 25 x 17 pavilion is now fitted as a 10 x 10 patch, the smallest within the surface tolerance between nodes as well as at them.
const pavilionNet = { controls: 10 * 10, spread: 1 };
const patchNet = (w: number) => netOf({ kind: 'patch', control: rationalNet(w) });
// fs-fix14 (review s12 finding 2): the estimate is a fit, within ESTIMATE_MARGIN of each call timed (18 by this package, one load of about 5; 5 by review s12 with the
// check off), and refuses no call that finished inside the budget by more than that margin. Review s12's refusals of 15.4 s and 16.4 s calls are now builds.
test('the estimate reads within its stated margin of each call timed, and refuses none of the calls review s12 timed under 20 s', () => {
  const measured: [string, number, number, ReturnType<typeof netOf>, number][] = [
    ['fix14 pavilion', 332, 41, formNet, 27.2], ['fix14 pavilion', 282, 32, formNet, 22.2], ['fix14 pavilion', 234, 29, formNet, 19.0], ['fix14 pavilion', 216, 27, formNet, 17.5],
    ['fix14 pavilion', 196, 24, formNet, 15.0], ['fix14 pavilion', 176, 23, formNet, 14.6], ['fix14 robotic pavilion', 366, 0, formNet, 20.5], ['fix14 robotic pavilion', 282, 0, formNet, 15.4],
    ['fix14 robotic pavilion', 176, 0, formNet, 10.7], ['fix14 weights 12', 129, 18, patchNet(12), 36.9], ['fix14 weights 2', 100, 14, patchNet(2), 9.8], ['fix14 weights 2', 64, 12, patchNet(2), 7.8],
    ['fix14 weights 2', 52, 21, patchNet(2), 7.9], ['fix14 weights 4', 100, 17, patchNet(4), 15.5], ['fix14 weights 4', 81, 16, patchNet(4), 13.8], ['fix14 weights 4', 64, 22, patchNet(4), 15.1],
    ['fix14 weights 8', 121, 15, patchNet(8), 18.0], ['fix14 weights 8', 94, 23, patchNet(8), 24.7],
    ['s12 pavilion', 196, 24, formNet, 15.4], ['s12 pavilion', 216, 27, formNet, 16.4], ['s12 pavilion', 282, 32, formNet, 20.4], ['s12 pavilion', 332, 41, formNet, 24.4], ['s12 weights 12', 129, 18, patchNet(12), 28.5],
  ];
  for (const [what, panels, moulds, net, seconds] of measured) {
    const estimate = callSeconds('patch', panels, moulds, net), ratio = estimate / seconds;
    assert.ok(Math.abs(ratio - 1) <= ESTIMATE_MARGIN, `${what} ${panels} panels on ${moulds} moulds took ${seconds} s; estimated ${estimate.toFixed(1)} s (${ratio.toFixed(2)})`);
    if (seconds < CALL_LIMIT_S * (1 - ESTIMATE_MARGIN)) assert.ok(!overBudget(estimate), `${what}: a ${seconds} s call is not refused`);
  }
  // The s12 calls that took 15.4 s and 16.4 s are built.
  assert.ok(!overBudget(callSeconds('patch', 196, 24, formNet)) && !overBudget(callSeconds('patch', 216, 27, formNet)));
  // The figure is never the limit: an estimate that rounds to 20.0 s is not refused, and one over it prints as over it.
  assert.ok(!overBudget(20.04) && overBudget(20.06) && tenths(20.06) === '20.1');
});

const ratSteps = (profile: string, spacing: number): [string, any][] => [['design_new', { name: 'rat', profile, surface: { kind: 'patch', control: rationalNet(12) } }],
  ['frame_set', { ...chs, rib_spacing_m: spacing, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: spacing }]];
test('the rational patch whose remedy took 28.6 s is refused at once; the remedy names the weights as the cost and the profile that builds it, run first', async () => {
  const ws = workspace();
  for (const [tool, args] of ratSteps('conventional-2026', 1.2)) await call(ws, tool, args);
  const { result: message, cpu_s } = await timed(() => refusal(call(ws, 'panels_set', { sheet })));
  assert.ok(cpu_s < 10, `the refusal took ${cpu_s.toFixed(1)} s of CPU`);
  assert.match(message, /^panels_set\.max_width_m: cell u \d+ of \d+, v \d+ of \d+ \([\d.]+ x [\d.]+ m\): halved \d+ times along u, never along v, it leaves [\d.]+ mm off the surface against 5 mm; bays of 0\.75 m take \d\d\.\d s on 1\d moulds \(weights 12:1: [\d.]+ s of each\): robotic-forming forms 131 panels on 0 moulds in [\d.]+ s$/);
  assert.doesNotMatch(message, /fewer control rows|frame_set rib_spacing_m/); assert.ok(Buffer.byteLength(message) <= 300, message);
  // The remedy is true: that profile at that frame builds 131 panels on no moulds (the next test times it; 129 before fs-fix18, which splits the two bays that the judge read 5.75 mm off).
  // The panel count the old remedy would have built, at the frame it names, is refused at frame_set by the same estimate, with its terms and the remedy that builds.
  const again = workspace();
  await call(again, ratSteps('conventional-2026', 0.75)[0]![0], ratSteps('conventional-2026', 0.75)[0]![1]);
  const over = await refusal(call(again, 'frame_set', ratSteps('conventional-2026', 0.75)[1]![1]));
  assert.match(over, /^frame_set\.design: panelling this surface at these bays is estimated at \d\d\.\d s \(131 panels on 1\d moulds\) against the 20 s call budget on every sheet; .*weights 12:1 cost [\d.]+ s of each [\d.]+ s mould: robotic-forming forms 131 panels, 0 moulds \(from 1\d\), [\d.]+ s$/);
  assert.doesNotMatch(over, /fewer control rows/); assert.ok(Buffer.byteLength(over) <= 300, over);
});

test('under robotic-forming (no moulds) the same rational patch at those bays is framed, panelled inside the budget by the estimate and by its CPU time', async () => {
  const ws = workspace();
  for (const [tool, args] of ratSteps('robotic-forming', 0.75)) await call(ws, tool, args);
  const { result, cpu_s } = await timed(() => call(ws, 'panels_set', { sheet }));
  assert.equal(result.rationalised.moulds, 0); assert.equal(result.panels, 131);
  assert.ok(cpu_s < CALL_LIMIT_S && !overBudget(callSeconds('patch', 131, 0, patchNet(12))), `${cpu_s.toFixed(1)} s of CPU`);
});

test('a conventional pavilion over the budget is refused at once with the terms and a max_width_m whose estimate has been re-run; the named width builds inside the budget', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'pav', profile: 'conventional-2026', surface: pavilion });
  await call(ws, 'frame_set', cases[3]!.frame);
  const wide = { sheet: 'AL5005-3.0-1200x2400', joint_m: 0.01, max_length_m: 2.4 };
  const message = await refusal(call(ws, 'panels_set', { ...wide, max_width_m: 0.25 }));
  assert.match(message, /^panels_set\.max_width_m: estimated call time (2\d\.\d) s exceeds the 20 s budget \(3\d\d panels, \d+ moulds at 0\.\d\d s, fit within 20 %\); set max_width_m to (0\.\d+): \d+ panels \(from 3\d\d\), \d+ moulds( \(from \d+\))?, (1\d\.\d) s( \(search stopped at its 3 s limit\))?$/);
  assert.ok(Buffer.byteLength(message) <= 300, message); assert.ok(Number(/call time ([\d.]+) s/.exec(message)![1]) > CALL_LIMIT_S);
  const named = Number(/set max_width_m to ([\d.]+)/.exec(message)![1]), says = /: (\d+) panels \(from \d+\), (\d+) moulds(?: \(from \d+\))?, ([\d.]+) s(?: \(search stopped at its 3 s limit\))?$/.exec(message)!;
  const result = await call(ws, 'panels_set', { ...wide, max_width_m: named });
  assert.equal(result.status, 'frame and panels present');
  // The figures named were run, not scaled: the call builds exactly those panels and moulds, and its estimate is the one the message gives, inside the budget.
  assert.deepEqual([result.panels, result.rationalised.moulds], [Number(says[1]), Number(says[2])]);
  assert.equal(tenths(callSeconds('patch', result.panels, result.rationalised.moulds, pavilionNet)), says[3]); assert.ok(!overBudget(Number(says[3])));
});
