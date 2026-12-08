import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadContext } from '../../../judge/lib/api.mjs';
import { drivers, scoreArchitecture, scoreDesign } from '../../../judge/lib/score.mjs';
import { JOINT_STIFFNESS_REQUIREMENT, NOTICE } from '../../core/src/model.ts';
import { parseCsv } from '../../core/src/modules/export/format.ts';
import { definitions, instructions, load } from '../src/tools/index.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const guide = read('docs/AGENT-GUIDE.md'), reference = read('docs/DESIGN-DOC.md'), recipeDoc = read('docs/RECIPES.md');
const handGuide = read('docs/HAND-SHAPING.md');
const firstCall = guide.split('## Optional hand shaping')[0]!;
const jobs = JSON.parse(read('judge/jobs.json'));
const thresholds = JSON.parse(read('judge/thresholds.json'));
const blocks = (text: string): any[] => [...text.matchAll(/^```json\r?\n([\s\S]*?)^```/gm)].map(m => JSON.parse(m[1]));
// Read the executable calls from the document, including the explicit Ring and Entrance recipes.
const recipes = blocks(recipeDoc).filter(Array.isArray), totalLines = recipeDoc.match(/^Totals: .+$/gm)!;
const scratch = join(root, '.agent-work/fs-recipes');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'docs-tests-'));
const workspace = () => mkdtempSync(join(run, 'ws-'));
const call = async (ws: string, tool: string, args: object = {}): Promise<any> => {
  assert.ok(load[tool], `unknown tool ${tool}`);
  return (await load[tool]()).default(args, { workspace: ws, tool });
};
async function replay(recipe: any[], ws = workspace()) {
  const messages = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    ...recipe.map(([name, args], i) => ({ jsonrpc: '2.0', id: i + 3, method: 'tools/call', params: { name, arguments: args } })),
  ];
  const input = messages.map(m => JSON.stringify(m)).join('\n') + '\n';
  const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input, encoding: 'utf8', timeout: 30000,
  });
  writeFileSync(join(ws, 'requests.jsonl'), input);
  writeFileSync(join(ws, 'replies.jsonl'), child.stdout);
  assert.equal(child.error, undefined); assert.equal(child.status, 0, child.stderr); assert.equal(child.stderr, '');
  const replies = child.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(replies.map(r => r.id), [1, 2, ...recipe.map((_, i) => i + 3)]);
  assert.equal(replies[0].result.protocolVersion, '2025-11-25');
  const names = new Set(replies[1].result.tools.map((tool: any) => tool.name));
  for (const [name] of recipe) assert.ok(names.has(name), `undiscovered recipe tool ${name}`);
  const results = replies.slice(2).map(r => {
    assert.equal(r.error, undefined); assert.equal(r.result.isError, undefined, r.result.content[0].text);
    return JSON.parse(r.result.content[0].text);
  });
  return { ws, results };
}
async function document(ws: string, design?: string) {
  const output = await call(ws, 'design_export', { format: 'json', ...(design ? { design } : {}) });
  return JSON.parse(readFileSync(join(ws, output.files[0].path), 'utf8'));
}

test('F7: both references document the ceiling-dependent default used by the 2.45 m room', async () => {
  for (const text of [guide, read('docs/BRIEF.md')]) {
    assert.ok(text.includes('max(1.8, min(default, height_max_m − 0.30)) m'));
    assert.ok(text.includes('10 decimal places'));
    assert.ok(text.includes('2.45 m') || text.includes('height_max_m:2.45'));
    assert.ok(text.includes('2.15 m'));
    assert.ok(text.includes('Stated headroom is unchanged.'));
  }
  const brief = { use: 'room', area_m2: 15, height_max_m: 2.45 };
  const { ws, results } = await replay([['brief_set', { brief }], ['design_export', { format: 'json' }]]);
  assert.equal(results[0].defaults.headroom_m.value, 2.15);
  assert.equal(results[0].architecture.accepted, 'yes');
  const doc = JSON.parse(readFileSync(join(ws, results[1].files.find((f: any) => f.path.endsWith('/design.json')).path), 'utf8'));
  assert.equal(doc.brief_measured.headroom_m, 2.15); assert.deepEqual(doc.brief, brief);
});

test('the complete pre-first-call guide is at most 4,096 UTF-8 bytes', t => {
  assert.ok(guide.includes('## Optional hand shaping'), 'explicit boundary before optional references');
  const bytes = Buffer.byteLength(firstCall);
  assert.ok(bytes <= 4096, `first-call guide is ${bytes} bytes`);
  assert.ok(firstCall.includes(NOTICE));
  t.diagnostic(`first-call guide ${bytes} bytes; full guide ${Buffer.byteLength(guide)} bytes`);
});

test('B01 from the guide replays over MCP stdio to both accepted totals and the fabricator exports', async t => {
  const [args, ...examples] = blocks(firstCall), exportArgs = examples.at(-1);
  const b01 = JSON.parse(read('judge/ab/brief-tasks.json')).tasks.find((task: any) => task.id === 'B01');
  assert.ok(firstCall.includes(b01.prompt));
  assert.deepEqual(args.brief, b01.expected_brief);
  const ws = workspace(), calls = [
    ['brief_set', args], ['design_export', { format: 'json' }],
    ['design_export', exportArgs], ['design_export', { format: 'dxf' }],
  ];
  const messages = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    ...calls.map(([name, arguments_], i) => ({ jsonrpc: '2.0', id: i + 3, method: 'tools/call', params: { name, arguments: arguments_ } })),
  ];
  const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input: messages.map(m => JSON.stringify(m)).join('\n') + '\n', encoding: 'utf8', timeout: 30000,
  });
  assert.equal(child.error, undefined); assert.equal(child.status, 0, child.stderr); assert.equal(child.stderr, '');
  const replies = child.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(replies.map(r => r.id), [1, 2, 3, 4, 5, 6]);
  assert.equal(replies[0].result.protocolVersion, '2025-11-25');
  const names = new Set(replies[1].result.tools.map((tool: any) => tool.name));
  const mentioned = new Set(guide.match(/\b(?:brief|design|frame|panels|catalog)_[a-z_]+\b/g));
  assert.ok(mentioned.has('brief_set') && mentioned.has('design_export'));
  for (const name of mentioned) assert.ok(names.has(name), `unknown guide tool: ${name}`);
  const results = replies.slice(2).map(r => {
    assert.equal(r.error, undefined); assert.equal(r.result.isError, undefined, r.result.content[0].text);
    return JSON.parse(r.result.content[0].text);
  });
  const [built, json, schedule, dxf] = results;
  assert.equal(built.score.accepted, 'yes'); assert.equal(built.architecture.accepted, 'yes');
  const doc = JSON.parse(readFileSync(join(ws, json.files.find((f: any) => f.path.endsWith('/design.json')).path), 'utf8'));
  assert.deepEqual(doc.brief, b01.expected_brief); assert.deepEqual(doc.spec.brief, b01.expected_brief);
  const ctx = loadContext({ root, profile: doc.profile });
  const fabrication = await scoreDesign(doc, ctx), architecture = await scoreArchitecture(doc, ctx);
  assert.equal(fabrication.accepted, true); assert.equal(architecture.accepted, true);
  assert.equal(built.score.total, fabrication.total); assert.equal(built.architecture.total, architecture.total);
  for (const exported of [json, schedule, dxf]) {
    assert.equal(exported.accepted, 'yes'); assert.equal(exported.architecture.accepted, 'yes');
    assert.equal(exported.total, built.score.total); assert.equal(exported.architecture.total, built.architecture.total);
  }
  const folder = join(ws, 'designs', args.design, 'exports', 'latest'), files = readdirSync(folder);
  for (const file of ['design.json', 'members.csv', 'panels.csv', 'types.csv', 'parts.json', 'bending.csv',
    'patterns.dxf', 'blanks.dxf', 'preview.html']) assert.ok(files.includes(file), file);
  assert.ok(files.some(file => file.endsWith('.nc1')));
  t.diagnostic(`B01 fabrication ${fabrication.total}; architecture ${architecture.total}; ${names.size} discovered tools`);
});

test('all JSON fences parse; reference jobs stay exact apart from the measured Free heights and exports', () => {
  for (const text of [guide, handGuide, reference, recipeDoc, read('README.md')]) {
    const fences = [...text.matchAll(/^```(\w*)\n([\s\S]*?)^```/gm)];
    for (const [, language, body] of fences) {
      if (/^[\s]*[\[{]/.test(body)) assert.equal(language, 'json');
      if (language === 'json') assert.doesNotThrow(() => JSON.parse(body));
    }
  }
  assert.equal(recipes.length, 8);
  assert.deepEqual(recipes.slice(0, 3), jobs.jobs.slice(0, 3).map((j: any) => j.steps));
  const free = recipes[3], historical = jobs.jobs[3].steps;
  assert.deepEqual({ ...free[0][1], surface: { ...free[0][1].surface, heights_m: historical[0][1].surface.heights_m } }, historical[0][1]);
  assert.deepEqual(free[0][1].surface.heights_m, [[1, 1, 1, 1], [1, 4.6, 4.6, 1], [1, 4.6, 4.6, 1], [1, 1, 1, 1]]);
  assert.deepEqual(free.slice(1, 4), historical.slice(1, 4));
  assert.deepEqual(free.slice(4), [['design_export', { format: 'json' }], ['design_export', { format: 'schedule', out: 'pack' }]]);
  assert.ok(recipes.slice(4, 6).every(r => r[0][1].surface.kind === 'formfind'));
  assert.deepEqual(recipes.slice(6).map(r => r[0][1].name), ['ring', 'entrance']);
  assert.equal(totalLines.length, 7, 'one Totals line per recipe, the cage last');
  assert.equal(blocks(guide).filter(Array.isArray).length, 0, 'the guide holds no recipe');
});

for (const [index, job] of jobs.jobs.entries()) test(`${job.id}: guide calls reproduce every documented result and finish accepted`, async () => {
  const { ws, results } = await replay(recipes[index]);
  assert.equal(results.at(-1).accepted, 'yes');
  const card = results[3], frame = results[1], panels = results[2];
  assert.equal(card.profile, job.steps[0][1].profile ?? 'conventional-2026');
  assert.equal(card.bar, thresholds.suites.design.accept); assert.equal(card.limited_by, null);
  assert.deepEqual(results.map((r: any) => (r.score ?? r).accepted === 'yes'), index === 3 ? [false, false, true, true, true, true] : [false, false, true, true, true]);
  const totals = results.map((r: any) => (r.score ?? r).total.toFixed(4)).join(', ');
  const reported = totalLines[index]!;
  assert.ok(reported.includes(`Totals: ${totals}.`), reported);
  assert.ok(reported.includes(`Frame: ${frame.members} members, ${frame.unique_types} types, ${frame.mass_kg.toFixed(2)} kg.`));
  assert.ok(reported.includes(`Panels: ${panels.panels}, ${panels.unique_types} type`));
  if (index === 0 || index === 1) {
    // R42: the ordinary Vault and Shell recipes carry the same unconditional assumption.
    const doc = await document(ws);
    assert.equal(doc.joint_stiffness_requirement, JOINT_STIFFNESS_REQUIREMENT);
    const memberFile = results.at(-1).files.find((f: any) => f.path.endsWith('/members.csv'));
    const metadata = parseCsv(readFileSync(join(ws, memberFile.path), 'utf8'))[0]!.at(-1)!;
    assert.ok(metadata.startsWith(`notice: ${NOTICE}; ${JOINT_STIFFNESS_REQUIREMENT}`));
    const card = await scoreDesign(doc, loadContext({ root, profile: doc.profile }));
    assert.equal(card.total, results.at(-1).total);
    assert.equal(card.accepted, results.at(-1).accepted === 'yes');
  }
  for (const r of results.slice(0, 3)) {
    for (const key of ['total', 'bar', 'accepted', 'limited_by', 'worst']) assert.ok(key in r.score);
    assert.ok(r.score.worst.length <= 3);
    assert.ok(r.score.worst.every((row: any) => row.fix && row.score < 1));
  }
  assert.deepEqual(results.at(-1).files.map((f: any) => f.path.split('/').at(-1)), ['members.csv', 'panels.csv', 'types.csv', 'parts.json', 'bending.csv', '*.nc1', 'preview.html']);
  for (const f of results.at(-1).files) {
    if (f.path.endsWith('/*.nc1')) {
      const folder = f.path.slice(0, -5), names = readdirSync(join(ws, folder)).filter(name => name.endsWith('.nc1'));
      assert.equal(f.count, frame.unique_types);
      assert.deepEqual(names.sort(), Array.from({ length: frame.unique_types }, (_, i) => `M${i + 1}.nc1`).sort());
      for (const name of names) assert.ok(readFileSync(join(ws, folder, name), 'utf8').includes(NOTICE));
    } else assert.ok(readFileSync(join(ws, f.path), 'utf8').includes(NOTICE));
  }
});

for (const index of [4, 5]) test(`formfind recipe ${index - 3}: live measurements, downstream stages and repeat exports`, async () => {
  const recipe = recipes[index], { ws, results } = await replay(recipe);
  const totals = results.map((r: any) => (r.score ?? r).total.toFixed(4)).join(', ');
  assert.equal(totalLines[index], `Totals: ${totals}.`);
  const doc = await document(ws), measurements = doc.measurements;
  assert.deepEqual(doc.spec.surface, recipe[0][1].surface);
  assert.deepEqual(measurements.plan_size_m, [6, 6]);
  assert.ok(Math.abs(measurements.rise_m - 1) < 0.01);
  assert.ok(Math.abs(measurements.lowest_point_m[2]) < 0.005);
  assert.ok(Math.abs(measurements.highest_point_m[2] - 1) < 0.01);
  assert.ok(measurements.min_radius_m > 0);
  assert.ok(measurements.fit_deviation_m <= 0.005);
  assert.equal(measurements.fit_deviation_m, doc.surface.fit_deviation_m);
  assert.ok(doc.surface.q_scale > 0 && doc.surface.max_equilibrium_residual_kn < 1e-9);
  assert.deepEqual(Object.keys(measurements.free_edge_sag_m), index === 4 ? [] : ['v0', 'v1']);
  if (index === 5) for (const sag of Object.values(measurements.free_edge_sag_m)) assert.ok((sag as number) > 0.5);
  assert.deepEqual(results.map((r: any) => (r.score ?? r).accepted), ['no', 'no', 'yes', 'yes', 'yes']);
  const card = results[3];
  assert.equal(card.profile, 'robotic-forming'); assert.equal(card.limited_by, null);
  for (const id of ['formfind-net', 'formfind-honest', 'formfind-rise', 'formfind-inputs']) {
    assert.equal(card.checks.find((r: any) => r.id === id).score, 1, id);
  }
  assert.equal(card.profiles['conventional-2026'].accepted, 'no');
  assert.equal(card.profiles['conventional-2026'].limited_by, 'member-shape-allowed');
  for (const args of [{}, { list: 'members' }, { list: 'panels' }, { list: 'types' }]) {
    results.push(await call(ws, 'design_describe', args));
  }
  for (const format of ['schedule', 'dxf', 'svg']) {
    const exported = await call(ws, 'design_export', { format }); results.push(exported);
    assert.ok(exported.files.length >= 2);
    assert.ok(exported.files.every((f: any) => f.bytes > 0));
    const preview = exported.files.find((f: any) => f.path.endsWith('preview.html'));
    const html = readFileSync(join(ws, preview.path), 'utf8');
    const model = JSON.parse(html.match(/<script id="preview-data" type="application\/json">([\s\S]*?)<\/script>/)![1]);
    assert.equal(model.members.length, doc.frame.members.length);
    assert.equal(model.panels.length, doc.panels.items.length);
    assert.ok(model.panels.every((p: any) => p.points.length >= 4));
  }
  for (const [index, response] of results.entries()) if (index !== 3) assert.deepEqual(response.measurements, measurements);
  const detail = await call(ws, 'design_describe', { limit: 1 });
  assert.equal(detail.rows[0].field, 'measurements'); assert.deepEqual(detail.rows[0].value, measurements);
  const second = await replay(recipe), repeated = await document(second.ws);
  assert.equal(JSON.stringify(repeated), JSON.stringify(doc));
  assert.deepEqual(second.results[4].files.map((f: any) => f.sha256), results[4].files.map((f: any) => f.sha256));
});

for (const [index, task] of [[3, 'free'], [6, 'cage-ring'], [7, 'cage-pavilion']] as const) test(`${task}: recipe over MCP stdio meets its stated dimensions and exports accepted schedules`, async t => {
  const folder = join(run, task), ws = join(folder, 'ws');
  mkdirSync(ws, { recursive: true });
  const recipe = recipes[index], { results } = await replay(recipe, ws);
  assert.deepEqual(recipe.slice(4), [['design_export', { format: 'json' }], ['design_export', { format: 'schedule', out: 'pack' }]]);
  const exported = results[4].files.find((f: any) => f.path.endsWith('/design.json'));
  const doc = JSON.parse(readFileSync(join(ws, exported.path), 'utf8'));
  writeFileSync(join(folder, 'run.json'), JSON.stringify({ task, export: join('ws', exported.path) }) + '\n');
  if (task === 'free') {
    assert.equal(doc.spec.surface.kind, 'patch');
    assert.deepEqual(doc.spec.surface.control.map((row: number[][]) => row.map(p => p[2])), recipe[0][1].surface.heights_m);
  } else assert.deepEqual(doc.spec.surface, recipe[0][1].surface);
  assert.equal(doc.spec.brief, undefined); assert.equal(doc.brief, undefined);
  assert.equal(doc.spec.frame.supports, task === 'free' ? 'perimeter' : 'low');
  const within = (actual: number, target: number) => assert.ok(Math.abs(actual - target) <= target * 0.02, `${actual} versus ${target} m`);
  assert.ok(doc.frame.members.every((m: any) => m.shape === 'spline' && m.path.length >= 2));
  const points: number[][] = doc.frame.members.flatMap((m: any) => m.path);
  const lo = [0, 1, 2].map(axis => Math.min(...points.map(p => p[axis]!)));
  const hi = [0, 1, 2].map(axis => Math.max(...points.map(p => p[axis]!)));
  const size = task === 'free' ? [6, 6] : task === 'cage-ring' ? [8, 8, 2] : [6, 4, 3];
  size.forEach((target, axis) => within(hi[axis]! - lo[axis]!, target));
  if (task === 'free') {
    // At the centre, a bicubic Bezier net has tensor weights [1,3,3,1]/8.
    const control: number[][][] = doc.surface.control, weights = [1, 3, 3, 1];
    const crown = control.reduce((sum, row, i) => sum + row.reduce((s, p, j) => s + p[2]! * weights[i]! * weights[j]! / 64, 0), 0);
    for (let i = 0; i < 4; i++) for (const p of [control[0]![i]!, control[3]![i]!, control[i]![0]!, control[i]![3]!]) within(p[2]!, 1);
    within(crown, 3); within(hi[2]!, 3);
  } else {
    size.forEach((target, axis) => within(doc.measurements.bounds_m[1][axis] - doc.measurements.bounds_m[0][axis], target));
    if (task === 'cage-ring') {
      assert.equal(doc.measurements.closed, true); assert.equal(doc.measurements.handles, 1);
    } else {
      const faces = new Set(doc.surface.cage.faces.map((f: any) => f.id));
      assert.equal(doc.measurements.openings, 1);
      assert.ok(faces.has('y0-1-2'), 'retain the upper wall band');
      assert.ok(!faces.has('y0-1-0') && !faces.has('y0-1-1'), 'remove both lower long-side faces');
      assert.ok([...faces].every(id => !(id as string).startsWith('bottom-')), 'open bottom connects the entrance to ground');
    }
  }
  for (const result of results.slice(2)) {
    assert.equal((result.score ?? result).accepted, 'yes');
    assert.equal(result.architecture, undefined, 'no invented building brief: architecture stays unscored');
    assert.equal((result.score ?? result).total, results[3].total);
  }
  if (task !== 'free') {
    const label = task === 'cage-ring' ? 'Ring' : 'Entrance';
    const line = recipeDoc.match(new RegExp(`^${label}: (.+)$`, 'm'))![1];
    const totals = results.slice(1).map(r => Number((r.score ?? r).total.toFixed(4))).join(', ');
    assert.ok(line.startsWith(`${totals}. Frame: ${results[1].members} members, ${results[1].unique_types} types, ${results[1].mass_kg.toFixed(2)} kg. Panels: ${results[2].panels}, ${results[2].unique_types} types.`), line);
  }
  for (const file of ['members.csv', 'panels.csv', 'types.csv', 'parts.json', 'bending.csv', 'preview.html']) {
    assert.ok(readFileSync(join(ws, 'designs', recipe[0][1].name, 'exports/pack', file), 'utf8').includes(NOTICE));
  }
  t.diagnostic(`score-old run folder: ${folder}; fabrication ${results[3].total}; dimensions within 2%; architecture unscored`);
});

test('Cage, Trunk, Roof and Region instructions replay over MCP stdio at their stated totals', async () => {
  const box = blocks(recipeDoc).find(b => b.kind === 'cage'), variants = blocks(recipeDoc).find(b => b.trunk);
  for (const [name, surface] of [['cage', box], ...Object.entries(variants)] as [string, any][]) {
    const calls = recipes[3].slice(0, 5).map(([tool, args]: [string, any]) => [tool, tool === 'design_new' ? { ...args, name, surface }
      : tool === 'frame_set' ? { rib_section: args.rib_section, purlin_section: args.purlin_section, rib_spacing_m: 3, purlin_spacing_m: 1.5 } : args]);
    const { results } = await replay(calls);
    const totals = results.slice(1).map(r => Number((r.score ?? r).total.toFixed(4))).join(', ');
    // Cage retains separate Totals and Frame lines for the cage-skin documentation contract.
    const line = name === 'cage' ? recipeDoc.match(/^### Cage:[\s\S]*?^(Totals: .+\nFrame: .+)$/m)![1].replace('\n', ' ')
      : recipeDoc.match(new RegExp(`^${name[0].toUpperCase() + name.slice(1)}: (.+)$`, 'm'))![1];
    assert.ok(line.includes(`${totals}. Frame: ${results[1].members} members, ${results[1].unique_types} types, ${results[1].mass_kg.toFixed(2)} kg. Panels: ${results[2].panels}, ${results[2].unique_types} types.`), line);
    assert.equal(results.at(-1).accepted, 'yes');
  }
});

test('the historical free job in HAND-SHAPING retains its profile results under both profiles', async () => {
  const { ws, results } = await replay(jobs.jobs[3].steps);
  assert.deepEqual(blocks(handGuide).find(b => b.profiles), { profiles: results[3].profiles });
  const doc = await document(ws);
  const card = await scoreDesign(doc, loadContext({ root, profile: 'conventional-2026' }));
  // Built for robotic-forming, the free job records robotic panels, which conventional-2026 does not offer: only its cold-bent panels (4 of 40) count as allowed.
  const processes = doc.panels.items.map((p: any) => p.process);
  assert.ok(processes.includes('robotic') && !processes.includes('moulded'));
  assert.ok(card.rows.find((r: any) => r.id === 'panel-class-allowed').score < 0.2);
});

test('backticked tool and argument names in the optional reference exist in definitions, including nested schemas', () => {
  const names = new Set(definitions.map(d => d.name));
  const visit = (node: any) => {
    if (!node || typeof node !== 'object') return;
    for (const key of Object.keys(node.properties ?? {})) names.add(key);
    for (const child of Object.values(node)) visit(child);
  };
  definitions.forEach(d => visit(d.inputSchema));
  const prose = [handGuide, recipeDoc].map(text => text.replace(/^```[\s\S]*?^```/gm, '')).join('\n');
  const mentions = [...prose.matchAll(/`([^`]+)`/g)].map(m => m[1]);
  assert.ok(mentions.length > 30);
  for (const name of mentions) assert.ok(names.has(name), `unknown documented name: ${name}`);
});

test('every design check is documented once with its actual weight and critical status', () => {
  const ids = readdirSync(join(root, 'judge/checks/design')).filter(f => f.endsWith('.mjs')).map(f => f.slice(0, -4));
  const rows = [...handGuide.matchAll(/^\| ([a-z][a-z-]+) \| (\d+)( C)? \| (.+) \|$/gm)];
  assert.deepEqual(rows.map(m => m[1]).sort(), ids.sort());
  for (const [, id, weight, critical, prose] of rows) {
    assert.equal(Number(weight), thresholds.checks[id].weight, id);
    assert.equal(Boolean(critical), thresholds.suites.design.critical.includes(id), id);
    if (id.startsWith('prelim-')) assert.match(prose, /Preliminary/);
  }
});

test('README, both guides and the recipes retain the exact notice, and all documents stay within their budgets', () => {
  for (const path of ['README.md', 'docs/AGENT-GUIDE.md', 'docs/HAND-SHAPING.md', 'docs/DESIGN-DOC.md', 'docs/RECIPES.md']) assert.ok(read(path).includes(NOTICE), path);
  for (const [path, limit] of [['README.md', 120], ['docs/AGENT-GUIDE.md', 220], ['docs/DESIGN-DOC.md', 160], ['AGENTS.md', 40]] as const) {
    assert.ok(read(path).trimEnd().split('\n').length <= limit, path);
  }
  // The locked lint budget is stricter than the brief's agent-guide line limit.
  const budgets = JSON.parse(read('judge/thresholds.json')).lint.size.doc;
  for (const path of ['docs/AGENT-GUIDE.md', 'README.md', 'AGENTS.md']) {
    assert.ok(read(path).split('\n').length <= budgets[path][0], `${path} lint lines`);
    assert.ok(Buffer.byteLength(read(path)) <= budgets[path][1], `${path} lint bytes`);
  }
});

test('the guide points to the recipes document, and the recipes document has its own size limit with room to grow', () => {
  assert.match(guide, /docs\/RECIPES\.md/); assert.ok(handGuide.includes('Recipes (vault, shell, cone, free, two form-found, cage) are in docs/RECIPES.md'));
  // Recipes: 8,192 bytes and 60 lines against 4,306 bytes and 46 lines at fs-guide2; the guide keeps at least 800 of its 10,240 bytes free.
  assert.ok(Buffer.byteLength(recipeDoc) <= 8192, `docs/RECIPES.md ${Buffer.byteLength(recipeDoc)} bytes`);
  assert.ok(recipeDoc.trimEnd().split('\n').length <= 60, 'docs/RECIPES.md lines');
  assert.ok(Buffer.byteLength(guide) <= 10240 - 800, `docs/AGENT-GUIDE.md leaves ${10240 - Buffer.byteLength(guide)} bytes`);
});

test('the independent vault fragment scores above 0.5 with intact geometry and the declared coverage limit', async () => {
  const [doc] = blocks(reference);
  assert.equal(doc.framespec, 1);
  assert.equal(doc.frame.members.filter((m: any) => m.role === 'rib').length, 4);
  assert.equal(doc.frame.members.filter((m: any) => m.role === 'purlin').length, 2);
  assert.equal(doc.panels.items.length, 2);
  const card = await scoreDesign(doc, loadContext({ root, profile: doc.profile }));
  assert.ok(card.total >= 0.5, JSON.stringify(card));
  assert.ok(reference.includes(`scores ${card.total.toFixed(4)}`));
  assert.equal(card.limited_by, 'panel-coverage');
  assert.equal(card.rows.find((r: any) => r.id === 'doc-wellformed').score, 1);
  assert.equal(doc.loads.preliminary, true); assert.equal(doc.notice, NOTICE);
});

test('all current refusal cases are documented and the live refusals name a fault and remedy', async () => {
  const { ws } = await replay(recipes[0]);
  const rows = handGuide.split('Form: tool.arg: what; fix.')[1].split('| Format |')[0];
  const ids = [...rows.matchAll(/^\| ([a-z][a-z-]+) \|/gm)].map(m => m[1]);
  assert.deepEqual(ids.sort(), jobs.refusals.map((r: any) => r.id).sort());
  for (const refusal of jobs.refusals) await assert.rejects(call(ws, refusal.tool, refusal.args), (error: Error) => {
    assert.match(error.message, /^[a-z]+_[a-z]+\.[A-Za-z0-9_.\[\]]+: .+; .+/);
    assert.match(error.message, new RegExp(refusal.mentions));
    return true;
  });
});

test('the worked rationalisation follows one change per step and reproduces types, steel intensity and scores', async () => {
  // HAND-SHAPING's unchanged worked example uses the historical locked job.
  const { ws } = await replay(jobs.jobs[3].steps);
  const before = await document(ws);
  const surface = blocks(handGuide).find(b => b.kind === 'extrude');
  const { supports, ...frame } = before.spec.frame; // an extrusion takes no supports: the guide says to copy free's spec without them
  await call(ws, 'design_new', { name: 'repeated-arc', spec: { ...before.spec, surface, frame } });
  const repeated = await document(ws, 'repeated-arc');
  await call(ws, 'frame_set', { design: 'repeated-arc', ...frame, rib_spacing_m: 3 });
  const wider = await document(ws, 'repeated-arc');
  for (const [i, doc] of [before, repeated, wider].entries()) {
    const ctx = loadContext({ root, profile: doc.profile }), costs = drivers(doc, ctx), card = await scoreDesign(doc, ctx);
    const row = (id: string) => card.rows.find((r: any) => r.id === id);
    const label = ['Free recipe', 'Replace surface only', 'Widen ribs to 3 m'][i];
    const expected = `| ${label} | ${costs.unique_members} | ${costs.unique_panels} | ${row('developable-share').score} | ${row('steel-intensity').evidence.kg_per_m2.toFixed(2)} | ${card.total.toFixed(4)} |`;
    assert.ok(handGuide.includes(expected), expected);
    assert.equal(card.accepted, true);
    assert.equal(row('prelim-span-depth').score, 1);
    for (const id of ['prelim-purlin-deflection', 'prelim-purlin-bending']) {
      assert.equal(row(id).score, 1);
      assert.equal(row(id).status, 'ok');
    }
    assert.ok(handGuide.includes('Free and both extrusions: all three preliminary checks 1.'));
    if (i === 2) {
      const beam = row('prelim-purlin-deflection').evidence;
      assert.ok(handGuide.includes(`Final deflection: ${beam.deflection_mm} mm against ${beam.allowed_mm} mm.`));
    }
  }
});

test('tool descriptions state defaults and results within the contract budget', () => {
  const wording: Record<string, [RegExp, RegExp]> = {
    design_new: [/Default design-N/, /Stage score\/fixes/],
    frame_set: [/only design by default/, /Counts\/mass\/score/],
    panels_set: [/Defaults: only design, sheet sizes, joint 0\.01 m/, /Returns score\/per-type pattern_m \(1\); more: design_describe types/],
    design_score: [/Default: only design/, /Returns stored\/other profiles total\/accepted\/checks/],
    design_describe: [/Default only design/, /summary\/score; list pages\/next_offset; limit alone: diagnostics/],
    catalog_find: [/default sections/, /Catalogue\/source\/verified/],
    design_export: [/Defaults: only design, out latest/, /Returns paths\/total\/accepted\/notice/],
    brief_set: [/Default only design\/new design-N; design names\/creates/, /Returns dimensions\/both totals\/changes\/fields\/try/],
  };
  for (const def of definitions) {
    const bytes = Buffer.byteLength(def.description);
    assert.ok(bytes >= 40 && bytes <= 320, def.name);
    const [defaults, results] = wording[def.name]!;
    assert.match(def.description, defaults, def.name); assert.match(def.description, results, def.name);
  }
  assert.ok(Buffer.byteLength(JSON.stringify(definitions)) + Buffer.byteLength(instructions) <= 9000);
});
