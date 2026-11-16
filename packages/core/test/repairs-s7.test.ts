import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDoc, registry } from '../src/design.ts';
import { basis, patchJet } from '../src/modules/surface/patch.ts';
import { axisCentred } from '../src/modules/framing/crown-report.ts';
import type { Spec } from '../src/model.ts';

const reg = await registry();
const rules = { rib_section: 'SHS75x75x4.0', rib_spacing_m: 1.2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 };
const sheet = { sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01 };
const revolve = (profile: unknown, frame: unknown = rules) => ({ id: 'crown', surface: { kind: 'revolve', sweep_deg: 360, profile },
  frame, panels: sheet }) as Spec;
const dome = (base: number, height: number, radius_m: number) => ({ start: [base, 0], segments: [{ to: [0, height], radius_m, bulge: 'right' }] });
const refusal = (spec: Spec) => { try { buildDoc(spec, reg); } catch (error) { return (error as Error).message; } return undefined; };

test('a sound vase and an hourglass build: only the skin between the ring and the axis is measured', () => {
  // Base and neck radii are below the 0.7112 m ring; they lie far from the crown and are not part of the omitted skin.
  const vase = { start: [0.5, 0], segments: [{ to: [4, 2] }, { to: [0, 4], radius_m: 5, bulge: 'right' }] };
  const hourglass = { start: [3, 0], segments: [{ to: [0.5, 1] }, { to: [0.5, 4] }, { to: [3, 5] }, { to: [0, 6], radius_m: 5, bulge: 'right' }] };
  for (const profile of [vase, hourglass]) {
    const doc = buildDoc(revolve(profile), reg);
    assert.equal(doc.panels.items.filter(p => p.disc).length, 1);
    assert.ok(doc.crown_summary!.built_height_m! < doc.crown_summary!.asked_height_m);
  }
});

test('a spire, a chimney and a spike are still refused, with the slope-rule reason and the remedies', () => {
  const spire = { start: [3, 0], segments: [{ to: [0.4, 5] }, { to: [0, 8] }] };
  const chimney = { start: [3, 0], segments: [{ to: [0.5, 1] }, { to: [0.5, 6] }, { to: [0, 6.2] }] };
  const spike = { start: [3, 0], segments: [{ to: [0.4, 1] }, { to: [0.2, 4] }, { to: [0, 4.001] }] };
  for (const profile of [spire, chimney, spike]) {
    const message = refusal(revolve(profile))!;
    assert.match(message, /crown skin departs \d+\.\d{6} m; allowance 0\.005000 m \(crown not one arc centred on the axis: no sagitta\); asked /);
    assert.match(message, /lower the crown, use a smaller purlin_section \(smaller ring\) or end the profile at the ring/);
  }
});

test('a dome radius rounded to 1 mm and a hemisphere with its ring joint typed to 3 decimals build', () => {
  // R 9.083 for a 5 m base and 1.5 m rise leaves the centre 0.1 mm off the axis; the joint z 4.949 leaves 0.2 mm.
  assert.doesNotThrow(() => buildDoc(revolve(dome(5, 1.5, 9.083)), reg));
  const joint = { start: [5, 0], segments: [{ to: [0.7112, 4.949], radius_m: 5, bulge: 'right' }, { to: [0, 5], radius_m: 5, bulge: 'right' }] };
  assert.doesNotThrow(() => buildDoc(revolve(joint), reg));
  // The exact cases keep building, and a centre well off the axis (a gothic or dimpled crown) is not axis-centred.
  assert.doesNotThrow(() => buildDoc(revolve(dome(5, 2, 7.25)), reg));
  assert.ok(axisCentred(1e-4, 0.005) && axisCentred(0.0125, 0.005) && !axisCentred(0.0126, 0.005)); // k = 2.5 (fs-fix9)
  for (const profile of [dome(5, Math.sqrt(5.3 ** 2 - 0.09), 5.3), dome(5, Math.sqrt(15), 4)]) {
    assert.match(refusal(revolve(profile))!, /arc 1 centre [\d.]+ mm off the axis, over the 12\.5 mm limit.*radius_m [\d.]+ to centre it/);
  }
});

test('a steep ring names the slope rule and its threshold; the number is never cut', () => {
  const message = refusal(revolve(dome(1.62, 0.54, 2.7)))!;
  assert.match(message, /departs 0\.095351 m; allowance 0\.005000 m \(ring slope 15\.3 deg exceeds the 15 deg sagitta limit\); asked 0\.540 m, built 0\.445 m, skin left out 1\.62 m2/);
  assert.ok(Buffer.byteLength(message) < 300);
});

test('rafters that would overlap at the crown ring are refused, naming the parameters to change', () => {
  const wide = { ...rules, rib_section: 'SHS100x100x5.0', rib_spacing_m: 1.43 };
  const message = refusal(revolve(dome(12, 4, 20), wide))!;
  assert.match(message, /53 rafters leave 84\.3 mm between centres at the 0\.7112 m smallest ring, under the 100\.0 mm rib width/);
  assert.match(message, /narrower rib_section or a larger purlin_section/);
  assert.match(message, /^framing\.rib_spacing_m: /);
  // The same roof builds when the ring can hold its rafters (a 75 mm rib on a 12 m dome needs 3 m or more at the ring).
  assert.doesNotThrow(() => buildDoc(revolve(dome(5, 5, 5), { ...rules, rib_spacing_m: 1.4 }), reg));
});

test('the crown cap claim comes from the built cap: the joint is deducted once per dimension', () => {
  const doc = buildDoc(revolve(dome(5, 5, 5)), reg), cap = doc.panels.items.find(p => p.disc)!;
  const side = Math.hypot(cap.corners[1]![0] - cap.corners[0]![0], cap.corners[1]![1] - cap.corners[0]![1]);
  assert.ok(Math.abs(side - 2 * cap.disc!.radius_m) < 1e-9);
  assert.ok(Math.abs(cap.developed.width_m - (side - 0.01)) < 1e-9 && Math.abs(cap.developed.length_m - (side - 0.01)) < 1e-9);
  assert.ok(Math.abs(cap.area_m2 - Math.PI * cap.disc!.radius_m ** 2) < 1e-9);
});

const grid = (supports: { edges: string[]; corners: string[] }, size = 8) => ({ id: 'ff', profile: 'robotic-forming', surface: { kind: 'formfind',
  plan: { size_m: [6, 6] }, grid: [size, size], supports, q_ratio: [1, 1], edge_q_ratio: 4, rise_m: 1, load_kpa: 1 } }) as Spec;

test('form-found supports on one line are refused with a teaching message; valid sets build', () => {
  for (const supports of [{ edges: [], corners: ['u0v0', 'u1v1'] }, { edges: ['u0'], corners: [] }, { edges: ['u0'], corners: ['u0v0'] },
    { edges: [], corners: ['u0v0', 'u1v0'] }, { edges: [], corners: ['u0v0'] }]) {
    const message = refusal(grid(supports))!;
    assert.match(message, /^surface\.supports: .*lie on one line in plan|^surface\.supports: the one supported node is on one line/, JSON.stringify(supports));
    assert.match(message, /support two opposite edges, an edge and a corner off that edge, or three or more corners/);
  }
  assert.match(refusal(grid({ edges: [], corners: [] }))!, /no node is supported/);
  for (const supports of [{ edges: ['u0', 'u1'], corners: [] }, { edges: ['u0'], corners: ['u1v1'] }, { edges: [], corners: ['u0v0', 'u1v0', 'u0v1'] }, { edges: ['u0', 'v0'], corners: [] }]) {
    assert.doesNotThrow(() => buildDoc(grid(supports), reg), JSON.stringify(supports));
  }
  assert.doesNotThrow(() => buildDoc(grid({ edges: ['u0', 'u1'], corners: [] }, 2), reg));
});

test('the nonzero window of the patch basis equals the full-net sum bit for bit', () => {
  const control = Array.from({ length: 11 }, (_, i) => Array.from({ length: 9 }, (_, j) => [i * 0.7, j * 0.5, Math.sin(i * 0.9) * Math.cos(j * 0.6), 0.5 + ((i * 7 + j * 3) % 5) / 4]));
  const patch = { kind: 'patch' as const, control } as Parameters<typeof patchJet>[0];
  const scale = Math.max(...control.flat().map(c => c[3]!));
  for (const [u, v] of [[0, 0], [1, 1], [0.5, 0.5], [0.137, 0.911], [0.9999, 0.0001], [1 / 8, 3 / 6]] as const) {
    const bu = basis(11, u), bv = basis(9, v), h = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
    const origin = control[0]![0]!;
    for (let i = 0; i < 11; i++) for (let j = 0; j < 9; j++) {
      const c = control[i]![j]!, w = c[3]! / scale, f = bu.value[i]! * bv.value[j]!;
      h[0]![0]! += f * ((c[0]! - origin[0]!) * w); h[0]![1]! += f * ((c[1]! - origin[1]!) * w); h[0]![2]! += f * ((c[2]! - origin[2]!) * w); h[0]![3]! += f * w;
    }
    const jet = patchJet(patch, u, v);
    for (const k of [0, 1, 2] as const) assert.equal(jet.p[k], h[0]![k]! / h[0]![3]! + origin[k]!, `${u},${v},${k}`);
  }
});

test('the largest form-found grid builds in core within the 10 s call budget, and oversize ones refuse quickly', () => {
  const started = performance.now();
  const doc = buildDoc(grid({ edges: ['u0', 'u1', 'v0', 'v1'], corners: [] }, 61), reg);
  assert.ok(performance.now() - started < 10_000, 'grid 61 x 61 surface');
  const framed = performance.now();
  buildDoc({ ...grid({ edges: ['u0', 'u1', 'v0', 'v1'], corners: [] }, 61), frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 1.2,
    purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 }, panels: sheet } as Spec, reg);
  assert.ok(performance.now() - framed < 10_000, 'grid 61 x 61 frame and panels');
  assert.equal(doc.surface.kind, 'formfind');
  const big = { ...grid({ edges: ['u0', 'u1', 'v0', 'v1'], corners: [] }), frame: { rib_section: 'CHS88.9x4.0', rib_spacing_m: 1.2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 },
    panels: sheet } as Spec & { surface: { plan: { size_m: number[] }; rise_m: number } };
  big.surface.plan.size_m = [60, 60]; big.surface.rise_m = 10;
  const begun = performance.now(), message = refusal(big)!;
  // fs-fix17 (review s13 finding 4): no width builds this surface in the budget, and the refusal says so; it never names a ratio of panel areas.
  assert.match(message, /^panels\.max_width_m: estimated call time (?:at least )?[\d.]+ s exceeds the 20 s budget \((?:at least )?\d+ panels at about 0\.0563 s each when scored\); no change tried builds it inside the 20 s budget; shrink the surface$/);
  assert.doesNotMatch(message, /the panel area/);
  assert.ok(performance.now() - begun < 10_000);
});
