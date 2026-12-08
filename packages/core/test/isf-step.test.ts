import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DesignDoc, Panel, Point3, Spec } from '../src/model.ts';
import { JOINT_STIFFNESS_REQUIREMENT, NOTICE } from '../src/model.ts';
import { DEFLECTION_MARGIN } from '../src/deflection-margin.ts';
import { buildDoc, registry } from '../src/design.ts';
import { api, formats } from '../src/modules/export/module.ts';
import { ISF_CELL, isfAnalysis, panelGrid } from '../src/modules/export/isf.ts';
import type { IsfPanel } from '../src/modules/export/isf.ts';
import { definitions, instructions } from '../../mcp/src/tools/index.ts';
import { writeExports } from '../../mcp/src/store.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const scratch = join(root, '.agent-work/isf-step');
const workspace = () => { mkdirSync(scratch, { recursive: true }); return mkdtempSync(join(scratch, 'test-')); };
const near = (a: number, b: number, tolerance = 1e-9) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
const vectorNear = (a: Point3, b: Point3, tolerance = 1e-9) => a.forEach((x, k) => near(x, b[k]!, tolerance));
const base = { id: 'P1', type: 'T1', developed: { width_m: 1, length_m: 1 }, area_m2: 1 };
const flat = (length = 1, width = 0.5): Extract<Panel, { kind: 'flat' }> =>
  ({ ...base, kind: 'flat', corners: [[0, 0, 0], [length, 0, 0], [length, width, 0], [0, width, 0]] });
function document(items: Panel[], sheet = 'AL5005-3.0-1500x3000'): DesignDoc {
  const doc: DesignDoc = JSON.parse(read('judge/fixtures/design/base/vault-good.json'));
  return { ...doc, spec_hash: '1234567890abcdef', panels: { ...doc.panels, sheet, items } };
}
const one = (panel: Panel, thickness_mm?: number) => isfAnalysis(document([panel]), thickness_mm).panels[0]!;
function circular(angle_deg: number, mid = true): Panel {
  const half = angle_deg * Math.PI / 360, radius_m = 0.4;
  const at = (t: number, y: number): Point3 => [radius_m * Math.sin(t), y, radius_m * Math.cos(t)];
  return { ...base, kind: 'cylinder', radius_m, corners: [at(-half, 0), at(half, 0), at(half, 0.5), at(-half, 0.5)],
    ...(mid ? { arc_mid: at(0, 0) } : {}) };
}

// Independent de Boor evaluation, not the implementation's basis/interpolation solver.
function curve(control: Point3[], t: number): Point3 {
  const knots = [0, 0, 0, 0, 0.5, 1, 1, 1, 1], span = t < 0.5 ? 3 : 4;
  const work = control.slice(span - 3, span + 1).map(p => [...p] as Point3);
  for (let r = 1; r <= 3; r++) for (let j = 3; j >= r; j--) {
    const i = span - 3 + j, alpha = (t - knots[i]!) / (knots[i + 4 - r]! - knots[i]!);
    work[j] = work[j]!.map((x, k) => (1 - alpha) * work[j - 1]![k]! + alpha * x) as Point3;
  }
  return work[3]!;
}
const surface = (control: Point3[][], u: number, v: number) => curve(control.map(row => curve(row, v)), u);
function verifyFit(panel: IsfPanel) {
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
    vectorNear(surface(panel.control_mm, i / 4, j / 4), panel.grid_m[i]![j]!.map(x => x * 1000) as Point3, 1e-6);
  }
}

test('flat and tilted planes align to the forming plane with zero wall angle and full thickness', () => {
  const p = flat(), tilted: Panel = { ...p, corners: p.corners.map(([x, y]) => [x / Math.SQRT2 + 5, y - 2, x / Math.SQRT2 + 3]) };
  for (const panel of [p, tilted]) {
    const result = one(panel);
    assert.equal(result.max_wall_angle_deg, 0); assert.equal(result.min_thickness_mm, 3); assert.equal(result.pass, true);
    near(result.forming_depth_m, 0); near(result.part_bbox_m[0], 1); near(result.part_bbox_m[1], 0.5); verifyFit(result);
    const axes = [result.frame.uAxis, result.frame.vAxis, result.frame.nAxis];
    axes.forEach((a, i) => axes.forEach((b, j) => near(a.reduce((s, x, k) => s + x * b[k]!, 0), Number(i === j))));
    const grid = panelGrid(panel);
    result.grid_m.forEach((row, i) => row.forEach((local, j) => {
      const world = result.frame.origin.map((x, k) => x + axes.reduce((s, axis, a) => s + axis[k]! * local[a]!, 0)) as Point3;
      vectorNear(world, grid[i]![j]!);
    }));
    const points = result.grid_m.flat();
    for (const k of [0, 1]) near(Math.max(...points.map(p => p[k]!)), -Math.min(...points.map(p => p[k]!)));
    assert.ok(points.every(p => p[2] >= 0));
  }
});

test('stock, blank clearance, thickness parsing and exact envelope boundaries produce actionable failures', () => {
  const oversized = one(flat(3.6));
  near(oversized.blank_with_skirt_m[0], 4.014); assert.equal(oversized.envelope_ok, false); assert.equal(oversized.pass, false);
  assert.match(oversized.fix!, /4\.014.*3\.7.*panels.max_width_m.*panels.max_length_m/);
  const thick = isfAnalysis(document([flat()], 'AL5005-8.0-1500x3000')).panels[0]!;
  assert.equal(thick.thickness_ok, false); assert.match(thick.fix!, /8 mm > limit 6.35 mm; choose thinner stock/);
  assert.equal(one(flat(), 6.35).thickness_ok, true); assert.equal(one(flat(), 6.35001).thickness_ok, false);
  assert.equal(one(flat(), 2.5).min_thickness_mm, 2.5);
  assert.equal(isfAnalysis(document([flat()], 'unknown')).thickness_mm, 3);
  for (const value of [0, -1, NaN, Infinity]) assert.throws(() => one(flat(), value), /positive and finite/);
  const margin = 2 * (ISF_CELL.clamping_border_m + ISF_CELL.skirt_run_m);
  assert.equal(one(flat(3.7 - margin, 1.5 - margin)).envelope_ok, true);
  assert.equal(one(flat(3.7 - margin + 2e-6, 1.5 - margin)).envelope_ok, false);
  assert.equal(one(flat(3.7 - margin, 1.5 - margin + 2e-6)).envelope_ok, false);
});

test('circular reconstruction preserves all corners, the midpoint, and the radius-only minor arc convention', () => {
  for (const mid of [true, false]) for (const angle of [40, 120, 150]) {
    const p = circular(angle, mid), grid = panelGrid(p), expected = panelGrid(circular(angle));
    grid.forEach((row, i) => row.forEach((point, j) => vectorNear(point, expected[i]![j]!)));
    assert.ok(grid[2]![0]![2] > grid[0]![0]![2]); verifyFit(one(p));
  }
  const major = panelGrid(circular(240)); near(major[2]![0]![2], 0.4);
  const steep = one(circular(150));
  assert.ok(steep.max_wall_angle_deg > 70, `expected > 70 deg, got ${steep.max_wall_angle_deg}`);
  assert.equal(steep.wall_angle_ok, false); assert.equal(steep.pass, false);
  assert.match(steep.fix!, /max wall angle.*limit 60 deg/);
});

test('cone reconstruction preserves circular rings, straight rulings and its four corners', () => {
  const half = Math.PI / 6, big = 0.6, small = 0.3, height = 0.5, slant = Math.hypot(big - small, height);
  const at = (radius: number, angle: number, z: number): Point3 => [radius * Math.cos(angle), radius * Math.sin(angle), z];
  const p: Panel = { ...base, kind: 'cone', corners: [at(big, -half, 0), at(big, half, 0), at(small, half, height), at(small, -half, height)],
    sector: { outer_radius_m: big * slant / (big - small), inner_radius_m: small * slant / (big - small), angle_deg: 60 * (big - small) / slant } };
  const grid = panelGrid(p);
  [grid[0]![0]!, grid[4]![0]!, grid[4]![4]!, grid[0]![4]!].forEach((point, i) => vectorNear(point, p.corners[i]!));
  grid.forEach((row, i) => row.forEach((point, j) => vectorNear(point, at(big + (small - big) * j / 4, -half + 2 * half * i / 4, height * j / 4))));
  verifyFit(one(p));
});

test('double grids interpolate exactly; reversed winding retains angles; a folded grid exposes undercuts', () => {
  const grid = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j): Point3 => [i / 4, j / 8, (i - 2) ** 2 / 20 + (j - 2) ** 2 / 30]));
  const p: Panel = { ...base, kind: 'double', grid, uv: [0, 0, 1, 1] };
  assert.equal(panelGrid(p), grid); verifyFit(one(p));
  near(one(p).max_wall_angle_deg, one({ ...p, grid: [...grid].reverse() }).max_wall_angle_deg);
  const fold = { ...p, grid: grid.map((row, i) => row.map(([, y]): Point3 => [[0, 0.4, 0.8, 0.6, 1][i]!, y, 0])) };
  const result = one(fold);
  assert.equal(result.undercut, true); assert.equal(result.wall_angle_ok, false); assert.equal(result.thinning_ok, false);
  near(result.max_wall_angle_deg, 180); assert.match(result.fix!, /undercut.*reduce panels/);
  assert.throws(() => one({ ...p, grid: grid.slice(1) }), /5x5/);
  assert.throws(() => one({ ...p, grid: grid.map(row => row.map(() => [NaN, 0, 0])) }), /finite 5x5/);
});

test('analytical V-shaped walls enforce the 60 degree angle and cosine thinning limits, including forming depth', () => {
  const vee = (angle_deg: number, scale = 1): Panel => ({ ...base, kind: 'double', uv: [0, 0, 1, 1],
    grid: Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j): Point3 => {
      const x = (i - 2) / 10; return [x, j / 10, Math.abs(x) * Math.tan(angle_deg * Math.PI / 180) * scale];
    })) });
  for (const angle of [30, 60, 75]) {
    const result = one(vee(angle));
    near(result.max_wall_angle_deg, angle); near(result.min_thickness_mm, 3 * Math.cos(angle * Math.PI / 180));
    assert.equal(result.wall_angle_ok, angle <= 60); assert.equal(result.thinning_ok, angle <= 60); assert.equal(result.pass, angle <= 60);
    if (angle > 60) assert.match(result.fix!, /max wall angle 75 deg; limit 60 deg.*reduce panels.max_width_m/);
  }
  const deep = one(vee(45, 10)); near(deep.forming_depth_m, 2); assert.equal(deep.envelope_ok, false);
  assert.match(deep.fix!, /depth 2 m.*1.27 m.*reduce forming depth/);
});

test('type aggregation keeps a deterministic representative and worst metrics without mutating the document', () => {
  const doc = document([flat(), { ...flat(3.6), id: 'P2' }, { ...flat(), id: 'P3', type: 'T2' }]), before = JSON.stringify(doc);
  const analysis = api.isfAnalysis(doc), summary = api.isfSummary(doc);
  assert.equal(summary.total_panels, 3); assert.equal(summary.passed, 2); assert.equal(summary.failed, 1); assert.equal(summary.pass, false);
  assert.equal(summary.unique_types, 2); assert.equal(summary.worst_panel, 'P2'); assert.match(summary.fix!, /blank with skirt/);
  const type = analysis.types[0]!;
  assert.equal(type.representative.id, 'P1'); assert.equal(type.count, 2); assert.equal(type.pass, false); near(type.blank_with_skirt_m[0], 4.014);
  assert.deepEqual(analysis, isfAnalysis({ ...doc, panels: { ...doc.panels, items: [...doc.panels.items].reverse() } }));
  assert.deepEqual(formats.isf(doc), formats.isf(doc)); assert.equal(JSON.stringify(doc), before);
  const empty = isfAnalysis(document([])).summary;
  assert.equal(empty.worst_panel, null); assert.equal(empty.fix, null); assert.equal(empty.total_panels, 0); assert.equal(empty.pass, true);
});

// Split STEP arguments at top-level commas, retaining nested aggregates and quoted strings.
function args(text: string): string[] {
  const out: string[] = []; let depth = 0, quoted = false, start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "'") { if (quoted && text[i + 1] === "'") { i++; continue; } quoted = !quoted; }
    if (quoted) continue;
    if (text[i] === '(') depth++; if (text[i] === ')') depth--;
    if (text[i] === ',' && depth === 0) { out.push(text.slice(start, i)); start = i + 1; }
  }
  out.push(text.slice(start)); return out;
}
const aggregate = (text: string) => args(text.slice(1, -1));
function verifyStep(text: string, panel: IsfPanel) {
  assert.ok(text.startsWith('ISO-10303-21;\nHEADER;\n')); assert.ok(text.endsWith('ENDSEC;\nEND-ISO-10303-21;\n'));
  assert.match(text, /FILE_SCHEMA\(\('AUTOMOTIVE_DESIGN'\)\);/); assert.match(text, /2026-01-01T00:00:00/);
  assert.equal(text.split('ENDSEC;').length, 3); assert.match(text, /SI_UNIT\(.MILLI.,.METRE.\)/);
  assert.match(text, /PLANE_ANGLE_UNIT/); assert.match(text, /SOLID_ANGLE_UNIT/); assert.match(text, /UNCERTAINTY_MEASURE_WITH_UNIT\(LENGTH_MEASURE\(0.01\)/);
  const data = text.split('\nDATA;\n')[1]!.split('\nENDSEC;')[0]!;
  const definitions = [...data.matchAll(/^#(\d+)=(.*);$/gm)], entities = new Map(definitions.map(m => [`#${m[1]}`, m[2]!]));
  assert.equal(definitions.length, entities.size, 'entity IDs defined exactly once'); assert.ok(entities.size > 50);
  for (const value of entities.values()) for (const ref of value.replace(/'(?:''|[^'])*'/g, '').matchAll(/#\d+/g)) assert.ok(entities.has(ref[0]), `dangling ${ref[0]}`);
  const records = (kind: string) => [...entities].filter(([, value]) => value.startsWith(kind + '('));
  const fields = (id: string) => { const value = entities.get(id)!; return args(value.slice(value.indexOf('(') + 1, -1)); };
  const xyz = (id: string): Point3 => aggregate(fields(id)[1]!).map(Number) as Point3;
  const splines = records('B_SPLINE_SURFACE_WITH_KNOTS'); assert.equal(splines.length, 1);
  const s = fields(splines[0]![0]), controlIds = aggregate(s[3]!).map(aggregate), control = controlIds.map(row => row.map(xyz));
  assert.equal(control.length, 5); assert.ok(control.every(row => row.length === 5)); assert.equal(s[1], '3'); assert.equal(s[2], '3');
  for (const index of [8, 9]) { assert.deepEqual(aggregate(s[index]!).map(Number), [4, 1, 4]); assert.equal(aggregate(s[index]!).map(Number).reduce((a, b) => a + b), 5 + 3 + 1); }
  for (const index of [10, 11]) assert.deepEqual(aggregate(s[index]!).map(Number), [0, 0.5, 1]);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) vectorNear(surface(control, i / 4, j / 4), panel.grid_m[i]![j]!.map(x => x * 1000) as Point3, 1e-4);
  assert.equal(records('EDGE_CURVE').length, 4); assert.equal(records('B_SPLINE_CURVE_WITH_KNOTS').length, 4);
  assert.equal(records('ADVANCED_FACE').length, 1); assert.equal(records('OPEN_SHELL').length, 1); assert.equal(records('CLOSED_SHELL').length, 0);
  assert.equal(records('MANIFOLD_SOLID_BREP').length, 0);
  const representation = records('MANIFOLD_SURFACE_SHAPE_REPRESENTATION')[0]!, model = aggregate(fields(representation[0])[1]!)[0]!;
  assert.ok(entities.get(model)!.startsWith('SHELL_BASED_SURFACE_MODEL('));
  const shell = aggregate(fields(model)[1]!)[0]!, face = aggregate(fields(shell)[1]!)[0]!;
  assert.equal(face, records('ADVANCED_FACE')[0]![0]); assert.equal(fields(face)[2], splines[0]![0]); assert.equal(fields(face)[3], '.T.');
  const bound = aggregate(fields(face)[1]!)[0]!, loop = fields(bound)[1]!, oriented = aggregate(fields(loop)[1]!);
  assert.equal(bound, records('FACE_OUTER_BOUND')[0]![0]); assert.equal(oriented.length, 4);
  const boundaries = [controlIds.map(row => row[0]!), controlIds[4]!, controlIds.map(row => row[4]!).reverse(), [...controlIds[0]!].reverse()];
  const endpoints: string[][] = [];
  oriented.forEach((id, i) => {
    const o = fields(id); assert.equal(o[4], '.T.'); const edge = fields(o[3]!), curveFields = fields(edge[3]!);
    assert.equal(edge[4], '.T.'); assert.equal(curveFields[1], '3'); assert.deepEqual(aggregate(curveFields[2]!), boundaries[i]);
    assert.deepEqual(aggregate(curveFields[6]!).map(Number), [4, 1, 4]); assert.deepEqual(aggregate(curveFields[7]!).map(Number), [0, 0.5, 1]);
    assert.equal(fields(edge[1]!)[1], boundaries[i]![0]); assert.equal(fields(edge[2]!)[1], boundaries[i]!.at(-1));
    endpoints.push([edge[1]!, edge[2]!]);
  });
  endpoints.forEach((pair, i) => assert.equal(pair[1], endpoints[(i + 1) % 4]![0], 'closed oriented loop'));
}

const recipes: any[][] = [...read('docs/RECIPES.md').matchAll(/^```json\r?\n([\s\S]*?)^```/gm)].map(m => JSON.parse(m[1]!)).filter(Array.isArray);
function specFrom(recipe: any[]): Spec {
  const [, initial] = recipe[0], [, frame] = recipe[1], [, panels] = recipe[2];
  return { id: initial.name, profile: initial.profile, surface: initial.surface, frame, panels: { joint_m: 0.01, ...panels } };
}
for (const [label, index] of [['free', 3], ['formfind', 4]] as const) test(`${label}: real robotic-forming export has valid STEP topology and exact interpolation`, async () => {
  const doc = buildDoc(specFrom(recipes[index]!), await registry()), before = JSON.stringify(doc), analysis = isfAnalysis(doc), files = formats.isf(doc);
  assert.equal(doc.profile, 'robotic-forming'); assert.ok(doc.panels.items.some(p => p.kind === 'double'));
  assert.equal(files[0]!.name, 'isf-manifest.json'); assert.equal(files.length, analysis.types.length + 1);
  assert.deepEqual(files.slice(1).map(f => f.name), files.slice(1).map(f => f.name).sort());
  const manifest = JSON.parse(files[0]!.text);
  assert.deepEqual(manifest.cell, ISF_CELL); assert.equal(manifest.cell.verified, false); assert.equal(manifest.framespec, 1);
  assert.equal(manifest.id, doc.id); assert.equal(manifest.profile, doc.profile); assert.equal(manifest.sheet, doc.panels.sheet);
  assert.deepEqual(manifest.summary, analysis.summary); assert.equal(manifest.panels.length, doc.panels.items.length);
  assert.equal(manifest.notice, NOTICE); assert.equal(manifest.joint_stiffness_requirement, JOINT_STIFFNESS_REQUIREMENT);
  assert.equal(manifest.interim_deflection_margin, DEFLECTION_MARGIN);
  for (const row of manifest.types) {
    const file = files.find(f => f.name === row.step_file)!;
    assert.ok(file.text.includes(NOTICE)); assert.ok(file.text.includes(`spec_hash: ${doc.spec_hash}`)); assert.ok(file.text.includes(ISF_CELL.id));
    const representative = analysis.panels.find(p => p.id === row.representative_panel)!;
    verifyFit(representative); verifyStep(file.text, representative);
  }
  assert.deepEqual(formats.isf(doc), files); assert.equal(JSON.stringify(doc), before);
});

test('STEP strings are ASCII and filenames remain unique after sanitization and case folding', () => {
  const doc = document(['T/1', 'T?1', 't_1', '../escape', 'CON'].map((type, i) => ({ ...flat(), type, id: `P${i}` })));
  doc.notice = "Review 'quoted' \\ Unicode \u03b1\nnext line #999;";
  const files = formats.isf(doc), names = files.slice(1).map(f => f.name.toLowerCase());
  assert.equal(new Set(names).size, 5); assert.ok(names.every(n => /^[a-z0-9][a-z0-9._-]*\.stp$/.test(n))); assert.ok(names.includes('t-con.stp'));
  for (const file of files.slice(1)) { assert.doesNotMatch(file.text, /[^\x00-\x7f]/); assert.match(file.text, /''quoted''/); assert.match(file.text, /\\X2\\03B1\\X0\\/); }
});

test('MCP contract retains its exact defaults/results and fits the stricter requested byte budget', t => {
  const bytes = Buffer.byteLength(JSON.stringify(definitions)) + Buffer.byteLength(instructions);
  assert.ok(bytes <= 8990, `${bytes} bytes`); assert.ok(Buffer.byteLength(instructions) <= 600);
  const definition = definitions.find(d => d.name === 'design_export')!;
  assert.deepEqual((definition.inputSchema as any).properties.format.enum, ['json', 'schedule', 'dxf', 'svg', 'isf', 'robot']);
  t.diagnostic(`contract ${bytes} bytes; instructions ${Buffer.byteLength(instructions)} bytes`);
});

test('MCP stdio exports both real designs, grouped STEP hashes, preview, and no temporary leftovers', () => {
  const ws = workspace(), calls = [3, 4].flatMap(i => [...recipes[i]!.slice(0, 3).map(([name, a]: any[]) =>
    [name, { ...a, ...(name === 'design_new' ? {} : { design: recipes[i]![0][1].name }) }]),
  ['design_export', { design: recipes[i]![0][1].name, format: 'isf' }]]);
  const messages = [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    ...calls.map(([name, arguments_], i) => ({ jsonrpc: '2.0', id: i + 2, method: 'tools/call', params: { name, arguments: arguments_ } }))];
  const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input: messages.map(m => JSON.stringify(m)).join('\n') + '\n', encoding: 'utf8', timeout: 60000, maxBuffer: 4 * 1024 * 1024,
  });
  assert.equal(child.error, undefined); assert.equal(child.status, 0, child.stderr); assert.equal(child.stderr, '');
  const replies = child.stdout.trim().split('\n').map(line => JSON.parse(line)); assert.equal(replies.length, calls.length + 1);
  const results = replies.slice(1).map(reply => {
    assert.equal(reply.error, undefined); assert.equal(reply.result.isError, undefined, reply.result.content[0].text);
    return JSON.parse(reply.result.content[0].text);
  });
  for (const result of [results[3], results[7]]) {
    assert.equal(result.files.length, 3); assert.ok(Buffer.byteLength(JSON.stringify(result)) < 8192);
    const group = result.files.find((f: any) => f.path.endsWith('/*.stp'));
    const manifestEntry = result.files.find((f: any) => f.path.endsWith('/isf-manifest.json'));
    const preview = result.files.find((f: any) => f.path.endsWith('/preview.html'));
    const manifest = JSON.parse(readFileSync(join(ws, manifestEntry.path), 'utf8'));
    assert.deepEqual(result.isf, manifest.summary); assert.ok(readFileSync(join(ws, preview.path), 'utf8').includes(NOTICE));
    const folder = join(ws, group.path.slice(0, -5)), names = readdirSync(folder).filter(n => n.endsWith('.stp')).sort();
    assert.equal(names.length, group.count); assert.equal(group.count, manifest.types.length);
    const contents = names.map(n => readFileSync(join(folder, n)));
    assert.equal(group.bytes, contents.reduce((sum, buffer) => sum + buffer.length, 0));
    assert.equal(group.sha256, createHash('sha256').update(Buffer.concat(contents)).digest('hex'));
  }
  const all = readdirSync(ws, { recursive: true }).map(String); assert.ok(all.every(n => !n.includes('.tmp-')));
});

test('standalone STEP headers carry the stale hash for archival without a design.json fallback', () => {
  const ws = workspace(), doc = document([flat()]), step = formats.isf(doc)[1]!;
  writeExports(ws, 'demo', 'latest', [{ name: step.name, content: step.text }], doc.spec_hash);
  const hash = 'abcdef0123456789';
  writeExports(ws, 'demo', 'latest', [{ name: step.name, content: step.text.replace(doc.spec_hash!, hash) }], hash);
  const folder = join(ws, 'designs/demo/exports');
  assert.ok(readFileSync(join(folder, 'stale-12345678', step.name), 'utf8').includes(doc.spec_hash!));
  assert.ok(readFileSync(join(folder, 'latest', step.name), 'utf8').includes(hash));
  assert.ok(readdirSync(ws, { recursive: true }).map(String).every(n => !n.includes('.tmp-')));
});
