import test from 'node:test';
import assert from 'node:assert/strict';
import curve from '../src/modules/curve/module.ts';
import type { Profile, Seg } from '../src/modules/curve/module.ts';

const { segmentsOf, lengthOf, pointAt, segmental, threeCentred } = curve.api;
const near = (actual: number, expected: number, tolerance = 1e-10) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
function tangent(seg: Seg, end: boolean): [number, number] {
  if (seg.type === 'line') return [(seg.b[0] - seg.a[0]) / seg.length_m, (seg.b[1] - seg.a[1]) / seg.length_m];
  const angle_rad = seg.start_rad + (end ? seg.sweep_rad : 0), sign = Math.sign(seg.sweep_rad);
  return [-sign * Math.sin(angle_rad), sign * Math.cos(angle_rad)];
}

test('curve exposes the geometry module contract', () => {
  assert.equal(curve.id, 'curve');
  assert.equal(curve.kind, 'geometry');
  assert.equal(Object.keys(curve.probes).length, 7);
});

test('profile.point probe forwards whole-profile position and tangent at distinct inputs', () => {
  for (const [profile, s] of [[segmental(9, 3.2), 0.37], [threeCentred(10, 3.4, 0.8), 0.82]] as const) {
    const { x, z, tx, tz } = pointAt(profile, s);
    assert.deepEqual(curve.probes['profile.point']({ profile, s }), { x, z, tx, tz });
  }
});

test('straight segments use cumulative arc length and unit tangents', () => {
  const p: Profile = { start: [0, 0], segments: [{ to: [3, 4] }, { to: [6, 4] }] };
  assert.equal(lengthOf(p), 8);
  const q = pointAt(p, 0.25);
  near(q.x, 1.2); near(q.z, 1.6); near(q.tx, 0.6); near(q.tz, 0.8);
  assert.equal(q.radius_m, null);
  assert.deepEqual(pointAt(p, 0.8125), { x: 4.5, z: 4, tx: 1, tz: 0, radius_m: null });
});

test('segmental arches interpolate springings and the requested crown', () => {
  for (const [span_m, rise_m] of [[8, 2], [6, 2.4], [4, 2], [0.8, 0.03]]) {
    const p = segmental(span_m!, rise_m!);
    assert.deepEqual(p.start, [-span_m! / 2, 0]);
    assert.deepEqual(p.segments.at(-1)!.to, [span_m! / 2, 0]);
    near(pointAt(p, 0.5).x, 0);
    near(pointAt(p, 0.5).z, rise_m!);
    near(pointAt(p, 0.5).tx, 1);
    near(pointAt(p, 0.5).tz, 0);
  }
});

test('three-centred arches preserve span, rise and vertical springing tangents', () => {
  for (const [span_m, rise_m, r_m] of [[8, 3, 1.5], [12, 4, 0.7], [2, 0.8, 0.3]]) {
    const p = threeCentred(span_m!, rise_m!, r_m!);
    assert.equal(p.segments.length, 3);
    near(pointAt(p, 0).x, -span_m! / 2);
    near(pointAt(p, 1).x, span_m! / 2);
    near(pointAt(p, 0.5).x, 0);
    near(pointAt(p, 0.5).z, rise_m!);
    near(pointAt(p, 0).tx, 0);
    near(pointAt(p, 0).tz, 1);
    near(pointAt(p, 1).tx, 0);
    near(pointAt(p, 1).tz, -1);
  }
});

test('three-centred arcs are tangent at both joints within 1e-9', () => {
  for (const p of [threeCentred(8, 3, 1.5), threeCentred(20, 8, 1), threeCentred(7, 2, 1.9)]) {
    const segments = segmentsOf(p);
    for (let i = 0; i < 2; i++) {
      const left = tangent(segments[i]!, true), right = tangent(segments[i + 1]!, false);
      near(left[0], right[0], 1e-9);
      near(left[1], right[1], 1e-9);
    }
  }
});

test('pointAt returns exact endpoints, including a mixed profile', () => {
  const profiles: Profile[] = [segmental(6, 2.4), threeCentred(8, 3, 1.5),
    { start: [3, -2], segments: [{ to: [5, -2] }, { to: [6, -1], radius_m: 1, bulge: 'left' }] }];
  for (const p of profiles) {
    const a = pointAt(p, 0), b = pointAt(p, 1);
    assert.deepEqual([a.x, a.z], p.start);
    assert.deepEqual([b.x, b.z], p.segments.at(-1)!.to);
  }
});

test('right bulge fixes the sphere meridian centre at the origin', () => {
  const p: Profile = { start: [5, 0], segments: [{ to: [4, 3], radius_m: 5, bulge: 'right' }] };
  const seg = segmentsOf(p)[0]!;
  assert.equal(seg.type, 'arc');
  if (seg.type !== 'arc') return;
  near(seg.centre[0], 0);
  near(seg.centre[1], 0);
  near(seg.length_m, 5 * Math.atan2(3, 4));
  for (const s of [0, 0.2, 0.5, 0.9, 1]) {
    const q = pointAt(p, s);
    near(Math.hypot(q.x, q.z), 5);
    near(Math.hypot(q.tx, q.tz), 1);
    near(q.x * q.tx + q.z * q.tz, 0);
  }
});

test('semicircle bulges select opposite sides and default to left', () => {
  const p: Profile = { start: [-1, 0], segments: [{ to: [1, 0], radius_m: 1 }] };
  near(pointAt(p, 0.5).z, 1);
  p.segments[0]!.bulge = 'right';
  near(pointAt(p, 0.5).z, -1);
  near(lengthOf(p), Math.PI);
});

test('reversing a profile and swapping the bulge reverses the tangent', () => {
  const p: Profile = { start: [1, 2], segments: [{ to: [4, 6], radius_m: 3, bulge: 'left' }] };
  const reversed: Profile = { start: [4, 6], segments: [{ to: [1, 2], radius_m: 3, bulge: 'right' }] };
  for (const s of [0, 0.25, 0.5, 0.8, 1]) {
    const a = pointAt(p, s), b = pointAt(reversed, 1 - s);
    near(a.x, b.x); near(a.z, b.z); near(a.tx, -b.tx); near(a.tz, -b.tz);
  }
});

test('arc probes agree with simple circle identities and remain stable for shallow sag', () => {
  near(curve.probes['arc.length']({ radius_m: 4, angle_deg: 90 }), 2 * Math.PI);
  near(curve.probes['arc.sagitta']({ radius_m: 5, chord_m: 6 }), 1);
  assert.equal(curve.probes['arc.radius']({ chord_m: 6, rise_m: 1 }), 5);
  near(curve.probes['strip.sag']({ radius_m: 5, angle_deg: 90, strips: 6 }), 5 * (1 - Math.cos(Math.PI / 24)));
  const sag_m = curve.probes['arc.sagitta']({ radius_m: 1e10, chord_m: 2 });
  near(sag_m, 5e-11, 1e-25);
  assert.equal(curve.probes['arc.sagitta']({ radius_m: 1, chord_m: 0 }), 0);
});

test('invalid arches, arcs and parameters fail with a corrective diagnostic', () => {
  for (const args of [[0, 1], [6, 4], [6, 0], [NaN, 1]]) assert.throws(() => segmental(args[0]!, args[1]!), /curve\..*; use/);
  for (const args of [[6, 3, 1], [8, 3, 3], [8, 3, -1]]) assert.throws(() => threeCentred(args[0]!, args[1]!, args[2]!), /curve\..*; use/);
  assert.throws(() => segmentsOf({ start: [0, 0], segments: [] }), /at least 1/);
  assert.throws(() => segmentsOf({ start: [0, 0], segments: [{ to: [0, 0] }] }), /chord_m/);
  assert.throws(() => segmentsOf({ start: [0, 0], segments: [{ to: [3, 0], radius_m: 1 }] }), /radius_m >= 1.5/);
  for (const s of [-0.1, 1.1, NaN, Infinity]) assert.throws(() => pointAt(segmental(8, 2), s), /0 <= s <= 1/);
});

test('geometry evaluation does not mutate or alias input endpoints', () => {
  const p = threeCentred(8, 3, 1.5), before = structuredClone(p);
  const segments = segmentsOf(p);
  segments[0]!.a[0] = 123;
  segments[0]!.b[0] = 456;
  pointAt(p, 0.4);
  assert.deepEqual(p, before);
});

test('end tangent regression: threeCentred(7.5, 2.5, 1.1) finishes vertically', () => {
  const p = pointAt(threeCentred(7.5, 2.5, 1.1), 1);
  near(p.tx, 0, 1e-9); near(p.tz, -1, 1e-9);
});

test('200 seeded arches have vertical endpoint tangents and continuous joint tangents', () => {
  let seed = 0x5eeda6;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < 200; i++) {
    const span = 0.5 + 30 * random(), rise = span * (0.02 + 0.47 * random());
    const p = threeCentred(span, rise, rise * (0.02 + 0.96 * random()));
    const start = pointAt(p, 0), end = pointAt(p, 1);
    near(start.tx, 0, 1e-9); near(start.tz, 1, 1e-9);
    near(end.tx, 0, 1e-9); near(end.tz, -1, 1e-9);
    const segments = segmentsOf(p), total = lengthOf(p);
    let walked = 0;
    for (let j = 0; j < 2; j++) {
      walked += segments[j]!.length_m;
      const s = walked / total, expected = tangent(segments[j]!, true);
      const epsilon = 1e-12 * Math.min(segments[j]!.length_m, segments[j + 1]!.length_m) / total;
      for (const sample of [s - epsilon, s, s + epsilon]) {
        const q = pointAt(p, sample);
        near(q.tx, expected[0], 1e-9); near(q.tz, expected[1], 1e-9);
      }
    }
  }
});

test('profile coordinates reject non-finite values and magnitudes above one million metres', () => {
  for (const x of [NaN, Infinity, -Infinity, 1e6 + 1, -1e6 - 1, 1e200]) {
    assert.throws(() => lengthOf({ start: [x, 0], segments: [{ to: [0, 1] }] }), /curve.profile.start:.*; use/);
    assert.throws(() => lengthOf({ start: [0, 0], segments: [{ to: [0, x] }] }), /curve.profile.segments\[0\].to:.*; use/);
  }
  assert.equal(lengthOf({ start: [-1e6, 0], segments: [{ to: [1e6, 0] }] }), 2e6);
});
