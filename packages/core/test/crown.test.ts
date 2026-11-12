import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDoc, registry } from '../src/design.ts';
import type { Spec } from '../src/model.ts';

const reg = await registry();
const spec: Spec = { id: 'crown', profile: 'robotic-forming',
  surface: { kind: 'revolve', sweep_deg: 360, profile: { start: [5, 0], segments: [{ to: [0, 5], radius_m: 5, bulge: 'right' }] } },
  frame: { rib_section: 'SHS100x100x5.0', rib_spacing_m: 2, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1.2 },
  panels: { sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01 } };

test('reversing a dome preserves the minimum cut and both sheet/section crown decisions', () => {
  for (const profile of ['robotic-forming', 'conventional-2026']) for (const reverse of [false, true]) {
    const input = structuredClone(spec); input.profile = profile;
    if (profile === 'conventional-2026') input.frame!.purlin_section = 'CHS88.9x4.0';
    if (reverse) input.surface = { kind: 'revolve', sweep_deg: 360,
      profile: { start: [0, 5], segments: [{ to: [5, 0], radius_m: 5, bulge: 'left' }] } };
    const doc = buildDoc(input, reg);
    const radius_m = profile === 'conventional-2026' ? 0.7112 : 0.3;
    const cap = doc.panels.items.find(p => 'disc' in p)!;
    assert.ok(Math.abs(cap.developed.width_m - 2 * radius_m) < 1e-12);
    assert.ok(doc.panels.items.every(p => Math.min(p.developed.width_m, p.developed.length_m) >= 0.1));
    assert.match(doc.notes.join(' '), profile === 'conventional-2026' ? /section rule governs/ : /sheet rule governs/);
  }
});

test('closed crown honours a profile minimum and refuses impossible subdivisions without returning slivers', () => {
  const doc = buildDoc(spec, reg), profile = structuredClone(reg.get('profiles').api!.get(spec.profile));
  const minimum = { value: 0.25, source: 'test-only minimum cut width', verified: false };
  profile.limits.cladding.min_panel_width_m = minimum;
  const bays = { ...doc.frame.rules, ...doc.frame.layout };
  assert.throws(() => reg.get('panels').api!.panelise(doc.surface, spec.panels, bays, profile), /under minimum 0.25 m/);
  minimum.value = 0.2;
  const panels = reg.get('panels').api!.panelise(doc.surface, spec.panels, bays, profile);
  assert.equal(panels.minimum_size.value, 0.2);
  assert.equal(panels.minimum_size.source, minimum.source);
  assert.ok(panels.items.every((p: any) => Math.min(p.developed.width_m, p.developed.length_m) >= 0.2));
});
