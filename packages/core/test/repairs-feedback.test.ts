import test from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../src/design.ts';
import { panelMesh } from '../src/modules/export/preview-geometry.ts';
const reg = await registry(), panels = reg.get('panels').api!, surface = reg.get('surface').api!;
const profile = reg.get('profiles').api!.get('conventional-2026');
const sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]!);
const norm = (a: number[]) => Math.hypot(...a);
const cross = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];

test('patch cylinders store the half-arc midpoint with an independently measured radius accurate to 1e-9 m', () => {
  for (const height of [4, 0.01, 0.0001]) for (const transpose of [false, true]) {
    const control = [[0, 0], [2, height], [4, height], [6, 0]].map(([x, z]) => [0, 2, 4, 6].map(y => [x, y, z]));
    const net = transpose ? control[0]!.map((_, j) => control.map(row => row[j])) : control;
    const s = surface.normalise({ kind: 'patch', control: net });
    const p = panels.panelise(s, { sheet: 'AL5005-3.0-1500x3000' }, null, profile);
    for (const item of p.items) {
      assert.equal(item.kind, 'cylinder'); assert.equal(item.arc_mid.length, 3);
      const [a, b] = item.corners, m = item.arc_mid;
      const ab = norm(sub(a, b)), am = norm(sub(a, m)), bm = norm(sub(b, m));
      const radius = ab * am * bm / (2 * norm(cross(sub(b, a), sub(m, a))));
      assert.ok(Math.abs(radius - item.radius_m) < 1e-9, `${radius} != ${item.radius_m}`);
      assert.ok(Math.abs(am - bm) < 1e-10, 'midpoint bisects the arc');
      const mesh = panelMesh(item, { surface: s } as any, {} as any);
      assert.equal(mesh.columns, 2);
      assert.deepEqual(mesh.points[0], a);
      assert.deepEqual(mesh.points.at(-2), b);
    }
  }
});

test('10 m open hemisphere core framing is bounded below one second', () => {
  const start = performance.now(), radius = 10, ring = 0.75;
  const f = reg.get('framing').api!.frame({ kind: 'revolve', sweep_deg: 360,
    profile: { start: [radius, 0], segments: [{ to: [ring, Math.sqrt(radius ** 2 - ring ** 2)], radius_m: radius, bulge: 'right' }] } },
  { rib_section: 'SHS150x150x6.0', rib_spacing_m: 0.6, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 0.6 });
  assert.equal(f.members.length, 2940);
  assert.ok(performance.now() - start < 1000);
});
