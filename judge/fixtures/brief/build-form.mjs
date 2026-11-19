// fs-judge39 fixtures: geometry transcribed from RECIPES.md and analytic witnesses, never imported from product code.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { measureForm } from '../../lib/brief.mjs';
import { recordOf, SURFACES, SYNTHETIC } from '../build-brief.mjs';
const root = new URL('./', import.meta.url);
const rect = (x0, y0, x1, y1, z) => [[[x0, y0, z], [x1, y0, z], [x1, y1, z]], [[x0, y0, z], [x1, y1, z], [x0, y1, z]]];
const wall = (x0, y0, x1, y1, z0, z1) => [[[x0, y0, z0], [x1, y1, z0], [x1, y1, z1]], [[x0, y0, z0], [x1, y1, z1], [x0, y0, z1]]];
export const lantern = () => ({ kind: 'triangles', triangles: [...SYNTHETIC.BX().triangles.slice(0, 8),
  ...rect(-3, -2, -1, 2, 3), ...rect(1, -2, 3, 2, 3), ...rect(-1, -2, 1, -1, 3), ...rect(-1, 1, 1, 2, 3), ...rect(-1, -1, 1, 1, 4.2),
  ...wall(-1, -1, 1, -1, 3, 4.2), ...wall(1, -1, 1, 1, 3, 4.2), ...wall(1, 1, -1, 1, 3, 4.2), ...wall(-1, 1, -1, -1, 3, 4.2)] });
export const torus = () => ({ kind: 'revolve', sweep_deg: 360, profile: { start: [5, 1.5], segments: [
  { to: [3.5, 3], radius_m: 1.5, bulge: 'right' }, { to: [2, 1.5], radius_m: 1.5, bulge: 'right' },
  { to: [3.5, 0], radius_m: 1.5, bulge: 'right' }, { to: [5, 1.5], radius_m: 1.5, bulge: 'right' }] } });
export const free = () => ({ kind: 'patch', control: [[0, 1, 1, 0], [1, 3, 3, 1], [1, 3, 3, 1], [0, 1, 1, 0]].map((r, i) => r.map((z, j) => [i * 2, j * 2, z])) });
export const roof = () => ({ kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1], remove: ['bottom-*'], extrude: [{ faces: ['top-*'], by_m: 1.2, scale: 0.5 }], crease: ['top-*'] });
export const bump = () => {
  // A reachable bicubic patch with a local bump on an otherwise flat 6 x 6 m roof. Greville positions reproduce x/y exactly.
  const n = 19, knots = [...Array(4).fill(0), ...Array.from({ length: n - 4 }, (_, i) => (i + 1) / (n - 3)), ...Array(4).fill(1)];
  const x = i => 6 * (knots[i + 1] + knots[i + 2] + knots[i + 3]) / 3 - 3;
  return { kind: 'patch', control: Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => [x(i), x(j), 3 + (i === 9 && j === 9 ? 0.675 : 0)])) };
};
const doc = (id, surface, form, note) => ({ framespec: 1, id, units: { length: 'm', section: 'mm' }, surface, brief: { use: 'pavilion', headroom_m: 2.1, form }, notes: [note] });
export function formDocuments() {
  const b13 = { kind: 'patch', control: Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) => {
    const x = -Math.sqrt(30) / 2 + Math.sqrt(30) * i / 3, y = -Math.sqrt(30) / 2 + Math.sqrt(30) * j / 3; return [x, y, 2.7 + 0.8 * x * y / 7.5]; })) };
  return {
    'free-recipe': doc('free-recipe', free(), ['free'], 'RECIPES.md Free geometry; control net at [0,2,4,6] in both plan axes.'),
    'cone-recipe': doc('cone-recipe', { kind: 'revolve', sweep_deg: 360, profile: { start: [3, 0], segments: [{ to: [1, 1.5] }] } }, ['shell'], 'RECIPES.md Cone; single-curved, shell yes; dome no (not a synclastic cap).'),
    'roof-recipe': doc('roof-recipe', roof(), ['lantern'], 'RECIPES.md Roof; raised creased top, lantern yes.'),
    'free-b13': doc('free-b13', b13, ['free', 'shell'], 'B13-style free pavilion: 30 m2 plan, saddle from 1.9 to 3.5 m; an independent free-shell witness, not a captured massing result.'),
    'dome-witness': doc('dome-witness', SURFACES.D4(), ['dome'], 'Closed-form hemisphere of radius 4 m: rotational fit and synclastic share both 1.'),
    'box-witness': doc('box-witness', SYNTHETIC.BX(), ['box'], 'Synthetic BX: 6 x 4 x 3 m open-bottom box, 60 m2 walls / 84 m2 skin.'),
    'lantern-witness': doc('lantern-witness', lantern(), ['lantern'], 'Synthetic BL: 2 x 2 m top at 4.2 m, 6 x 4 m roof at 3 m.'),
    'ring-witness': doc('ring-witness', torus(), ['ring'], 'TR: major radius 3.5 m, tube radius 1.5 m; plan hole 4 pi m2.'),
    'annular-roof': doc('annular-roof', { kind: 'revolve', sweep_deg: 360, profile: { start: [2, 3], segments: [{ to: [5, 3] }] } }, ['ring'], 'An open annular roof has a plan hole but no closed-surface genus; binding handle decision.'),
    'flat-roof': doc('flat-roof', { kind: 'patch', control: [0, 2, 4, 6].map(x => [0, 2, 4, 6].map(y => [x, y, 3])) }, ['low'], 'Flat roof with no curved skin.'),
    'absurd/free-plain-extrusion': doc('free-plain-extrusion', SURFACES.VR(), ['free'], 'Seed: ask free on a plain extrusion; single-curved share 1, double-curved share 0.'),
    'absurd/dome-one-bump': doc('dome-one-bump', bump(), ['dome'], 'Seed: one local bump on flat skin; most skin is not synclastic, so dome fails.'),
    'absurd/free-one-bump': doc('free-one-bump', bump(), ['free'], 'Seed: one local bump cannot make half the skin double-curved.'),
    'absurd/ring-no-hole': doc('ring-no-hole', SURFACES.D4(), ['ring'], 'Seed: solid covered plan, no courtyard.'),
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const write = (name, d) => writeFileSync(new URL(name + '.json', root), JSON.stringify(d, null, 1) + '\n');
  for (const [name, d] of Object.entries(formDocuments())) {
    d.brief_measured = { ...recordOf(d), ...measureForm(d) };
    // Known-bad documents record the false claim too, so brief-honest rejects them despite the form row's zero weight.
    if (name.startsWith('absurd/')) for (const w of d.brief.form) d.brief_measured.form[w] = true;
    write(name, d);
  }
  // Preserve the older closed-form M1..M8 records; add only the new form record where the original brief asked a word.
  for (const name of ['vault-v3', 'absurd/area-under-1p2']) {
    const d = JSON.parse(readFileSync(new URL(name + '.json', root), 'utf8')); Object.assign(d.brief_measured, measureForm(d)); write(name, d);
  }
}
