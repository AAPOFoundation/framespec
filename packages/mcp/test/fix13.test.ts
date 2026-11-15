import test from 'node:test';
import assert from 'node:assert/strict';
import { call, document, jobsFile, root, workspace } from './helpers.ts';
import { buildDoc, registry } from '../../core/src/design.ts';
import { CALL_LIMIT_S, callSeconds, netOf } from '../../core/src/budget.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreDesign } from '../../../judge/lib/score.mjs';

// Repairs from review s11 (fs-fix13): outer-fibre strain over the whole panel, the call budget, the report's bounds, the steep refusal.
const sheet = 'AL5005-3.0-1500x3000';
const refusal = async (promise: Promise<unknown>) => { try { await promise; } catch (error) { return (error as Error).message; } assert.fail('expected a refusal'); };
// CPU seconds of this process, which parallel test files do not inflate the way wall time is (as pilot-fix8.test.ts reads it).
async function timed<T>(promise: () => Promise<T>) { const before = process.cpuUsage(), result = await promise(), used = process.cpuUsage(before); return { result, cpu_s: (used.user + used.system) / 1e6 }; }

/**
 * Membrane strain |K| r^2 / 6 plus bending strain s kappa_max / 2 of a double panel, from the principal curvatures of the design surface by finite
 * differences (first and second fundamental forms) at 17 x 17 points over the panel's uv, border included: independent of the product's own reading.
 */
async function outerFibre(doc: any, p: any, s = 0.003): Promise<number> {
  const api = (await registry()).get('surface').api!, S = api.normalise(doc.surface), at = (u: number, v: number) => api.point(S, u, v);
  const [u0, v0, u1, v1] = p.uv as number[], g = p.grid as number[][][], n = g.length - 1;
  const dist = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - b[i]!)), r = Math.max(dist(g[n]![n]!, g[0]![0]!), dist(g[n]![0]!, g[0]![n]!)) / 2;
  let K = 0, kmax = 0;
  for (let i = 0; i <= 16; i++) for (let j = 0; j <= 16; j++) {
    const u = u0! + (u1! - u0!) * i / 16, v = v0! + (v1! - v0!) * j / 16, h = 1e-3, c = Math.min(Math.max(u, h), 1 - h), d = Math.min(Math.max(v, h), 1 - h), P = at(c, d);
    const D1 = (a: number[], b: number[]) => a.map((x, k) => (x - b[k]!) / (2 * h)), D2 = (a: number[], b: number[]) => a.map((x, k) => (x - 2 * P[k]! + b[k]!) / (h * h));
    const su = D1(at(c + h, d), at(c - h, d)), sv = D1(at(c, d + h), at(c, d - h)), suu = D2(at(c + h, d), at(c - h, d)), svv = D2(at(c, d + h), at(c, d - h));
    const pp = at(c + h, d + h), pm = at(c + h, d - h), mp = at(c - h, d + h), mm = at(c - h, d - h), suv = pp.map((x, k) => (x - pm[k]! - mp[k]! + mm[k]!) / (4 * h * h));
    const dot = (a: number[], b: number[]) => a.reduce((t, x, k) => t + x * b[k]!, 0), n0 = [su[1]! * sv[2]! - su[2]! * sv[1]!, su[2]! * sv[0]! - su[0]! * sv[2]!, su[0]! * sv[1]! - su[1]! * sv[0]!];
    const nn = n0.map(x => x / Math.hypot(...n0)), E = dot(su, su), F = dot(su, sv), G = dot(sv, sv), L = dot(suu, nn), M = dot(suv, nn), N = dot(svv, nn);
    const k = (L * N - M * M) / (E * G - F * F), H = (E * N - 2 * F * M + G * L) / (2 * (E * G - F * F)), root = Math.sqrt(Math.max(0, H * H - k));
    K = Math.max(K, Math.abs(k)); kmax = Math.max(kmax, Math.abs(H + root), Math.abs(H - root));
  }
  return K * r * r / 6 + s * kmax / 2;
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

// The call budget now counts moulds: each costs the judge a surface-deviation bound and the seam projections of every panel on it.
const rationalNet = (w: number) => [[[-3, -3, 0, 1], [-3, -1, 1, 1], [-3, 1, 1, 1], [-3, 3, 0, 1]], [[-1, -3, 1, 1], [-1, -1, 3, w], [-1, 1, 3, w], [-1, 3, 1, 1]],
  [[1, -3, 1, 1], [1, -1, 3, w], [1, 1, 3, w], [1, 3, 1, 1]], [[3, -3, 0, 1], [3, -1, 1, 1], [3, 1, 1, 1], [3, 3, 0, 1]]];
const formNet = { controls: 8 * 8, spread: 1 };   // a form-found net is fitted as an 8 x 8 patch
test('the estimate reads at or above each call review s11 timed, and the calls this package timed', () => {
  const net12 = netOf({ kind: 'patch', control: rationalNet(12) }), net4 = netOf({ kind: 'patch', control: rationalNet(4) });
  assert.deepEqual([net12.controls, net12.spread, net4.spread], [16, 12, 4]);
  const measured: [string, number, number, ReturnType<typeof netOf>, number][] = [
    ['s11 rational patch, weights 12', 129, 16, net12, 28.9], ['s11 conventional pavilion', 332, 26, formNet, 20.1], ['s11 conventional pavilion', 366, 26, formNet, 22.2], ['s11 conventional pavilion', 282, 17, formNet, 16.3],
    ['fix13 conventional pavilion', 176, 23, formNet, 15.9], ['fix13 conventional pavilion', 216, 27, formNet, 19.8], ['fix13 conventional pavilion', 282, 32, formNet, 24.5],
    ['fix13 conventional pavilion', 332, 41, formNet, 28.7], ['fix13 conventional pavilion', 366, 40, formNet, 29.6], ['fix13 rational weights 12', 129, 18, net12, 33.1],
    ['fix13 rational weights 4', 64, 22, net4, 15.0], ['fix13 rational weights 4', 100, 17, net4, 14.5],
  ];
  for (const [what, panels, moulds, net, seconds] of measured) {
    const estimate = callSeconds('patch', panels, moulds, net);
    assert.ok(estimate >= seconds && estimate <= 1.5 * seconds, `${what} ${panels} panels on ${moulds} moulds took ${seconds} s; estimated ${estimate.toFixed(1)} s`);
  }
  // No moulds: the old estimate stands (332 robotic panels took 15.1 s, 366 took 16.3 s).
  assert.ok(callSeconds('patch', 366) >= 16.3 && callSeconds('patch', 366) < CALL_LIMIT_S);
});

const ratSteps = (profile: string, spacing: number): [string, any][] => [['design_new', { name: 'rat', profile, surface: { kind: 'patch', control: rationalNet(12) } }],
  ['frame_set', { ...chs, rib_spacing_m: spacing, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: spacing }]];
test('the rational patch whose remedy took 28.6 s is refused at once, and no remedy that would exceed the budget is named', async () => {
  const ws = workspace();
  for (const [tool, args] of ratSteps('conventional-2026', 1.2)) await call(ws, tool, args);
  const { result: message, cpu_s } = await timed(() => refusal(call(ws, 'panels_set', { sheet })));
  assert.ok(cpu_s < 10, `the refusal took ${cpu_s.toFixed(1)} s of CPU`);
  assert.match(message, /^panels_set\.max_width_m: cell u \d+ of \d+, v \d+ of \d+ \([\d.]+ x [\d.]+ m\): halved \d+ times along u, never along v, it leaves [\d.]+ mm off the surface against 5 mm; the [\d.]+ mm strip is under the 10 mm joint; no smaller bay fits the 20 s budget \(0\.75 m: 129 panels, \d\d s\)$/);
  assert.doesNotMatch(message, /frame_set rib_spacing_m/); assert.ok(Buffer.byteLength(message) <= 300, message);
  // The panel count the remedy would have built, at the frame it names, is refused at frame_set by the same estimate, with its terms.
  const again = workspace();
  await call(again, ratSteps('conventional-2026', 0.75)[0]![0], ratSteps('conventional-2026', 0.75)[0]![1]);
  const over = await refusal(call(again, 'frame_set', ratSteps('conventional-2026', 0.75)[1]![1]));
  assert.match(over, /^frame_set\.design: panelling this surface at these bays is estimated at \d\d s \(129 panels on 1\d moulds\) against the 20 s call budget on every sheet; /);
  assert.ok(Buffer.byteLength(over) <= 300, over);
});

test('under robotic-forming (no moulds) the same rational patch at those bays is framed, panelled inside the budget by the estimate and by its CPU time', async () => {
  const ws = workspace();
  for (const [tool, args] of ratSteps('robotic-forming', 0.75)) await call(ws, tool, args);
  const { result, cpu_s } = await timed(() => call(ws, 'panels_set', { sheet }));
  assert.equal(result.rationalised.moulds, 0); assert.equal(result.panels, 129);
  assert.ok(cpu_s < CALL_LIMIT_S && callSeconds('patch', 129, 0, netOf({ kind: 'patch', control: rationalNet(12) })) < CALL_LIMIT_S, `${cpu_s.toFixed(1)} s of CPU`);
});

test('a conventional pavilion whose moulds take it past the budget is refused at once with the terms; the same pavilion at 176 panels is built inside it', async () => {
  const ws = workspace();
  await call(ws, 'design_new', { name: 'pav', profile: 'conventional-2026', surface: pavilion });
  await call(ws, 'frame_set', cases[3]!.frame);
  const wide = { sheet: 'AL5005-3.0-1200x2400', joint_m: 0.01, max_length_m: 2.4 };
  const message = await refusal(call(ws, 'panels_set', { ...wide, max_width_m: 0.25 }));
  assert.match(message, /^panels_set\.max_width_m: estimated call time \d\d s exceeds the 20 s budget \(3\d\d panels at 0\.046 s and \d\d moulds at 0\.3\d s on this surface\); raise max_width_m or max_length_m for about \d\d\d panels \(\d\.\dx the panel area\), or shrink the surface$/);
  assert.ok(Buffer.byteLength(message) <= 300, message);
  const { result, cpu_s } = await timed(() => call(ws, 'panels_set', { ...wide, max_width_m: 0.5 }));
  assert.equal(result.status, 'frame and panels present'); assert.ok(result.rationalised.moulds > 0);
  assert.ok(cpu_s < CALL_LIMIT_S, `${cpu_s.toFixed(1)} s of CPU against ${CALL_LIMIT_S} s`);
});
