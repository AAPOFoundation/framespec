import test from 'node:test';
import assert from 'node:assert/strict';
import cage from '../../core/src/modules/cage/module.ts';
import { createSurface } from '../../core/src/modules/cage/surface.ts';

const box = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 3, 3], remove: ['bottom-*', 'x1-1-0', 'x1-1-1'] };
const lantern = { ...box, extrude: [{ faces: ['top-1-1'], by_m: 1.2, scale: 1 }], crease: ['top-1-1'] };
const torus = { kind: 'cage', torus_m: [6, 2], divisions: [6, 4] };

test('position-only sampling is byte-identical to the full jet on building faces, edges and corners', () => {
  for (const input of [box, lantern, torus]) {
    const built = cage.api.cage(input), surface = createSurface(built);
    for (const face of built.faces) {
      const f = surface.faceIndex(face.id), point = cage.api.facePoint(input, face.id);
      for (const [s, t] of [[0, 0], [1, 1], [0.5, 0], [0.3, 0.7], [0.5, 0.5]]) {
        const expected = surface.jet(f, s!, t!).p;
        assert.deepEqual(surface.point(f, s!, t!), expected);
        assert.deepEqual(point(s!, t!), expected);
        assert.deepEqual(cage.probes['cage.point']({ surface: input, face: face.id, at: [s, t] }), expected);
      }
    }
  }
});

test('sampling keeps separate surfaces and returns independent points', () => {
  const face = 'top-1-1', first = cage.api.facePoint(box, face), second = cage.api.facePoint(lantern, face);
  const a = first(0.3, 0.7), b = second(0.3, 0.7);
  assert.notDeepEqual(a, b);
  a[2] = -100;
  assert.deepEqual(first(0.3, 0.7), cage.probes['cage.point']({ surface: box, face, at: [0.3, 0.7] }));
  assert.deepEqual(second(0.3, 0.7), b);
});
