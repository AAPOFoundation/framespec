import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDoc, registry } from '../src/design.ts';
import type { Brief, Get, Plan } from '../src/modules/massing/types.ts';
import type { Spec } from '../src/model.ts';
import { unmet } from '../src/modules/massing/types.ts';
import { MassingRefusal, plan } from '../src/modules/massing/plan.ts';
import { measure } from '../src/modules/massing/measure.ts';
import { loadContext } from '../../../judge/lib/api.mjs';
import { scoreArchitecture, scoreDesign } from '../../../judge/lib/score.mjs';

const reg = await registry(), get: Get = id => reg.get(id) as ReturnType<Get>, api = reg.get('brief').api!;
const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const thresholds = json('../../../judge/thresholds.json');
const contracts: [string, Brief][] = [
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
const spec = (id: string, p: Plan, brief: Brief): Spec => ({ id, profile: p.profile, surface: p.surface,
  frame: p.frame, panels: p.panels, north_deg: p.north_deg, brief });

for (const form of ['vault', 'shell']) for (const kind of ['window', 'skylight'] as const) {
  test(form + ' refuses punched ' + kind + ' with a cage remedy', () => {
    const b: Brief = { use: 'studio', area_m2: 28, form: [form],
      openings: [{ id: kind, kind, side: kind === 'window' ? 'e' : 'top', width_m: 1.4 }] };
    assert.throws(() => plan(b, get), /brief.openings:.*use box/);
    assert.throws(() => api.plan(b), /brief.openings:.*use box \(cage\)(?! \(cage\))/);
  });
}
test('end doors remain supported and unspecified windows still select cages', () => {
  for (const form of ['vault', 'shell']) {
    const p = api.plan({ use: 'studio', area_m2: 28, form: [form], openings: [{ id: 'door', kind: 'door', side: 'e' }] });
    assert.equal(p.surface.kind, 'extrude'); assert.deepEqual(p.unmet, []);
  }
  const p = api.plan({ use: 'studio', area_m2: 28, openings: [{ id: 'window', kind: 'window', side: 'e', width_m: 1.4 }] });
  assert.equal(p.surface.kind, 'cage'); assert.deepEqual(p.unmet, []);
});

const unseen = Object.values(json('../../../judge/ab/brief-tasks-unseen.json')).flat() as { id: string; expected_brief: Brief }[];
for (const id of ['U36', 'U37', 'U04', 'U21', 'U42']) test(id + ' passes independent end-to-end architecture and fabrication scoring', async () => {
  const b = unseen.find(t => t.id === id)!.expected_brief, p = api.plan(b) as Plan;
  assert.deepEqual(p.unmet, []); assert.ok(p.evaluations <= 6);
  const d = buildDoc(spec(id.toLowerCase(), p, b), reg);
  assert.deepEqual(unmet(d.brief_measured!, b), []);
  const ctx = loadContext({ profile: d.profile, thresholds });
  const architecture = await scoreArchitecture(d, ctx), fabrication = await scoreDesign(d, ctx);
  assert.equal(architecture.accepted, true, JSON.stringify(architecture.limited_by));
  assert.equal(architecture.rows.find((r: any) => r.id === 'brief-floor-area').score, 1);
  assert.ok(architecture.rows.every((r: any) => r.status !== 'error' && (r.status === 'n/a' || r.score === 1)));
  assert.equal(fabrication.accepted, true, JSON.stringify(fabrication.limited_by));
  assert.ok(fabrication.rows.every((r: any) => r.status !== 'error'));
});

for (const [id, b] of contracts) test(id + ' contract remains deterministic and fully measured', () => {
  const p = plan(b, get);
  assert.deepEqual(unmet(p.measured, b), []); assert.ok(p.evaluations <= 6);
  assert.deepEqual(p, plan(structuredClone(b), get));
});

test('B01 height, turn, grow and recovery steering preserves the merged brief', () => {
  let b = contracts[0]![1], p = plan(b, get), previous = spec('steering', p, b);
  for (const patch of [{ headroom_m: 2.7 }, { openings: [{ id: 'door', side: 'e' }] }, { area_m2: 48 }, { area_m2: 40 }]) {
    b = api.merge(b, patch); p = plan(b, get, previous);
    assert.deepEqual(p.unmet, []); assert.ok(p.evaluations <= 6);
    previous = spec('steering', p, b);
  }
});

test('dome steering applies a new ceiling and a newly requested skylight', () => {
  const b: Brief = { use: 'room', area_m2: 20, form: ['dome'], openings: [{ id: 'door', kind: 'door', side: 'w' }] };
  const first = plan(b, get), next = { ...b, height_max_m: 3.4 };
  const p = plan(next, get, spec('dome-before', first, b));
  assert.deepEqual(p.unmet, []); assert.ok(p.measured.height_m <= 3.405);
  const sky: Brief = { ...next, openings: [...b.openings!, { id: 'skylight', kind: 'skylight', side: 'top' }] };
  assert.deepEqual(plan(sky, get, spec('dome-after', p, next)).unmet, []);
});

const corpus = json('../../../research/messy-brief-corpus.json').items;
for (const id of ['mixed-imperial-casual-b1-01', 'mixed-imperial-casual-b1-06', 'courtyards-rings-domes-b2-04',
  'boundary-precision-b2-07', 'freeform-and-sites-b1-01', 'freeform-and-sites-b1-10']) {
  test(id + ' converges within six evaluations and builds for independent scoring', async () => {
    const b = api.merge(undefined, corpus.find((x: any) => x.id === id).call_brief), p = plan(b, get);
    assert.deepEqual(p.unmet, []); assert.ok(p.evaluations <= 6);
    const d = buildDoc(spec(id, p, b), reg), ctx = loadContext({ profile: d.profile, thresholds });
    assert.deepEqual(unmet(d.brief_measured!, b), []);
    assert.equal((await scoreArchitecture(d, ctx)).accepted, true);
    assert.equal((await scoreDesign(d, ctx)).accepted, true);
  });
}

test('fast search returns bit-identical accepted and closest-refusal plans', () => {
  const full: typeof measure = (doc, b, deps) => measure(doc, b, deps);
  const attempt = (b: Brief, read?: typeof measure) => {
    try { return { accepted: true, plan: plan(b, get, undefined, read) }; }
    catch (error) { assert.ok(error instanceof MassingRefusal); return { accepted: false, plan: error.closest }; }
  };
  const cases: Brief[] = [contracts[12]![1], contracts[16]![1], contracts[23]![1],
    { use: 'room', area_m2: 20, form: ['box'], site: { size_m: [2, 2] }, openings: [{ id: 'window', kind: 'window', side: 'n', width_m: 6 }] }];
  let accepted = 0, refused = 0;
  for (const b of cases) {
    const fast = attempt(b); assert.deepEqual(fast, attempt(b, full));
    if (fast.accepted) accepted++; else refused++;
    assert.ok(fast.plan.evaluations <= 6);
  }
  assert.ok(accepted > 0 && refused > 0);
});

test('lantern with top skylight places skylight on adjacent bay instead of crashing on extruded cap', () => {
  const b: Brief = { use: 'studio', area_m2: 24, headroom_m: 2.4, form: ['lantern'],
    openings: [{ id: 'door', kind: 'door', side: 's' }, { id: 'window', kind: 'window', side: 'e' }, { id: 'skylight', kind: 'skylight', side: 'top' }] };
  const p = plan(b, get);
  assert.deepEqual(p.unmet, []); assert.ok(p.evaluations <= 6);
  const d = buildDoc(spec('lantern-skylight', p, b), reg);
  assert.deepEqual(unmet(d.brief_measured!, b), []);
});

for (const item of corpus.filter((x: any) => x.category === 'refusal-traps' && x.expect_refusal)) {
  test(item.id + ' remains refused', () => {
    assert.throws(() => { const b = api.merge(undefined, item.call_brief); api.plan(b); });
  });
}
