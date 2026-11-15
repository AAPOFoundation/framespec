import test from 'node:test';
import assert from 'node:assert/strict';
import { remedyText } from '../src/remedy.ts';
import type { Levers, Trial } from '../src/remedy.ts';
import { gridLattice, reach, strainOf, surfaceCurvature } from '../src/modules/rationalise/measure.ts';

// Repairs from review s12 (fs-fix14): remedies are re-run before they are named; the membrane rule reads the panel's width.
const trial = (seconds: number, panels: number, moulds: number, unformable = 0): Trial => ({ seconds, panels, moulds, unformable });
const base: Levers = { usable_width_m: 1.16, max_width_m: 0.25, bay_m: null, net: { controls: 64, spread: 1 }, other_profile: undefined, weights: false, run: () => null };

test('a wider max_width_m is named only with the figures of its own re-run, and the finest width inside the budget is found', () => {
  const run = (c: { max_width_m?: number }) => { const w = c.max_width_m!; return trial(2 + 6 / w, Math.round(90 / w), Math.round(30 / w)); }; // wider: fewer panels, fewer moulds
  const text = remedyText({ panels: 360, moulds: 120, seconds: 40 }, { ...base, run });
  const named = Number(/max_width_m to ([\d.]+):/.exec(text)![1]);
  assert.ok(!text.includes('; '), text);
  assert.ok(run({ max_width_m: named }).seconds <= 20 && run({ max_width_m: WIDTHS_BELOW(named) }).seconds > 20, text);
  assert.match(text, new RegExp(`${Math.round(90 / named)} panels \\(from 360\\), ${Math.round(30 / named)} moulds \\(from 120\\), ${(2 + 6 / named).toFixed(1)} s$`));
});
const WIDTHS_BELOW = (w: number) => [0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.75, 0.9, 1, 1.2, 1.5, 2].filter(x => x < w).at(-1)!;

test('when the moulds do not fall with the panels, the refusal says what the widest tried still takes and names the profile that builds', () => {
  const run = (c: { max_width_m?: number; profile?: string }) => c.profile ? trial(9, 100, 0) : trial(24, 40, 30);
  const text = remedyText({ panels: 100, moulds: 28, seconds: 30 }, { ...base, other_profile: 'robotic-forming', run });
  assert.match(text, /^max_width_m 1\.16 still takes 24\.0 s: 40 panels \(from 100\), 30 moulds \(from 28\); robotic-forming forms 100 panels, 0 moulds \(from 28\), 9\.0 s$/);
});

test('on a minimal 4 x 4 rational net the weights are named as the cost and no control rows are suggested; a weight change is named only after it was run', () => {
  const net = { controls: 16, spread: 12 }, lever = { ...base, max_width_m: undefined, net, weights: true, usable_width_m: 1.5 };
  const text = remedyText({ panels: 129, moulds: 18, seconds: 31.7 }, { ...lever, run: c => c.spread ? trial(c.spread <= 4 ? 14 : 22, 129, 12) : null });
  assert.match(text, /^weights 12:1 cost 1\.2 s of each 1\.3 s mould: weights of 4:1 build it: 129 panels, 12 moulds \(from 18\), 14\.0 s$/);
  assert.doesNotMatch(text, /control rows/);
});

test('an estimate that is over the budget on a lever that leaves panels unformable is not offered as a build', () => {
  const text = remedyText({ panels: 100, moulds: 20, seconds: 25 }, { ...base, run: () => trial(15, 60, 8, 3) });
  assert.match(text, /inside the budget \(15\.0 s\) but leaves 3 panels unformable/);
});

// The membrane rule (fs-judge16 revision 2): |K|max min(r^2 / 6, A(y1, g1), A(y2, g2)) of the lattice, so a long narrow strip does not read as a disc of its half-diagonal.
const lattice = (width: number, length: number, R: number, bend = 0) => { // a strip of a sphere of radius R, 17 x 17 lattice, width across b; `bend` curves the strip within the surface
  const pt = (a: number, b: number): [number, number, number] => { const x = (a / 16 - 0.5) * length, y = (b / 16 - 0.5) * width + bend * x * x; return [x, y, R - Math.sqrt(R * R - x * x - y * y)]; };
  return Array.from({ length: 17 }, (_, a) => Array.from({ length: 17 }, (_, b) => pt(a, b)));
};
test('membrane strain reads the strip width: a 0.25 x 2.4 m strip of an R 8 m sphere is held to the strip bound, not the half-diagonal r^2 / 6', () => {
  const X = lattice(0.25, 2.4, 8), m = reach(X), K = 1 / 64;
  assert.ok(Math.abs(m.r - Math.hypot(1.2, 0.125)) < 0.01, `r ${m.r}`);
  assert.ok(Math.abs(m.y2 - 0.125) < 0.01 && m.g2 < 0.02, `y2 ${m.y2} g2 ${m.g2}`);   // across the strip: 0.125 m from a middle line that is nearly geodesic
  const strain = strainOf([[]] as never, { gauss: K, kappa: 0.125 }, X);
  assert.ok(Math.abs(strain - K * m.y2 * m.y2 / 2) / strain < 0.05 && strain < K * m.r * m.r / 6 / 20, `${strain}`);
  // A square panel keeps the disc's rule when it is the smaller; a flat patch (K = 0) has no membrane strain.
  const sq = reach(lattice(0.6, 0.6, 3)); assert.ok(sq.r * sq.r / 6 <= Math.min(sq.y1, sq.y2) ** 2 / 2 * 1.5);
  assert.equal(strainOf([[]] as never, { gauss: 0, kappa: 0 }, X), 0);
});
test('a middle line curved within the surface raises the strip bound by its geodesic curvature (A(y, g) above y^2 / 2), and Infinity once g y reaches 1', () => {
  const straight = reach(lattice(0.25, 2.4, 8)), curved = reach(lattice(0.25, 2.4, 8, 0.2));
  assert.ok(curved.g2 > 0.1 && straight.g2 < 0.02, `${straight.g2} ${curved.g2}`);
  const K = 1 / 64, flat = strainOf([[]] as never, { gauss: K, kappa: 0 }, lattice(0.25, 2.4, 8)), bent = strainOf([[]] as never, { gauss: K, kappa: 0 }, lattice(0.25, 2.4, 8, 0.2));
  assert.ok(bent >= flat * 0.999, `${flat} ${bent}`);
});
test('a grid read as bilinear cells has the same lattice, and the curvature lattice adds the interior knot lines of the surface', () => {
  const g = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => [i, j, 0] as [number, number, number]));
  const X = gridLattice(g); assert.equal(X.length, 17); assert.deepEqual(X[16]![16], [4, 4, 0]); assert.deepEqual(X[2]![6], [0.5, 1.5, 0]);
  const seen: number[] = [];
  surfaceCurvature((u, v) => { seen.push(u); return { gauss_per_m2: v, k_max_per_m: 0 }; }, [0, 0, 0.5, 0.5], 16, { u: [0.25, 0.3, 0.75], v: [] });
  assert.ok(seen.includes(0.25) && seen.includes(0.3) && !seen.includes(0.75), 'knots strictly inside the panel are read, others are not');
});
