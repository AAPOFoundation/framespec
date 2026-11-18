import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from '../src/tools/index.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const recipeDoc = read('docs/RECIPES.md');
const blocks = (text: string): any[] => [...text.matchAll(/^```json\n([\s\S]*?)^```/gm)].map(m => JSON.parse(m[1]));
const recipes = blocks(recipeDoc).filter(Array.isArray);
const scratch = join(root, '.agent-work/fs-guide');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'cages-tests-'));
const workspace = () => mkdtempSync(join(run, 'ws-'));
const call = async (ws: string, tool: string, args: object = {}): Promise<any> => {
  assert.ok(load[tool], `unknown tool ${tool}`);
  return (await load[tool]()).default(args, { workspace: ws, tool });
};
async function replay(recipe: any[], ws = workspace()) {
  const results = [];
  for (const [tool, args] of recipe) results.push(await call(ws, tool, args));
  return { ws, results };
}
async function document(ws: string, design?: string) {
  const output = await call(ws, 'design_export', { format: 'json', ...(design ? { design } : {}) });
  return JSON.parse(readFileSync(join(ws, output.files[0].path), 'utf8'));
}

// The entrance, trunk, roof and region cages (fs-guide3): the fence in docs/RECIPES.md is replayed as Free's five calls without `supports` (a patch's perimeter supports; a cage takes none) with the cage as the surface, ribs 3 m and purlins 1.5 m.
const cages = blocks(recipeDoc).find((b: any) => !Array.isArray(b) && b.entrance) as Record<string, any>;
const cageCalls = (name: string, surface: object, steps = 5) => (recipes[3] as any[]).slice(0, steps).map(([tool, args]: [string, any]) => [tool,
  tool === 'design_new' ? { ...args, name, surface } : tool === 'frame_set' ? (({ supports, ...rest }) => ({ ...rest, rib_spacing_m: 3, purlin_spacing_m: 1.5 }))(args) : args]);
const recipeLine = (label: string) => recipeDoc.match(new RegExp(`^${label}: (.+)$`, 'm'))![1];
const totalsOf = (...replies: any[]) => replies.map(r => Number((r.score ?? r).total.toFixed(4))).join(', ');

for (const [key, label] of [['entrance', 'Entrance'], ['trunk', 'Trunk'], ['roof', 'Roof'], ['region', 'Region']] as const) test(`${key} recipe: replayed from the text it ends accepted under robotic-forming at the totals the recipes print`, async () => {
  const { results } = await replay(cageCalls(key, cages[key]));
  const [made, frame, panels, card, exported] = results;
  assert.equal(made.next, 'frame_set'); assert.equal(made.score.accepted, undefined);
  assert.equal(card.profile, 'robotic-forming'); assert.equal(card.limited_by, null);
  assert.deepEqual([frame, panels, card, exported].map((r: any) => (r.score ?? r).accepted), ['no', 'yes', 'yes', 'yes']);
  const line = recipeLine(label);
  assert.ok(line.startsWith(`${totalsOf(frame, panels, card, exported)}. Frame: ${frame.members} members, ${frame.unique_types} types, ${frame.mass_kg.toFixed(2)} kg. Panels: ${panels.panels}, ${panels.unique_types} types.`), line);
  if (key === 'entrance') {
    const nodes = frame.notes.find((n: string) => n.startsWith('Cage nodes'));
    assert.match(nodes, /2 connections where members meet at under 60 degrees, the smallest 39\.8 degrees/);
    assert.ok(line.includes('two joints under 60 degrees as nodes (the smallest 39.8 degrees)'));
    assert.equal(made.measurements.opening_loops[0].bounds_m[1][2].toFixed(2), '1.96');
  }
});

test('entrance rule: an opening that runs the full wall height reads member-clearance 0, and the frame_set note names the change', async () => {
  const full = { ...cages.entrance, remove: [...cages.entrance.remove, 'y0-1-2'] };
  const { results } = await replay(cageCalls('entrance-full', full));
  const [, frame, , card] = results;
  assert.equal(card.limited_by, 'member-clearance'); assert.equal(card.accepted, 'no');
  assert.ok(recipeLine('Entrance').includes(`with y0-1-2 removed too the card reads ${card.total}, limited by member-clearance (25.6 degrees)`), String(card.total));
  assert.match(frame.notes.find((n: string) => n.startsWith('Member clearance')), /25\.6 degrees apart.*divisions \[3,2,3\] to \[3,2,4\]/);
  const changed = await replay(cageCalls('entrance-4', { ...full, divisions: [3, 2, 4] }));
  const next = changed.results[3];
  assert.equal(next.accepted, 'yes'); assert.ok(recipeLine('Entrance').includes(`that cage then reads ${next.total} and is accepted`), `${next.limited_by} ${next.total}`);
});

test('trunk, roof and region recipes: the stated contrasts are the live ones', async () => {
  const first = await replay(cageCalls('limb-first', { ...cages.trunk, extrude: [{ faces: ['top-1-1'], by_m: 3, scale: 0.8 }, { faces: ['top-1-1.e1.0'], by_m: 1.5, scale: 0.8 }] }, 2));
  assert.ok(first.results[1].notes.some((n: string) => /^Member clearance: .*run alongside one another/.test(n)));
  assert.ok(recipeLine('Trunk').includes(`(frame ${first.results[1].score.total})`), String(first.results[1].score.total));
  const roof = await replay(cageCalls('roof', cages.roof)), plain = await replay(cageCalls('roof-plain', (({ crease, ...rest }) => rest)(cages.roof)));
  const [rm, pm] = [roof.results[0].measurements, plain.results[0].measurements];
  assert.deepEqual([rm.irregular.tightest[0].at_m[2].toFixed(1), pm.irregular.tightest[0].at_m[2].toFixed(1)], ['4.2', '3.9']);
  assert.deepEqual([rm.area_m2.toFixed(2), pm.area_m2.toFixed(2)], ['78.05', '76.91']);
  assert.deepEqual([roof.results[2].unique_types, plain.results[2].unique_types], [45, 53]);
  assert.ok(recipeLine('Roof').includes(`the same roof uncreased scores ${plain.results[3].total}.`), String(plain.results[3].total));
  const joined = await replay(cageCalls('region', cages.region, 1)), apart = await replay(cageCalls('apart', { ...cages.region, extrude: cages.region.extrude[0].faces.map((f: string) => ({ ...cages.region.extrude[0], faces: [f] })) }));
  assert.equal(apart.results[0].measurements.irregular.by_edges['6'], 2); assert.equal(joined.results[0].measurements.irregular.by_edges['6'], undefined);
  assert.deepEqual([apart.results[0].measurements.min_radius_m.toFixed(3), joined.results[0].measurements.min_radius_m.toFixed(3)], ['0.034', '0.664']);
  assert.equal(apart.results[3].limited_by, 'member-roll-radius');
  assert.ok(recipeLine('Region').includes(`score ${apart.results[3].total}, limited by member-roll-radius`), String(apart.results[3].total));
});
