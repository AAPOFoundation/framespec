import test from 'node:test';
import assert from 'node:assert/strict';
import { registry, buildDoc } from '../src/design.ts';
import { merge } from '../src/modules/brief/module.ts';
import { scoreArchitecture } from '../../../judge/lib/score.mjs';
import { loadContext } from '../../../judge/lib/api.mjs';
const reg = await registry(), api = reg.get('brief').api!;

test('R69 direct and wire sides route, round and replace area in both directions', () => {
  const converted = {};
  assert.deepEqual(merge({ area_m2: 24 }, { area_m2: { rect: [{ ft: 20 }, { ft: 13, in: 2 }] } }, converted), { plan_m: [6.1, 4.01] });
  assert.deepEqual(converted, { 'plan_m[0]': { stated: { ft: 20 }, stored: 6.1 }, 'plan_m[1]': { stated: { ft: 13, in: 2 }, stored: 4.01 } });
  assert.deepEqual(merge({ plan_m: [4, 6] }, { area_m2: { ft2: 300 } }), { area_m2: 27.87 });
  assert.deepEqual(merge({ area_m2: 24 }, { plan_m: [4.004, 6.006] }), { plan_m: [4, 6.01] });
  assert.deepEqual(merge({ plan_m: [4, 6] }, { diameter_m: { ft: 22 } }), { diameter_m: 6.71 });
  assert.deepEqual(merge({ diameter_m: 7 }, { area_m2: 30 }), { area_m2: 30 });
  for (const patch of [{ plan_m: [4, 6], area_m2: 24 }, { diameter_m: 7, area_m2: 38.48 }])
    assert.throws(() => merge(undefined, patch), { message: 'brief.area_m2: sides and area both given; send the sides alone, or the area alone' });
});

test('R69 axis, site, supported forms and dome feasibility refuse at the field', () => {
  assert.throws(() => merge(undefined, { plan_m: [4, 4], axis: 'ew' }), /brief.axis: equal sides/);
  for (const brief of [{ plan_m: [4, 6], site: { size_m: [3, 7] } },
    { plan_m: [4, 6], axis: 'ew', site: { size_m: [4, 6], long_axis: 'ns' } }, { diameter_m: 7, site: { size_m: [6, 8] } }])
    assert.throws(() => merge(undefined, brief), /brief.site: stated sides cannot fit/);
  for (const form of ['box', 'lantern', 'free', 'ring', 'cage'])
    assert.throws(() => api.plan(merge(undefined, { plan_m: [4, 6], form: [form] })),
      new RegExp(`brief.plan_m: sides not yet supported for ${form}; use vault or shell, or give area_m2`));
  assert.throws(() => api.plan(merge(undefined, { diameter_m: 5, headroom_m: 2.4 })),
    { message: 'brief.diameter_m: a 5 m dome rises 2.5 m, under 2.4 m headroom; lower headroom_m or widen' });
  assert.throws(() => merge(undefined, { diameter_m: 7, headroom_m: 2.8, height_max_m: 2.8 }),
    /brief.headroom_m: no clear width.*height_max_m at least 3.1 m/);
});

test('R69 narrow tallVault and shell keep exact sides; U42 retains the vault verdict', () => {
  for (const [plan_m, form, headroom_m] of [[[3.66, 6.1], 'vault', 2.1], [[3, 4], 'shell', 2.2], [[6.1, 12.19], 'vault', 2.1]] as const) {
    const b = merge(undefined, { plan_m, form: [form], headroom_m }), p = api.plan(b);
    assert.equal(p.evaluations, 1); assert.deepEqual([p.measured.plan_m.ew, p.measured.plan_m.ns], plan_m);
    assert.equal(p.measured.form[form], true); assert.ok(p.measured.headroom_share >= 0.599);
    const taller = api.plan({ ...b, headroom_m: headroom_m + 0.6 }, { id: 'prior', ...p, brief: b });
    assert.deepEqual(taller.measured.plan_m, p.measured.plan_m); assert.ok(taller.measured.height_m > p.measured.height_m);
    assert.equal(taller.measured.form[form], true);
  }
});

test('R69 diameter measures the footprint hull, including a rotated door-gap dome', async () => {
  for (const openings of [undefined, [{ id: 'door', kind: 'door', side: 'w' }]]) {
    const b = merge(undefined, { diameter_m: 7, use: 'shelter', openings }), p = api.plan(b);
    assert.equal(b.form, undefined); assert.equal(p.surface.kind, 'revolve');
    assert.equal(p.surface.profile.start[0], 3.5);
    const doc = buildDoc({ id: 'diameter', ...p, brief: b }, reg), product = api.score(doc);
    const judged = await scoreArchitecture(doc, loadContext({ profile: doc.profile }));
    const plan = judged.rows.find((r: any) => r.id === 'brief-site').evidence.plan;
    assert.deepEqual(p.measured.footprint_widths_m, { min_m: plan.min_width_m, max_m: plan.max_width_m });
    assert.equal(product.total, judged.total); assert.equal(product.total, 1);
  }
});
