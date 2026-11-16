// Cage design documents for the design rows of fs-judge19 (cage-honest, cage-inputs, cage-curvature-flagged), written by the
// judge's own replay and measurements (lib/cage.mjs buildCage, cageMeasure): the surface and its measurements only, with no
// members or panels, which is what fs-cage-core makes. `node fixtures/build-cage.mjs` rewrites them; the selftest sentinel
// `cage-fixtures-current` (cageFixtureErrors) fails when a saved document differs from what this file builds.
//   base/cage-torus.json         closed torus 6 x 4, R 6 m, r 2 m: one handle, no opening, no irregular vertex
//   base/cage-open-bottom.json   box 9 x 6 x 3 m at 3, 2, 1 with bottom-* removed: one opening on a regular boundary
//   base/cage-skylight.json      box 9 x 9 x 6 m at 3, 3, 2 with top-1-1 removed: one opening with irregular corners
//   absurd/cage-no-faces.json    the open-bottom box recorded with every face removed (inputs the contract refuses)
//   base/cage-*-framed.json      fs-judge20: the open box (3 cells per edge class), the torus (4) and the skylight (2), framed and
//                                panelled by framedCage below, for the existing rows that learnt the cage
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JUDGE } from '../lib/api.mjs';
import { adjacency, buildCage, cageMeasure, evaluate, meshOf, REFERENCE_CAGES } from '../lib/cage.mjs';
import { memberGeom, panelGeom } from '../lib/geom.mjs';
const root = join(JUDGE, 'fixtures', 'design');
const doc = (id, surface) => ({ framespec: 1, id, units: { length: 'm', section: 'mm', mass: 'kg', force: 'kN' }, region: 'AU',
  surface: { ...surface, cage: buildCage(surface) }, measurements: cageMeasure(surface),
  loads: { preliminary: true, roof_live_kpa: 0.25 }, notice: 'Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.' });
// fs-judge20: a cage framed and panelled in the contract's section 6 form, by the judge's own evaluator (lib/cage.mjs evaluate).
// Every edge class is cut into `n` cells (one count for the whole cage, so lines meet across every face edge), every line is a
// rib, and the members are one per cage edge (`edge: [a, b]`, a < b) and one per interior line of each face (`face`, `line`),
// each a spline through limit points at four steps per cell. Supports hold every node within 0.05 m of the lowest node
// (contract section 6, `low`), connections are recorded at the face lattice points, and each cell is one double panel with
// `face`, `uv` and the 5 x 5 grid of limit points.
const C4 = [[0, 0], [1, 0], [1, 1], [0, 1]], rnd = p => p.map(x => +x.toFixed(9));
export function framedCage(id, surface, n = 2) {
  const d = doc(id, surface), cage = d.surface.cage, mesh = meshOf(cage), adj = adjacency(mesh), S = (f, s, t) => rnd(evaluate(mesh, f, s, t).p);
  const members = [], at = new Map(), node = (p, mid) => { const k = p.map(x => x.toFixed(6)).join(','); if (!at.has(k)) at.set(k, { p, members: new Set() }); at.get(k).members.add(mid); };
  const spline = (id, path, extra) => { const m = { id, role: 'rib', section: 'CHS88.9x4.0', shape: 'spline', approval: 'engineer', ...extra, start: path[0], end: path.at(-1), path };
    m.length_m = +memberGeom(m, 8).length.toFixed(6); members.push(m); return m; };
  const steps = 4 * n, lerp = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  for (const [k, on] of [...adj.edges].sort((x, y) => x[0] - y[0])) { const { f, k: e } = on[0], cyc = mesh.F[f], a = cyc[e], b = cyc[(e + 1) % 4];
    const path = Array.from({ length: steps + 1 }, (_, q) => S(f, ...lerp(C4[e], C4[(e + 1) % 4], q / steps))), m = spline(`E${a}-${b}`, a < b ? path : path.reverse(), { edge: [Math.min(a, b), Math.max(a, b)] });
    for (let q = 0; q <= steps; q += 4) node(m.path[q], m.id); }
  cage.faces.forEach((face, f) => { for (const dir of ['s', 't']) for (let i = 1; i < n; i++) { const c = i / n;
    const m = spline(`${face.id}:${dir}${i}`, Array.from({ length: steps + 1 }, (_, q) => (dir === 's' ? S(f, q / steps, c) : S(f, c, q / steps))), { face: face.id, line: { dir, at: c } });
    for (let q = 0; q <= steps; q += 4) node(m.path[q], m.id); } });
  const nodes = [...at.values()], low = Math.min(...nodes.map(x => x.p[2]));
  const items = []; cage.faces.forEach((face, f) => { for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const uv = [i / n, j / n, (i + 1) / n, (j + 1) / n];
    const grid = Array.from({ length: 5 }, (_, a) => Array.from({ length: 5 }, (_, b) => S(f, uv[0] + (uv[2] - uv[0]) * a / 4, uv[1] + (uv[3] - uv[1]) * b / 4)));
    const p = { id: `P${items.length + 1}`, type: `T${items.length + 1}`, kind: 'double', face: face.id, uv, grid }; p.area_m2 = +panelGeom(p).area.toFixed(6); items.push(p); } });
  return { ...d, frame: { rules: { rib_spacing_m: 1.5 }, members, supports: nodes.filter(x => x.p[2] <= low + 0.05).map(x => ({ at: x.p })) },
    panels: { sheet: 'AL5005-3.0-1500x3600', joint_m: 0.01, items }, connections: nodes.map((x, k) => ({ id: `C${k + 1}`, members: [...x.members].sort(), at: x.p, type: 'unresolved' })) };
}
export function buildCageFixtures() {
  const out = {}, save = (dir, d) => { out[`${dir}/${d.id}.json`] = d; };
  save('base', doc('cage-torus', REFERENCE_CAGES['torus-6x4']));
  save('base', doc('cage-open-bottom', REFERENCE_CAGES['box-3-2-1-open-bottom']));
  save('base', doc('cage-skylight', REFERENCE_CAGES['box-3-3-2-skylight']));
  // fs-judge20: framed and panelled (framedCage): the open box at 3 cells per edge class, the torus at 4, the skylight at 2
  save('base', framedCage('cage-open-bottom-framed', REFERENCE_CAGES['box-3-2-1-open-bottom'], 3));
  save('base', framedCage('cage-torus-framed', REFERENCE_CAGES['torus-6x4'], 4));
  save('base', framedCage('cage-skylight-framed', REFERENCE_CAGES['box-3-3-2-skylight'], 2));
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
