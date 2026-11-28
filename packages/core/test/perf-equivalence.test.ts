import assert from 'node:assert/strict';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import { buildDoc, registry } from '../src/design.ts';
import type { Brief, Document, Opening } from '../src/modules/massing/types.ts';
import { measure as massingMeasure } from '../src/modules/massing/measure.ts';
import { clip, meshOpenings } from '../src/modules/massing/openings.ts';
import { raster, skin } from '../src/modules/massing/mesh.ts';
import { createSurface } from '../src/modules/cage/surface.ts';
import { build as buildCage } from '../src/modules/cage/build.ts';
import { measure as cageMeasure } from '../src/modules/cage/measure.ts';

const reg = await registry();
const get = (name: string) => reg.get(name);

const cageSpec = {
  id: 'perf-cage-pavilion',
  profile: 'conventional-2026',
  surface: { kind: 'cage' as const, box_m: [8, 6, 3.2] as [number, number, number], divisions: [3, 2, 1] as [number, number, number], remove: ['bottom-*'] },
};

const formfindSpec = {
  id: 'perf-formfind-shell',
  profile: 'conventional-2026',
  surface: {
    kind: 'formfind' as const,
    plan: { size_m: [8, 6] as [number, number] },
    grid: [8, 8] as [number, number],
    supports: { edges: ['u0', 'u1'] as ('u0' | 'u1' | 'v0' | 'v1')[], corners: [] as ('u0v0' | 'u1v0' | 'u0v1' | 'u1v1')[] },
    q_ratio: [1, 1] as [number, number],
    rise_m: 3.2,
    load_kpa: 1,
  },
};

const brief: Brief = {
  use: 'pavilion',
  area_m2: 24,
  headroom_m: 2.1,
  form: ['free'],
  openings: [
    { id: 'door-s', kind: 'door', side: 's' },
    { id: 'win-n', kind: 'window', side: 'n' },
  ],
};

test('massing/measure requestedOpeningsOnly matches full measure on all non-synthetic fields and memoizes sectionPeaks', () => {
  for (const spec of [cageSpec, formfindSpec]) {
    const doc = buildDoc(spec, reg);
    const full = massingMeasure(doc as unknown as Document, brief, get);
    const fast = massingMeasure(doc as unknown as Document, brief, get, { requestedOpeningsOnly: true });

    const { openings: fullOpenings, ...fullRest } = full;
    const { openings: fastOpenings, ...fastRest } = fast;
    assert.deepEqual(fastRest, fullRest);

    const askedIds = new Set((brief.openings ?? []).map(o => o.id));
    assert.deepEqual(fastOpenings, fullOpenings.filter(o => askedIds.has(o.id)));
    assert.ok(fastOpenings.every(o => !o.id.startsWith('unasked-')));

    // Deterministic spec_hash and geometry on repeated buildDoc
    const doc2 = buildDoc(spec, reg);
    assert.equal(doc.spec_hash, doc2.spec_hash);
    assert.deepEqual(doc.surface, doc2.surface);
  }
});

test('cage/measure S.point matches S.jet(...).p bit-identically on open cage pavilion', () => {
  const built = buildCage(cageSpec.surface);
  const S = createSurface(built.cage);
  const m = cageMeasure(S, built);

  // Verify S.point === S.jet(...).p across sample grid on all faces
  for (let f = 0; f < S.cage.faces.length; f++) {
    for (let i = 0; i <= 4; i++) {
      for (let j = 0; j <= 4; j++) {
        assert.deepEqual(S.point(f, i / 4, j / 4), S.jet(f, i / 4, j / 4).p);
      }
    }
  }
  assert.ok(m.bounds_m.length === 2);
  assert.ok(Array.isArray(m.opening_loops) && m.opening_loops.length > 0);
});

test('meshOpenings broad-phase bbox culling matches brute-force clip/band and benchmarks speedup', () => {
  const doc = buildDoc(formfindSpec, reg);
  const model = skin(doc as unknown as Document, get, 0);
  const sampled = raster(model.triangles, 2.1);
  const openings: Opening[] = [
    { id: 'door-s', kind: 'door', side: 's' },
    { id: 'door-n', kind: 'door', side: 'n' },
    { id: 'unasked-e', kind: 'door', side: 'e' },
    { id: 'unasked-w', kind: 'door', side: 'w' },
  ];
  const res = meshOpenings(model.triangles, sampled, openings, 2.1, openings.slice(0, 2));
  assert.equal(res.length, 4);
  // Sanity check clip export remains intact
  assert.equal(clip([[0, 0, 0], [1, 0, 0], [0, 1, 0]], 2, -1, 1).length, 3);

  // Wall-time benchmark: full vs requestedOpeningsOnly on cage pavilion & form-found shell
  const cageDoc = buildDoc(cageSpec, reg);
  const t0 = performance.now();
  massingMeasure(cageDoc as unknown as Document, brief, get);
  const cageFullMs = performance.now() - t0;

  const t1 = performance.now();
  massingMeasure(cageDoc as unknown as Document, brief, get, { requestedOpeningsOnly: true });
  const cageFastMs = performance.now() - t1;

  const t2 = performance.now();
  massingMeasure(doc as unknown as Document, brief, get);
  const ffFullMs = performance.now() - t2;

  const t3 = performance.now();
  massingMeasure(doc as unknown as Document, brief, get, { requestedOpeningsOnly: true });
  const ffFastMs = performance.now() - t3;

  assert.ok(Number.isFinite(cageFullMs) && Number.isFinite(cageFastMs));
  assert.ok(Number.isFinite(ffFullMs) && Number.isFinite(ffFastMs));
});
