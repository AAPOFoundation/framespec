// fs-fix9, review s8 finding 5: the crown centre tolerance is 2.5 times the surface tolerance, and a refusal for an
// off-centre arc names the offset and the radius that centres it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDoc, registry } from '../src/design.ts';
import { axisCentred, centringRadius, CROWN_AXIS_CENTRE_TOLERANCE_FACTOR } from '../src/modules/framing/crown-report.ts';
import type { Spec } from '../src/model.ts';

const reg = await registry(), curve = reg.get('curve').api!;
const rules = { rib_section: 'SHS75x75x4.0', rib_spacing_m: 1.2, purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 };
const sheet = { sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01 };
const revolve = (profile: unknown, name = 'centre') => ({ id: name, surface: { kind: 'revolve', sweep_deg: 360, profile }, frame: rules, panels: sheet }) as Spec;
const dome = (base: number, height: number, radius_m: number) => ({ start: [base, 0], segments: [{ to: [0, height], radius_m, bulge: 'right' }] });
const refusal = (spec: Spec) => { try { buildDoc(spec, reg); } catch (error) { return (error as Error).message; } return undefined; };
const offset_m = (profile: any) => Math.abs((curve.segmentsOf(profile) as any[]).find(s => s.type === 'arc').centre[0]);
/** Radius of the dome from `base` to `height` whose centre is `target_m` off the axis, on the large-radius side or the small one. */
function radiusFor(base: number, height: number, target_m: number, side: 1 | -1): number {
  const exact = (base * base + height * height) / (2 * height);
  let near = exact, far = side === 1 ? exact * 1.2 : Math.max(exact * 0.8, (base ** 2 + height ** 2) ** 0.5 / 2 + 1e-6);
  for (let i = 0; i < 80; i++) {
    const mid = (near + far) / 2;
    if (offset_m(dome(base, height, mid)) < target_m) near = mid; else far = mid;
  }
  return near;
}

test('the factor is 2.5, so 12.5 mm of centre offset passes at the 5 mm surface tolerance and 12.6 mm does not', () => {
  assert.equal(CROWN_AXIS_CENTRE_TOLERANCE_FACTOR, 2.5);
  assert.ok(axisCentred(1e-4, 0.005) && axisCentred(0.0125, 0.005) && !axisCentred(0.0126, 0.005));
});

test('the reviewer\'s R 7.3 dome (10 mm off) and a hemisphere split at a joint typed 4.95 (5.84 mm off) build', () => {
  assert.ok(Math.abs(offset_m(dome(4, 1.2, 7.3)) - 0.010) < 1e-4);
  assert.doesNotThrow(() => buildDoc(revolve(dome(4, 1.2, 7.3)), reg));
  const split = { start: [5, 0], segments: [{ to: [0.7112, 4.95], radius_m: 5, bulge: 'right' }, { to: [0, 5], radius_m: 5, bulge: 'right' }] };
  assert.ok(Math.abs((curve.segmentsOf(split) as any[])[1].centre[0] - 0.00584) < 2e-5);
  assert.doesNotThrow(() => buildDoc(revolve(split), reg));
});

test('an arc 13 mm off the axis is refused, naming the offset, the limit and the radius that centres it', () => {
  const profile = dome(4, 1.2, 7.31);
  assert.ok(Math.abs(offset_m(profile) - 0.013) < 1e-4);
  const message = refusal(revolve(profile))!;
  assert.match(message, /^framing\.profile: crown skin departs 0\.03\d{4} m; allowance 0\.005000 m \(arc 1 centre 13\.0 mm off the axis, over the 12\.5 mm limit\); /);
  // (r^2 + h^2) / (2 h) = (16 + 1.44) / 2.4 = 7.2667 for a cap of base radius 4 and rise 1.2.
  assert.match(message, /set arc 1 radius_m 7\.267 to centre it, or lower the crown or end the profile at the ring$/);
  // The radius it names builds.
  assert.doesNotThrow(() => buildDoc(revolve(dome(4, 1.2, 7.267)), reg));
});

test('the centring radius is (r^2 + h^2) / (2 h) for a cap and the axis-centred circle through the ends for any arc', () => {
  assert.ok(Math.abs(centringRadius([4, 0], [0, 1.2])! - (16 + 1.44) / 2.4) < 1e-12);
  assert.ok(Math.abs(centringRadius([5, 0], [0, 1.5])! - (25 + 2.25) / 3) < 1e-12);
  // The vertical order of the ends does not matter, and a pit (concave cap) gets the same radius.
  assert.ok(Math.abs(centringRadius([0, 1.2], [4, 0])! - (16 + 1.44) / 2.4) < 1e-12);
  // General arc: ends [3, 1] and [1, 4] lie on the circle centred at (0, c); both distances equal the radius.
  const a: [number, number] = [3, 1], b: [number, number] = [1, 4], radius = centringRadius(a, b)!;
  const c = (b[0] ** 2 + b[1] ** 2 - a[0] ** 2 - a[1] ** 2) / (2 * (b[1] - a[1]));
  assert.ok(Math.abs(Math.hypot(a[0], a[1] - c) - radius) < 1e-12 && Math.abs(Math.hypot(b[0], b[1] - c) - radius) < 1e-12);
  assert.equal(centringRadius([3, 2], [1, 2]), undefined);
});

test('the refusal for the reviewer\'s vase names its second arc and the radius that centres it', () => {
  const message = refusal(revolve({ start: [0.5, 0], segments: [{ to: [4, 2] }, { to: [0, 4.5], radius_m: 4.2, bulge: 'right' }] }))!;
  assert.match(message, /\(arc 2 centre 158\.1 mm off the axis, over the 12\.5 mm limit\)/);
  assert.match(message, /set arc 2 radius_m 4\.450 to centre it/);
});

test('derivation check: a centre 12.4 mm off the axis, either side, at slopes up to the 15 degree limit, departs within the allowance', () => {
  // fs-judge8: the departure from the axis-centred sagitta is at most about 0.40 e at 15 degrees, so k = 2.5 keeps it inside t.
  for (const [base, height, side] of [[4, 1.2, 1], [2.5, 1.54, 1], [2.5, 1.54, -1], [3.2, 0.9, -1], [6, 2.5, 1]] as const) {
    const radius_m = radiusFor(base, height, 0.0124, side);
    assert.ok(Math.abs(offset_m(dome(base, height, radius_m)) - 0.0124) < 2e-5, `${base} ${height}`);
    assert.equal(refusal(revolve(dome(base, height, radius_m))), undefined, `base ${base} rise ${height} R ${radius_m.toFixed(4)}`);
  }
});
