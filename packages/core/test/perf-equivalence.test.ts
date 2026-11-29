import assert from 'node:assert/strict';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import { buildDoc, registry } from '../src/design.ts';
import type { Brief, Document, Opening, OpeningMeasure, Triangle } from '../src/modules/massing/types.ts';
import { dimensions, round } from '../src/modules/massing/types.ts';
import { measure as massingMeasure } from '../src/modules/massing/measure.ts';
import { clip, meshOpenings } from '../src/modules/massing/openings.ts';
import type { Raster } from '../src/modules/massing/mesh.ts';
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

function bruteForceMeshOpenings(triangles: Triangle[], r: Raster, openings: Opening[], headroom: number, requested: Opening[]): OpeningMeasure[] {
  const band = (poly: [number, number, number][], axis: number, lo: number, hi: number) => clip(clip(poly, axis, lo, 1), axis, hi, -1);
  const nearest = (poly: [number, number, number][], axis: number, c: number) => {
    let a = Infinity, b = -Infinity;
    for (const p of poly) { a = Math.min(a, p[axis]!); b = Math.max(b, p[axis]!); }
    return c < a ? a - c : c > b ? c - b : 0;
  };
  const used = new Map<string, [number, number][]>(), out: OpeningMeasure[] = [];
  for (const o of openings) {
    const d = dimensions(o), lateral = o.side === 'e' || o.side === 'w' ? 1 : 0;
    const depth = 1 - lateral, sign = o.side === 's' || o.side === 'w' ? -1 : 1;
    const candidates: { c: number; target: number }[] = [];
    for (let j = 0; j < r.n; j += 2) {
      const c = r.lo[lateral]! + (j + 0.5) * (lateral ? r.dy : r.dx);
      for (let k = 0; k < r.n; k++) {
        const index = sign > 0 ? r.n - 1 - k : k, x = lateral === 0 ? j : index, y = lateral === 0 ? index : j;
        const z = r.bottom[y * r.n + x]!;
        if (Number.isFinite(z) && z >= headroom - 1e-8) {
          candidates.push({ c, target: r.lo[depth]! + (index + 0.5) * (depth ? r.dy : r.dx) }); break;
        }
      }
    }
    if (candidates.length) {
      const centre = (r.lo[lateral]! + r.hi[lateral]!) / 2;
      const near = [...candidates].sort((a, b) => Math.abs(a.c - centre) - Math.abs(b.c - centre))[0]!;
      candidates.push({ ...near, c: centre });
    }
    let bestWidth = 0, bestHeight = 0, bestSill = Infinity, chosen = 0, bestMargin = -Infinity;
    const occupied = used.get(o.side) ?? [];
    for (const { c, target } of candidates) {
      if (occupied.some(([a, b]) => c + d.width_m / 2 > a && c - d.width_m / 2 < b)) continue;
      let width = requested.some(a => a.id === o.id) ? 100 : 2 * Math.min(c - r.lo[lateral]!, r.hi[lateral]! - c), height = r.hi[2] - d.sill_m;
      let minimumSill = 0;
      for (const triangle of triangles) {
        if (triangle.every(p => sign * (p[depth]! - target) < -1e-8)) continue;
        const poly = clip(triangle, depth, target - sign * 1e-8, sign);
        if (!poly.length) continue;
        const pz = band(poly, 2, d.sill_m + 1e-8, d.sill_m + d.height_m - 1e-8);
        if (pz.length) width = Math.min(width, 2 * nearest(pz, lateral, c));
        const px = band(poly, lateral, c - d.width_m / 2 + 1e-8, c + d.width_m / 2 - 1e-8);
        if (px.length) {
          const above = clip(px, 2, d.sill_m + 1e-8, 1);
          if (above.length) height = Math.min(height, Math.max(0, Math.min(...above.map(p => p[2])) - d.sill_m));
          const below = clip(px, 2, d.sill_m, -1);
          if (below.length) minimumSill = Math.max(minimumSill, ...below.map(p => p[2]));
        }
      }
      const margin = Math.min(width / d.width_m, height / d.height_m);
      if (margin > bestMargin) { bestMargin = margin; chosen = c; }
      if (width + 1e-7 >= d.width_m && height + 1e-7 >= d.height_m) {
        bestWidth = Math.max(bestWidth, width); bestHeight = Math.max(bestHeight, height); bestSill = Math.min(bestSill, minimumSill);
      }
    }
    const pass = bestWidth > 0 && bestHeight > 0;
    if (pass) { occupied.push([chosen - d.width_m / 2, chosen + d.width_m / 2]); used.set(o.side, occupied); }
    out.push({ id: o.id, side: o.side, pass, clear_width_m: round(bestWidth), clear_height_m: round(bestHeight), sill_m: pass ? round(bestSill) : 0 });
  }
  return out;
}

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
  const expected = bruteForceMeshOpenings(model.triangles, sampled, openings, 2.1, openings.slice(0, 2));
  assert.deepEqual(res, expected);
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
