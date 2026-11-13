// Rebuild only the new form-finding fixtures; existing fixture documents are untouched.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JUDGE } from '../lib/api.mjs';
import { solveFdm, solveForceGraph } from '../lib/fdm.mjs';
import { buildFormfind, fitNet } from './formfind-fit.mjs';
const root = join(JUDGE, 'fixtures', 'design'), base = JSON.parse(readFileSync(join(root, 'base', 'shell-free.json')));
export function buildFormFixtures() {
const documents = {};
const inputs = { plan: { size_m: [6, 4] }, grid: [4, 4], supports: { edges: ['u0', 'u1', 'v0', 'v1'], corners: [] }, q_ratio: [1, 1.5], edge_q_ratio: 4, rise_m: 3, load_kpa: 1 };
const two = { ...inputs, supports: { edges: ['u0', 'u1'], corners: [] } };
const good = buildFormfind(base, inputs), edge = buildFormfind(base, two), approximate = buildFormfind(base, { ...two, grid: [6, 6], rise_m: 0.03 });
const save = (name, doc, dir = 'base') => { doc.id = name; documents[dir + '/' + name + '.json'] = doc; };
save('formfind-good', good); save('formfind-edge', edge); save('formfind-approximate', approximate);
const fault = (name, source, change) => { const doc = structuredClone(source); change(doc.surface); save(name, doc); };
fault('formfind-wrong-edge-load', edge, s => {
  const net = solveFdm(s), [nu, nv] = s.grid;
  const loads = net.loads.map((p, k) => { const i = Math.floor(k / (nv + 1)), j = k % (nv + 1); return [0, 0, p[2] * (i === 0 || i === nu ? 2 : 1) * (j === 0 || j === nv ? 2 : 1)]; });
  const points = solveForceGraph(net.raw, net.fixed, net.branches, loads), scale = Math.max(...points.map(p => p[2])) / s.rise_m;
  s.control = fitNet(points.map(p => [p[0], p[1], p[2] / scale]), s.grid);
});
fault('formfind-ignored-edge-q', edge, s => { s.control = fitNet(solveFdm({ ...s, edge_q_ratio: 1 }).points, s.grid); });
fault('formfind-wrong-support-edge', edge, s => { s.control = fitNet(solveFdm({ ...s, supports: { edges: ['v0', 'v1'], corners: [] } }).points, s.grid); });
const absurdFlat = structuredClone(good); absurdFlat.surface.control.forEach(row => row.forEach(p => { p[2] = 0; })); save('formfind-flat', absurdFlat, 'absurd');
const absurdFree = structuredClone(good); absurdFree.surface.supports = { edges: [], corners: [] }; save('formfind-no-support', absurdFree, 'absurd');
return documents;
}
export function formFixtureErrors() {
  return Object.entries(buildFormFixtures()).filter(([name, doc]) => JSON.stringify(doc) !== JSON.stringify(JSON.parse(readFileSync(join(root, name))))).map(([name]) => name);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const [name, doc] of Object.entries(buildFormFixtures())) writeFileSync(join(root, name), JSON.stringify(doc, null, 1) + '\n');
}
