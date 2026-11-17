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
import { adjacency, buildCage, cageMeasure, CONTRACT_CAGES, evaluate, meshOf, REFERENCE_CAGES } from '../lib/cage.mjs';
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
// fs-judge25: node records (wave2-plan.md section 2) written by a reader of the members' own path points, coded apart from the
// row's lib/frame.mjs pairAngle so that a fixture does not agree with the judge by sharing its code: the joint is the path
// path point nearest the connection, within 1e-6 m (framedCage and the product record connections at path points), each side walks the path by index and finds the point at
// straight-line distance d0 by bisection on the first segment that leaves the sphere, and the angle is acos of the clamped dot
// product. `vertexOnly` instead takes the first path vertex at or beyond d0 with no interpolation (a cruder reader, kept to
// measure how far a product's reading may drift from the judge's). rho is the circumscribed radius of the section.
const rhoOf = s => { const c = /^CHS([\d.]+)x/.exec(s); if (c) return +c[1] / 2000; const b = /^[A-Z]+([\d.]+)x([\d.]+)x/.exec(s); return Math.hypot(+b[1], +b[2]) / 2000; };
function sideDir(path, i, step, d0, vertexOnly) {
  const o = path[i], far = p => Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2]);
  for (let k = i + step; k >= 0 && k < path.length; k += step) { if (far(path[k]) < d0) continue;
    let p = path[k]; if (!vertexOnly) { const a = path[k - step]; let lo = 0, hi = 1; for (let it = 0; it < 200; it++) { const m = (lo + hi) / 2, q = a.map((x, j) => x + (path[k][j] - x) * m); if (far(q) < d0) lo = m; else hi = m; }
      p = a.map((x, j) => x + (path[k][j] - x) * hi); }
    const v = p.map((x, j) => x - o[j]), l = Math.hypot(...v); return v.map(x => x / l); }
  return null;
}
export function nodeRecord(members, at, { minDeg = 30, tol = 0.01, vertexOnly = false, raw = false } = {}) {   // raw: the reading at any angle
  let deg = null, zone = -Infinity;
  for (let x = 0; x < members.length; x++) for (let y = x + 1; y < members.length; y++) {
    const A = members[x], B = members[y], ra = rhoOf(A.section), rb = rhoOf(B.section), d0 = ra + rb, dirs = m => { let i = -1, best = 1e-6; m.path.forEach((p, k) => { const e = Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]); if (e <= best) { best = e; i = k; } });
      return i < 0 ? [] : [sideDir(m.path, i, 1, d0, vertexOnly), sideDir(m.path, i, -1, d0, vertexOnly)].filter(Boolean); };
    let t = null; for (const u of dirs(A)) for (const v of dirs(B)) { const c = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))) * 180 / Math.PI; if (t === null || c < t) t = c; }
    if (t !== null && (deg === null || t < deg)) deg = t;
    zone = Math.max(zone, t !== null && t >= minDeg && t < 60 ? d0 / (2 * Math.sin(t * Math.PI / 360)) + tol : d0 + tol);
  }
  return deg !== null && (deg < 60 || raw) ? { angle_deg: Math.round(deg * 10) / 10, zone_m: Math.ceil(zone * 1000 - 1e-9) / 1000, deg } : null;
}
// Node records on a framed document's connections (every connection whose members' smallest pair angle is under 60 degrees).
export function withNodes(d, opts) {
  const byId = new Map(d.frame.members.map(m => [m.id, m]));
  return { ...d, connections: d.connections.map(c => { const r = nodeRecord(c.members.map(id => byId.get(id)), c.at, opts); return r ? { ...c, node: { angle_deg: r.angle_deg, zone_m: r.zone_m } } : c; }) };
}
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
  // fs-judge25: framed cages carrying node records (withNodes), 2 cells per edge class unless named: the side-opening box of
  // review s16 (6 x 4 x 3 m, div 3-2-2, bottom and y0-1-0 removed, 4 cells: its opening corners and the edge-lattice joints
  // beside them), the two extruded reference cages, and the contract cages x-n6 (six-edge vertices), x-L-opening (an L-shaped
  // opening), x-n12 (twelve-edge vertices, pairs under 30 degrees) and x-n7 at 4 cells (a pair alongside with no shared joint).
  // The skylight's records are case ops on cage-skylight-framed (member-clearance.cases.json), which stays as it was.
  save('base', withNodes(framedCage('cage-side-opening-framed', { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 2], remove: ['bottom-*', 'y0-1-0'] }, 4)));
  save('base', withNodes(framedCage('cage-branch-framed', REFERENCE_CAGES['box-3-3-1-branch'], 2)));
  save('base', withNodes(framedCage('cage-branch-creased-framed', REFERENCE_CAGES['box-3-3-1-branch-creased'], 2)));
  for (const [id, n] of [['x-n6', 2], ['x-L-opening', 2], ['x-n12', 2], ['x-n7', 4]]) save('base', withNodes(framedCage(`cage-${id}-framed`, CONTRACT_CAGES[id], n)));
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
