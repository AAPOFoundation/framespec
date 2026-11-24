import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { buildDoc, registry } from '../src/design.ts';
import type { Brief, Document, Measured } from '../src/modules/massing/types.ts';
import { unmet } from '../src/modules/massing/types.ts';
import { MassingRefusal, seed } from '../src/modules/massing/plan.ts';
import massing from '../src/modules/massing/module.ts';

const reg = await registry(), api = reg.get('massing').api!, curve = reg.get('curve').api!;
const scratch = resolve('.agent-work/scratch/massing');
mkdirSync(scratch, { recursive: true });
// The locked selftest starts synthetic Node tests; add the owner's concurrency cap without changing judge code.
const preload = resolve(scratch, 'test-concurrency.mjs');
writeFileSync(preload, `import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
for (const method of ['spawn', 'spawnSync']) {
  const spawn = cp[method];
  cp[method] = (file, args, options) => spawn(file, args?.includes('--test') && !args.some(a => a.startsWith('--test-concurrency')) ?
    ['--test-concurrency=2', '--test-timeout=600000', ...args] : args, options);
}
syncBuiltinESMExports();
`);
const briefs: [string, Brief][] = [
  ["B01",{"use":"studio","area_m2":40,"headroom_m":2.4,"form":["vault"],"openings":[{"id":"door","kind":"door","side":"n"}]}],
  ["B02",{"use":"shelter","area_m2":18,"headroom_m":2.1,"form":["vault"],"site":{"size_m":[5,8],"long_axis":"ns"},"openings":[{"id":"door","kind":"door","side":"s"}]}],
  ["B03",{"use":"shelter","area_m2":20,"headroom_m":2.1,"height_max_m":3,"form":["vault","low"],"openings":[{"id":"door","kind":"door","side":"e"},{"id":"door-2","kind":"door","side":"w"}]}],
  ["B04",{"use":"workshop","area_m2":45,"headroom_m":2.4,"form":["vault"],"site":{"size_m":[12,10],"long_axis":"ew"},"openings":[{"id":"door","kind":"door","side":"w"}]}],
  ["B05",{"use":"shelter","area_m2":24,"headroom_m":2.1,"height_max_m":3,"form":["vault"],"openings":[{"id":"door","kind":"door","side":"e"}]}],
  ["B06",{"use":"studio","area_m2":50,"headroom_m":2.4,"height_max_m":4,"form":["shell"],"openings":[{"id":"door","kind":"door","side":"s"}]}],
  ["B07",{"use":"pavilion","area_m2":24,"headroom_m":2.1,"form":["shell","low"],"site":{"size_m":[10,8]},"openings":[{"id":"door","kind":"door","side":"w"}]}],
  ["B08",{"use":"room","area_m2":45,"headroom_m":2.7,"form":["shell"],"axis":"ew","openings":[{"id":"door","kind":"door","side":"e"},{"id":"door-2","kind":"door","side":"w"}]}],
  ["B09",{"use":"room","area_m2":30,"headroom_m":2.4,"form":["dome"],"openings":[{"id":"door","kind":"door","side":"e"},{"id":"skylight","kind":"skylight","side":"top"}]}],
  ["B10",{"use":"pavilion","area_m2":12,"headroom_m":2.1,"form":["dome","low"],"openings":[{"id":"door","kind":"door","side":"s"}]}],
  ["B11",{"use":"studio","area_m2":35,"headroom_m":2.4,"form":["dome"],"site":{"size_m":[10,10]},"openings":[{"id":"door","kind":"door","side":"n"},{"id":"skylight","kind":"skylight","side":"top"}]}],
  ["B12",{"use":"kiosk","area_m2":10,"headroom_m":2.1,"form":["dome"],"openings":[{"id":"door","kind":"door","side":"w"},{"id":"skylight","kind":"skylight","side":"top"}]}],
  ["B13",{"use":"pavilion","area_m2":30,"headroom_m":2.1,"height_max_m":3.5,"form":["free"],"openings":[{"id":"door","kind":"door","side":"e"},{"id":"door-2","kind":"door","side":"w"}]}],
  ["B14",{"use":"pavilion","area_m2":40,"headroom_m":2.4,"form":["free"],"site":{"size_m":[9,9]}}],
  ["B15",{"use":"pavilion","area_m2":25,"headroom_m":2.1,"form":["free"],"openings":[{"id":"door","kind":"door","side":"n"}]}],
  ["B16",{"use":"pavilion","height_max_m":4,"site":{"size_m":[8,6]},"openings":[{"id":"door","kind":"door","side":"s"},{"id":"window","kind":"window","side":"e"}]}],
  ["B17",{"use":"room","area_m2":20,"headroom_m":2.4,"height_max_m":3.5,"form":["box"],"openings":[{"id":"door","kind":"door","side":"s"},{"id":"window","kind":"window","side":"e"},{"id":"window-2","kind":"window","side":"w"}]}],
  ["B18",{"use":"room","area_m2":12,"headroom_m":2.4,"site":{"size_m":[5,4],"long_axis":"ew"},"openings":[{"id":"door","kind":"door","side":"n"},{"id":"window","kind":"window","side":"s"}]}],
  ["B19",{"use":"room","area_m2":16,"headroom_m":3,"form":["box","tall"],"openings":[{"id":"door","kind":"door","side":"w"},{"id":"skylight","kind":"skylight","side":"top"}]}],
  ["B20",{"use":"room","area_m2":25,"headroom_m":2.1,"form":["box"],"site":{"size_m":[9,6]},"openings":[{"id":"door","kind":"door","side":"n","width_m":1.8}]}],
  ["B21",{"use":"studio","area_m2":30,"headroom_m":2.4,"height_max_m":4.5,"form":["lantern"],"openings":[{"id":"door","kind":"door","side":"e"}]}],
  ["B22",{"use":"pavilion","area_m2":24,"headroom_m":2.1,"form":["box","lantern"],"site":{"size_m":[8,7]},"openings":[{"id":"door","kind":"door","side":"s"},{"id":"window","kind":"window","side":"n"}]}],
  ["B23",{"use":"pavilion","area_m2":60,"headroom_m":2.1,"height_max_m":3.8,"form":["ring"],"openings":[{"id":"door","kind":"door","side":"s"}]}],
  ["B24",{"use":"shelter","area_m2":40,"headroom_m":2.1,"form":["ring"],"site":{"size_m":[12,12]},"openings":[{"id":"door","kind":"door","side":"e"},{"id":"door-2","kind":"door","side":"w"}]}]
];
const near = (got: number, want: number, tolerance: number) => assert.ok(Math.abs(got - want) <= tolerance, `${got} != ${want} (tolerance ${tolerance})`);
const area = (got: number, want: number) => near(got, want, Math.max(0.005, Math.abs(want) * 0.005));
const arch = (span: number, rise: number, length: number, haunch?: number): Document => ({ surface: { kind: 'extrude', length_m: length,
  profile: haunch ? curve.threeCentred(span, rise, haunch) : curve.segmental(span, rise) } });
const dome = (R = 4, sweep = 360): Document => ({ surface: { kind: 'revolve', sweep_deg: sweep,
  profile: { start: [R, 0], segments: [{ to: [0, R], radius_m: R, bulge: 'right' }] } } });
const door = (side: 'n' | 'e' | 's' | 'w') => ({ id: 'door', kind: 'door' as const, side });

await test('M1–M4/M7/M9/M10: circular, three-centred, sphere and open cone closed forms', () => {
  const cone: Document = { surface: { kind: 'revolve', sweep_deg: 360, profile: { start: [5, 0], segments: [{ to: [1, 4] }] } } };
  const cases: [Document, number, number, number, number][] = [
    [arch(6, 3, 9), 2.4, 54, 32.4, 3], [arch(6, 3, 9), 1.2, 54, 2 * Math.sqrt(9 - 1.44) * 9, 3],
    [arch(6, 2.4, 9), 2.1, 54, 2 * Math.sqrt(3.075 ** 2 - 2.775 ** 2) * 9, 2.4],
    [arch(8, 3, 12, 1.5), 2.4, 96, 52.8, 3], [dome(), 2.4, 16 * Math.PI, 10.24 * Math.PI, 4],
    [dome(4, 270), 2.4, 12 * Math.PI, 7.68 * Math.PI, 4], [cone, 2.4, 24 * Math.PI, 5.76 * Math.PI, 4],
  ];
  for (const [doc, headroom_m, F, U, H] of cases) {
    const m: Measured = api.measure(doc, { headroom_m }); area(m.footprint_m2, F); area(m.usable_m2, U);
    near(m.headroom_share, U / F, 0.005); near(m.height_m, H, 0.005);
  }
  const v = api.measure(arch(6, 3, 9), { form: ['vault', 'shell', 'dome', 'free', 'low', 'unknown'], openings: [door('n')] });
  assert.deepEqual(v.form, { vault: true, shell: true, dome: false, free: false, low: true, unknown: null });
  near(v.proportions.rise_over_span, 0.5, 0.005); near(v.proportions.height_over_length, 1 / 3, 0.005);
  near(v.proportions.opening_wall_share.door, 1.89 / (9 * Math.PI / 2), 0.005);
  const d = api.measure(dome(), { headroom_m: 2.4, form: ['dome', 'lantern'] });
  assert.deepEqual(d.form, { dome: true, lantern: false }); near(d.form_values.top_share, 0.0975, 0.005);
  const c = api.measure(cone, { headroom_m: 2.4, openings: [{ id: 'sky', kind: 'skylight', side: 'top' }], form: ['dome'] });
  assert.equal(c.form.dome, false); near(c.openings[0].clear_width_m, 2 * Math.sqrt(0.91), 0.005);
});

await test('M5/M6/M8: door passage and one compass frame for orientation and site', () => {
  const v = arch(6, 3, 9), n = api.measure(v, { openings: [door('n'), { id: 'window', kind: 'window', side: 'n' }, door('e')] });
  near(n.openings[0].clear_width_m, 2 * Math.sqrt(9 - 4.41), 0.005); near(n.openings[0].clear_height_m, Math.sqrt(9 - 0.2025), 0.005);
  assert.equal(n.openings[1].sill_m, 0); assert.equal(n.openings[2].pass, false);
  for (const [north_deg, long_axis, overrun, axis] of [[0, 'ns', 0, 'ns'], [0, 'ew', 3, 'ns'], [90, 'ew', 0, 'ew']] as const) {
    const m = api.measure(v, { north_deg, site: { size_m: [9, 6], long_axis }, openings: [door(north_deg ? 'e' : 'n')] });
    assert.equal(m.axis, axis); near(m.site_overrun_m, overrun, 0.005); assert.equal(m.openings[0].pass, true);
  }
  near(api.measure(v, { site: { size_m: [8.5, 6], long_axis: 'ns' } }).site_overrun_m, 0.5, 0.005);
  const m = api.measure(dome(4, 270), { north_deg: 45, openings: [door('s'), door('n')] });
  near(m.openings[0].clear_width_m, Math.sqrt(2 * (16 - 4.41)), 0.005);
  near(m.openings[0].clear_height_m, Math.sqrt(16 - 2 * 0.45 ** 2), 0.005); assert.equal(m.openings[1].pass, false);
  const gap = api.measure(dome(4.02, 330), { north_deg: 255, openings: [door('n')] });
  near(gap.openings[0].clear_width_m, 2 * Math.sin(Math.PI / 12) * Math.sqrt(4.02 ** 2 - 2.1 ** 2), 0.005);
  for (const north_deg of [0, 37, 90]) {
    const full = api.measure(dome(), { north_deg, site: { size_m: [8, 8] } });
    assert.equal(full.axis, 'none'); near(full.site_overrun_m, 0, 0.005);
  }
  const turned = api.measure(v, { north_deg: 90, site: { size_m: [9, 6], long_axis: 'ns' }, openings: [door('e')] });
  assert.equal(turned.openings[0].pass, true); near(turned.site_overrun_m, 3, 0.005);
  assert.throws(() => api.plan({ area_m2: 40, headroom_m: 2.4, form: ['vault'], north_deg: 90,
    site: { size_m: [9, 7], long_axis: 'ns' }, openings: [door('e')] }), (error: any) => {
    assert.ok(error instanceof MassingRefusal); assert.equal(error.closest.north_deg, 90);
    assert.equal(error.closest.measured.openings[0].pass, true); assert.ok(error.closest.measured.site_overrun_m > 0);
    return error.closest.unmet.includes('site');
  });
});


await test('M1/M9 synthetic box, lantern, torus and hyperbolic paraboloid closed forms', () => {
  type P = [number, number, number]; type T = [P, P, P];
  const face = (a: P, b: P, c: P, d: P): T[] => [[a, b, c], [a, c, d]];
  const wall = (x0: number, y0: number, x1: number, y1: number, low: number, high: number) =>
    face([x0, y0, low], [x1, y1, low], [x1, y1, high], [x0, y0, high]);
  const roof = (x0: number, y0: number, x1: number, y1: number, z: number) => face([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
  const walls = [...wall(-3, -2, 3, -2, 0, 3), ...wall(3, -2, 3, 2, 0, 3), ...wall(3, 2, -3, 2, 0, 3), ...wall(-3, 2, -3, -2, 0, 3)];
  const box: Document = { surface: { kind: 'triangles', triangles: [...walls, ...roof(-3, -2, 3, 2, 3)] } };
  const bx = api.measure(box, { headroom_m: 2.4, form: ['box', 'low', 'tall'] });
  area(bx.footprint_m2, 24); area(bx.usable_m2, 24); near(bx.form_values.wall_share, 60 / 84, 0.005);
  near(bx.form_values.flat_roof_share, 1, 0.005); assert.deepEqual(bx.form, { box: true, low: false, tall: false });
  const entrance: Document = { surface: { kind: 'triangles', triangles: [...walls.slice(2), ...roof(-3, -2, 3, 2, 3),
    ...wall(-3, -2, -0.5, -2, 0, 3), ...wall(0.5, -2, 3, -2, 0, 3), ...wall(-0.5, -2, 0.5, -2, 2.2, 3)] } };
  const passage = api.measure(entrance, { headroom_m: 2.4, openings: [door('s')] });
  assert.equal(passage.openings[0].pass, true); near(passage.openings[0].clear_width_m, 1, 0.005); near(passage.openings[0].clear_height_m, 2.2, 0.005);
  const lantern: Document = { surface: { kind: 'triangles', triangles: [...walls,
    ...roof(-3, -2, -1, 2, 3), ...roof(1, -2, 3, 2, 3), ...roof(-1, -2, 1, -1, 3), ...roof(-1, 1, 1, 2, 3), ...roof(-1, -1, 1, 1, 4.2),
    ...wall(-1, -1, 1, -1, 3, 4.2), ...wall(1, -1, 1, 1, 3, 4.2), ...wall(1, 1, -1, 1, 3, 4.2), ...wall(-1, 1, -1, -1, 3, 4.2)] } };
  const bl = api.measure(lantern, { headroom_m: 2.4, form: ['lantern'] });
  near(bl.form_values.top_share, 4 / 24, 0.005); near(bl.form_values.lantern_drop_share, 1, 0.005); assert.equal(bl.form.lantern, true);
  const torus: Document = { surface: { kind: 'revolve', sweep_deg: 360, profile: { start: [5, 1.5], segments: [
    { to: [3.5, 3], radius_m: 1.5, bulge: 'right' }, { to: [2, 1.5], radius_m: 1.5, bulge: 'right' },
    { to: [3.5, 0], radius_m: 1.5, bulge: 'right' }, { to: [5, 1.5], radius_m: 1.5, bulge: 'right' }] } } };
  const tr = api.measure(torus, { form: ['ring'] }); area(tr.footprint_m2, 21 * Math.PI); area(tr.form_values.courtyard_m2, 4 * Math.PI); assert.equal(tr.form.ring, true);
  const hp: Document = { surface: { kind: 'patch', control: Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j): P =>
    [-3 + 2 * i, -3 + 2 * j, 3 + (-3 + 2 * i) * (-3 + 2 * j) / 9])) } };
  const hyper = api.measure(hp, { form: ['free'] }); near(hyper.form_values.double_curved_share, 1, 0.005); assert.equal(hyper.form_values.straight_ridge, false); assert.equal(hyper.form.free, true);

});


await test('BU analytic skin: local bump stays non-free; skin-area weighting explains the contract bound', () => {
  // Fixture-only analytic evaluator: the same api.measure kernel, with its declared surface dependency injected.
  const jet = (u: number, v: number) => {
    const x = 6 * u - 3, y = 6 * v - 3, r = Math.hypot(x, y), inside = r < 0.5;
    const p = inside ? -0.3 * Math.PI * Math.sin(2 * Math.PI * r) : 0;
    const q = inside ? -0.6 * Math.PI ** 2 * Math.cos(2 * Math.PI * r) : 0;
    return { x, y, r, p, q, z: 3 + (inside ? 0.3 * Math.cos(Math.PI * r) ** 2 : 0) };
  };
  const analytic = { normalise: (s: unknown) => s,
    point: (_s: unknown, u: number, v: number) => { const j = jet(u, v); return [j.x, j.y, j.z]; },
    normal: (_s: unknown, u: number, v: number) => { const j = jet(u, v), norm = Math.sqrt(1 + j.p ** 2); return [-j.p * j.x / j.r / norm, -j.p * j.y / j.r / norm, 1 / norm]; },
    curvature: (_s: unknown, u: number, v: number) => { const j = jet(u, v); return { k1_per_m: j.q / (1 + j.p ** 2) ** 1.5, k2_per_m: j.p / j.r / Math.sqrt(1 + j.p ** 2) }; } };
  massing.init(id => id === 'surface' ? { api: analytic } : reg.get(id) as any);
  try {
    const m = massing.api.measure({ surface: { kind: 'patch', control: [] } }, { headroom_m: 2.4, form: ['free'] });
    area(m.footprint_m2, 36); area(m.usable_m2, 36); near(m.height_m, 3.3, 0.005); assert.equal(m.form.free, false);
    let skinArea = 0, doubleArea = 0;
    for (let i = 0; i < 100000; i++) {
      const r = (i + 0.5) * 0.5 / 100000, j = jet((r + 3) / 6, 0.5), a = 2 * Math.PI * r * Math.sqrt(1 + j.p ** 2) * 0.5 / 100000;
      skinArea += a;
      if (Math.abs(j.q / (1 + j.p ** 2) ** 1.5) >= 0.02 && Math.abs(j.p / r / Math.sqrt(1 + j.p ** 2)) >= 0.02) doubleArea += a;
    }
    const trueShare = doubleArea / (36 - Math.PI * 0.25 + skinArea), bound = Math.PI * 0.25 / 36;
    writeFileSync(resolve(scratch, 'bu-contract-check.json'), JSON.stringify({ measured: m.form_values.double_curved_share, skin_weighted_share: trueShare, stated_plan_bound: bound }));
    near(m.form_values.double_curved_share, trueShare, 0.005); assert.ok(m.form_values.double_curved_share <= bound + 0.005);

  } finally { massing.init(id => reg.get(id) as any); }
});

function score(id: string, phase: string, doc: any) {
  const file = resolve(scratch, `${id}-${phase}.json`), reportFile = resolve(scratch, `${id}-${phase}-score.json`);
  const json = reg.get('export').api!.formats.json(doc)[0].text;
  if (existsSync(file)) { const old = readFileSync(file, 'utf8'); if (old !== json) {
    const digest = createHash('sha256').update(old).digest('hex').slice(0, 12); writeFileSync(resolve(scratch, `${id}-${phase}-${digest}.json`), old);
  } }
  writeFileSync(file, json);
  const key = createHash('sha256').update(json).update(readFileSync('judge/LOCK.sha256')).update(process.version).digest('hex');
  // Reuse only a previously executed check-run on identical exported bytes and the identical locked instrument.
  if (existsSync(reportFile)) { const old = JSON.parse(readFileSync(reportFile, 'utf8')); if (old.key === key && old.selftest?.intact && old.lock?.intact) return old; }
  let text = '';
  try { text = execFileSync(process.execPath, ['--import', preload, 'judge/check-run.mjs', '--suite', 'design', '--input', file, '--profile', doc.profile, '--json'],
    { encoding: 'utf8', timeout: 550000, maxBuffer: 8 << 20, env: { ...process.env, NODE_TEST_CONTEXT: undefined } }); }
  catch (error: any) { if (error.stdout?.trim().startsWith('{')) text = error.stdout; else throw error; }
  const result = { key, ...JSON.parse(text) };
  if (existsSync(reportFile)) { const old = JSON.parse(readFileSync(reportFile, 'utf8')); if (old.key !== key) writeFileSync(resolve(scratch, `${id}-${phase}-${old.key.slice(0, 12)}-score.json`), JSON.stringify(old, null, 2)); }
  writeFileSync(reportFile, JSON.stringify(result, null, 2));
  assert.equal(result.selftest.intact, true, 'instrument intact'); assert.equal(result.lock.intact, true, 'locked files unchanged');
  return result;
}
const results: any[] = [], witnesses: any[] = [];
const save = () => { writeFileSync(resolve(scratch, 'results.json'), JSON.stringify(results, null, 2)); writeFileSync(resolve(scratch, 'witnesses.json'), JSON.stringify(witnesses, null, 2)); };

// Contract Q8: score the unverified cage/free witnesses before sizing them. Domes are included for the same reason.
for (const [id, brief] of briefs.slice(8)) await test(`${id} initial witness (before size changes)`, () => {
  const input = seed(brief, key => reg.get(key) as any);
  try {
    const doc = buildDoc({ id: id.toLowerCase() + '-witness', ...input }, reg), m = api.measure({ ...doc, north_deg: input.north_deg }, brief);
    const result: any = { id, input, measured: m, unmet: unmet(m, brief) }; witnesses.push(result); save();
    const report = score(id, 'witness', { ...doc, brief, brief_measured: m }).reports[0]; Object.assign(result, { total: report.total, accepted: report.accepted, limited_by: report.limited_by });
  } catch (error: any) { const row = witnesses.find(x => x.id === id); if (row) row.error = error.message; else witnesses.push({ id, input, error: error.message }); }
  save();
});
for (const [id, brief] of briefs) await test(`${id} plan/build/measure/fabrication and determinism`, () => {
  let result: any = { id, brief };
  try {
    const attempt = (b: Brief) => { try { return api.plan(b); } catch (e) { if (e instanceof MassingRefusal) return e.closest; throw e; } };
    const plan = attempt(brief), second = attempt(structuredClone(brief));
    assert.equal(JSON.stringify(plan), JSON.stringify(second), 'plan is byte-identical'); assert.ok(plan.evaluations <= 6);
    Object.assign(result, { plan, measured: plan.measured, unmet: plan.unmet });
    const { profile, surface, frame, panels } = plan;
    const doc = buildDoc({ id: id.toLowerCase(), profile, surface, frame, panels }, reg), m = api.measure({ ...doc, north_deg: plan.north_deg }, brief);
    if (brief.form?.includes('ring')) {
      const supports = doc.frame.supports.map(s => s.at);
      assert.ok(supports.length >= 3, `${id}: at least three supports`);
      const a = supports[0]!, b = supports.find(p => Math.hypot(p[0] - a[0], p[1] - a[1]) > 1e-6)!;
      assert.ok(b, `${id}: distinct support positions`);
      const offset_m = Math.max(...supports.map(p => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1])));
      assert.ok(offset_m > 1e-3, `${id}: supports must not lie on one plan line`);
      const angles = supports.map(p => Math.atan2(p[1], p[0])).sort((x, y) => x - y);
      const gaps = angles.map((angle, i) => (angles[i + 1] ?? angles[0]! + 2 * Math.PI) - angle);
      assert.ok(Math.max(...gaps) < Math.PI, `${id}: supports must surround the courtyard`);
    }
    assert.equal(JSON.stringify(m), JSON.stringify(api.measure({ ...doc, north_deg: plan.north_deg }, brief)), 'measure is byte-identical');
    Object.assign(result, { plan, measured: m, unmet: unmet(m, brief) }); results.push(result); save();
    const report = score(id, 'plan', { ...doc, brief, brief_measured: m }).reports[0];
    Object.assign(result, { total: report.total, accepted: report.accepted, limited_by: report.limited_by }); save();
    assert.deepEqual(result.unmet, [], `${id} unmet requirements`); assert.ok(report.accepted && report.total >= 0.8, `${id} fabrication ${report.total}: ${report.limited_by}`);
    assert.equal(report.architecture.accepted, true, `${id}: architecture accepted`);
    const honest = report.architecture.rows.find((row: any) => row.id === 'brief-honest');
    assert.equal(honest.score, 1, `${id}: ${JSON.stringify(honest)}`);
  } catch (error: any) {
    if (!results.includes(result)) results.push(result); result.error = error.message; save();
    throw error;
  }
});
