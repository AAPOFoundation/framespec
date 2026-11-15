// Cage design documents for the design rows of fs-judge19 (cage-honest, cage-inputs, cage-curvature-flagged), written by the
// judge's own replay and measurements (lib/cage.mjs buildCage, cageMeasure): the surface and its measurements only, with no
// members or panels, which is what fs-cage-core makes. `node fixtures/build-cage.mjs` rewrites them; the selftest sentinel
// `cage-fixtures-current` (cageFixtureErrors) fails when a saved document differs from what this file builds.
//   base/cage-torus.json         closed torus 6 x 4, R 6 m, r 2 m: one handle, no opening, no irregular vertex
//   base/cage-open-bottom.json   box 9 x 6 x 3 m at 3, 2, 1 with bottom-* removed: one opening on a regular boundary
//   base/cage-skylight.json      box 9 x 9 x 6 m at 3, 3, 2 with top-1-1 removed: one opening with irregular corners
//   absurd/cage-no-faces.json    the open-bottom box recorded with every face removed (inputs the contract refuses)
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JUDGE } from '../lib/api.mjs';
import { buildCage, cageMeasure, REFERENCE_CAGES } from '../lib/cage.mjs';
const root = join(JUDGE, 'fixtures', 'design');
const doc = (id, surface) => ({ framespec: 1, id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, region: 'AU',
  surface: { ...surface, cage: buildCage(surface) }, measurements: cageMeasure(surface),
  loads: { preliminary: true, roof_live_kpa: 0.25 }, notice: 'Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.' });
export function buildCageFixtures() {
  const out = {}, save = (dir, d) => { out[`${dir}/${d.id}.json`] = d; };
  save('base', doc('cage-torus', REFERENCE_CAGES['torus-6x4']));
  save('base', doc('cage-open-bottom', REFERENCE_CAGES['box-3-2-1-open-bottom']));
  save('base', doc('cage-skylight', REFERENCE_CAGES['box-3-3-2-skylight']));
  const none = structuredClone(out['base/cage-open-bottom.json']); none.id = 'cage-no-faces'; none.surface.remove = ['*']; none.surface.cage.faces = [];
  save('absurd', none);
  return out;
}
export function cageFixtureErrors() {
  return Object.entries(buildCageFixtures()).filter(([name, d]) => { try { return JSON.stringify(d) !== JSON.stringify(JSON.parse(readFileSync(join(root, name)))); } catch { return true; } }).map(([name]) => name);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const [name, d] of Object.entries(buildCageFixtures())) writeFileSync(join(root, name), JSON.stringify(d, null, 1) + '\n');
}
