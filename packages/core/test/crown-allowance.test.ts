import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDoc, registry } from '../src/design.ts';
import type { Spec } from '../src/model.ts';

const reg = await registry(), framing = reg.get('framing').api!;
const rules = { rib_section: 'SHS75x75x4.0', rib_spacing_m: 1.4,
  purlin_section: 'CHS88.9x4.0', purlin_spacing_m: 1.2 };
const hemisphere = (radius_m: number) => ({ kind: 'revolve' as const, sweep_deg: 360,
  profile: { start: [radius_m, 0], segments: [{ to: [0, radius_m], radius_m, bulge: 'right' }] } });

test('closed 5 m hemispheres retain crown reports and caps in both traversal directions', () => {
  for (const profile of ['conventional-2026', 'robotic-forming']) for (const reverse of [false, true]) {
    const surface = hemisphere(5);
    if (reverse) surface.profile = { start: [0, 5], segments: [{ to: [5, 0], radius_m: 5, bulge: 'left' }] };
    const doc = buildDoc({ id: 'crown-rule', profile, surface, frame: rules,
      panels: { sheet: 'AL5005-3.0-1500x3000' } } as Spec, reg);
    assert.equal(doc.panels.items.filter(p => p.disc).length, 1);
    assert.equal(doc.crown_summary!.asked_height_m, 5);
    assert.ok(doc.crown_summary!.built_height_m! < 5);
    assert.ok(doc.crown_summary!.omitted_area_m2! > 0);
    assert.equal(doc.crown_summary!.arcs[0]!.curvature, 'convex');
    assert.match(doc.notes.join(' '), /Asked-for height 5.000000 m; built height/);
  }
});

test('crown allowance includes sagitta through 15 degrees and only tolerance above it', () => {
  const surface = hemisphere(5), tolerance_m = 0.005;
  for (const slope_deg of [14.999, 15, 15.001]) {
    const radius_m = 5 * Math.sin(slope_deg * Math.PI / 180);
    const layout = framing.crown(surface, radius_m);
    const frame = { layout, notes: [] };
    if (slope_deg <= 15) assert.doesNotThrow(() => framing.crownSummary(surface, frame, tolerance_m));
    else assert.throws(() => framing.crownSummary(surface, frame, tolerance_m), /crown skin departs.*allowance 0.005000 m/);
  }
});

test('10 m closed hemisphere core framing builds within one second', () => {
  const start = performance.now();
  const frame = framing.frame(hemisphere(10), { ...rules, rib_section: 'SHS150x150x6.0',
    purlin_section: 'SHS75x75x4.0', rib_spacing_m: 0.6, purlin_spacing_m: 0.6 }, { crown_radius_m: 0.75 });
  assert.equal(frame.members.length, 2940);
  assert.equal(frame.layout.crowns.length, 1);
  assert.ok(performance.now() - start < 1000);
});

test('crown departure must stay within the full allowance, including internal skin extrema', () => {
  const surface = hemisphere(5), radius_m = 0.7112, tolerance_m = 0.005;
  const layout = framing.crown(surface, radius_m);
  // Lower the cap by the tolerance: its departure is exactly sagitta + tolerance.
  layout.crowns[0].z_m -= tolerance_m;
  assert.doesNotThrow(() => framing.crownSummary(surface, { layout, notes: [] }, tolerance_m));
  layout.crowns[0].z_m -= 1e-6;
  assert.throws(() => framing.crownSummary(surface, { layout, notes: [] }, tolerance_m),
    /crown skin departs.*allowance.*lower the crown, use a smaller purlin_section \(smaller ring\) or end the profile at the ring/);
  // An interior peak inside the ring cannot hide behind a shallow final segment.
  const spike = { kind: 'revolve', sweep_deg: 360, profile: { start: [3, 0], segments: [
    { to: [0.4, 5] }, { to: [0.2, 2] }, { to: [0, 2.001] }] } };
  assert.throws(() => framing.frame(spike, rules, { crown_radius_m: radius_m }), /crown skin departs/);
});

test('straight crown segments receive only profile tolerance', () => {
  const ring = 0.7112, tolerance_m = 0.005;
  for (const departure_m of [tolerance_m, tolerance_m + 1e-6]) {
    const surface = { kind: 'revolve', sweep_deg: 360, profile: { start: [3, 0], segments: [
      { to: [ring, 2] }, { to: [0, 2 + departure_m] }] } };
    if (departure_m === tolerance_m) assert.doesNotThrow(() => framing.frame(surface, rules, { crown_radius_m: ring }));
    else assert.throws(() => framing.frame(surface, rules, { crown_radius_m: ring }), /allowance 0.005000 m/);
  }
});
