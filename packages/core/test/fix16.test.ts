import test from 'node:test';
import assert from 'node:assert/strict';
import { surfaceCurvature } from '../src/modules/rationalise/measure.ts';

// Review s13 (fs-fix16): the bending curvature is read on the interior knot lines as the Gaussian curvature is, so a ridge that sits on a knot between two lattice
// columns is not read low (13.4 % at a 0.17 m ridge: a panel the product cold-bent at 0.00192 the judge rejects at 0.00221).
test('the principal curvature is read on the knot lines, not only on the lattice', () => {
  // A ridge on u = 0.3, which falls between the lattice columns 0.28125 and 0.3125 of a 16-step lattice over [0, 0.5].
  const ridge = (u: number) => 1 / (0.17 + 8 * Math.abs(u - 0.3));
  const curvature = (u: number) => ({ gauss_per_m2: 0, k_max_per_m: ridge(u) });
  const lattice = surfaceCurvature(curvature, [0, 0, 0.5, 0.5], 16)!, knotted = surfaceCurvature(curvature, [0, 0, 0.5, 0.5], 16, { u: [0.3], v: [] })!;
  assert.ok(Math.abs(knotted.kappa - 1 / 0.17) < 1e-9, `${knotted.kappa}`);
  assert.ok(lattice.kappa < 0.9 * knotted.kappa, `the lattice alone reads ${lattice.kappa} of ${knotted.kappa}`);
  // Knots outside the panel are not read, and a panel with no knot reads as before.
  assert.equal(surfaceCurvature(curvature, [0, 0, 0.25, 0.5], 16, { u: [0.3], v: [] })!.kappa, surfaceCurvature(curvature, [0, 0, 0.25, 0.5], 16)!.kappa);
});
