import { equal as eq, deepEqual as same, ok, match, doesNotMatch as excludes } from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DesignDoc, Member, Point3, Spec } from '../src/model.ts';
import { NOTICE, JOINT_STIFFNESS_REQUIREMENT } from '../src/model.ts';
import { DEFLECTION_MARGIN } from '../src/deflection-margin.ts';
import { buildDoc, registry } from '../src/design.ts';
import { api, formats } from '../src/modules/export/module.ts';
import { robotAnalysis as analyse, robotSection, ROBOT_CELL, ROBOT_DIRECTIONS } from '../src/modules/export/robot-frame.ts';
import { centreline } from '../src/modules/export/parts-geometry.ts';
import { definitions, instructions } from '../../mcp/src/tools/index.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const fixture = (): DesignDoc => JSON.parse(read('judge/fixtures/design/base/vault-good.json'));
const near = (a: number, b: number, tolerance = 1e-8) => ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);
const dot = (a: Point3, b: Point3) => a.reduce((sum, x, i) => sum + x * b[i]!, 0);
const minus = (a: Point3, b: Point3): Point3 => a.map((x, i) => x - b[i]!) as Point3;
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (p: Point3): Point3 => p.map(x => x / Math.hypot(...p)) as Point3;
const vnear = (a: Point3, b: Point3, t = 1e-8) => a.forEach((x, i) => near(x, b[i]!, t));
const member = (id = 'M1', end: Point3 = [1, 0, 0], section = 'SHS100x100x5.0'): Member =>
  ({ id, role: 'rib', section, start: [0, 0, 0], end, shape: 'straight', length_m: Math.hypot(...end), mass_kg: 10 });
function docOf(members: Member[] = [member()], profile = 'conventional-2026'): DesignDoc {
  const base = fixture();
  return { ...base, spec_hash: '1234567890abcdef', profile, frame: { ...base.frame, members, supports: [] },
    panels: { ...base.panels, items: [] }, connections: [] };
}
function jointDoc(angle = 20, profile = 'conventional-2026'): DesignDoc {
  const rad = angle * Math.PI / 180, doc = docOf([member('A'), member('B', [Math.cos(rad), Math.sin(rad), 0])], profile);
  doc.connections = [{ id: 'J1', members: ['A', 'B'], at: [0, 0, 0], type: 'weld' }]; return doc;
}
const one = (m: Member, profile?: string) => analyse(docOf([m], profile)).members[0]!;

test('catalogue, custom sections and fallback', () => {
  for (const [name, family, depth, width, wall] of [
    ['CHS88.9x4.0', 'CHS', 88.9, 88.9, 4], ['SHS100x100x5.0', 'SHS', 100, 100, 5],
    ['RHS150x100x5.0', 'RHS', 150, 100, 5], ['unknown', 'custom', 100, 100, 5],
  ] as const) same(robotSection(member('M', [1, 0, 0], name)), { family, depth_mm: depth, width_mm: width, wall_mm: wall });
  const stamp = { source: 'test dimensions', verified: false, fy_mpa: 250 };
  const customs = [{ family: 'CHS', od_mm: 90, t_mm: 4 }, { family: 'RHS', b_mm: 80, d_mm: 120, t_mm: 6 },
    { family: 'I', d_mm: 200, bf_mm: 100, tf_mm: 12, tw_mm: 7 }] as const;
  customs.forEach((custom, i) => {
    const section = robotSection({ ...member(), custom: { ...custom, ...stamp } });
    same([section.depth_mm, section.width_mm, section.wall_mm], [[90, 90, 4], [120, 80, 6], [200, 100, 7]][i]);
  });
});

test('member limits and exact teaching fixes', () => {
  eq(one(member()).pass, true);
  const big = one(member('big', [1, 0, 0], 'RHS241x100x5'));
  eq(big.section_ok, false); eq(big.pass, false);
  eq(big.fix, 'member big: section 241 mm > 240 mm; choose a section <= 240 mm');
  eq(one(member('edge', [12, 0, 0], 'SHS240x240x5')).pass, true);
  const long = one(member('long', [12.1, 0, 0])); eq(long.length_ok, false);
  eq(long.fix, 'member long: length 12100 mm > 12000 mm; split into lengths <= 12000 mm');
  const arc: Member = { ...member('arc'), shape: 'arc', start: [0.49, 0, 0], mid: [0, 0.49, 0], end: [-0.49, 0, 0], radius_m: 0.49 };
  eq(one(arc).bend_ok, false);
  eq(one(arc).fix, 'member arc: bend radius 490 mm < 500 mm (5 x depth); increase radius or reduce section depth');
  eq(one({ ...arc, radius_m: 0.5 }).bend_ok, true); same(one(arc).path_m, centreline(arc));
  const spline: Member = { ...member(), shape: 'spline', path: [[0, 0, 0], [0.5, 0, 0.2], [1, 0, 0]] };
  eq(one(spline).bend_ok, false); match(one(spline).fix!, /switch profile to robotic-forming/);
  eq(one(spline, 'robotic-forming').pass, true);
});

test('orthogonal joint and analytic torch direction', () => {
  const doc = jointDoc(90); doc.frame.members.push(member('C', [0, 0, 1])); doc.connections[0]!.members.push('C');
  const result = analyse(doc), j = result.connections[0]!;
  eq(j.strategy, 'laser-cope-tab'); near(j.min_angle_deg, 90); eq(j.pass, true); eq(j.torch_ok, true);
  vnear(j.torch_approach, [-1 / Math.sqrt(3), -1 / Math.sqrt(3), -1 / Math.sqrt(3)]);
  near(j.torch_clearance_deg, Math.acos(-1 / Math.sqrt(3)) * 180 / Math.PI);
  same(j.interlock_tab_mm, [12, 6]); near(j.cope_bevel_deg!, 0); near(j.coping_zone_mm, 100);
  eq(result.weld_seams.length, 1); eq(result.weld_seams[0]!.leg_mm, 6);
  same(result.weld_seams[0]!.at_mm, [0, 0, 0]); eq(result.weld_seams[0]!.notice, NOTICE);
  const angled = analyse(jointDoc(60)).connections[0]!; near(angled.cope_bevel_deg!, 30); near(angled.coping_zone_mm, 100 / Math.sin(Math.PI / 3));
  near(analyse(jointDoc(40)).connections[0]!.cope_bevel_deg!, 45);
});

test('endpoints, crossings, duplicate and identical rays', () => {
  const doc = jointDoc(90); doc.frame.members[0] = { ...member('A'), start: [1, 0, 0], end: [0, 0, 0] };
  doc.connections[0]!.members.push('A');
  const end = analyse(doc).connections[0]!; eq(end.rays.length, 2); eq(end.rays[0]!.end, 'end'); vnear(end.rays[0]!.dir, [1, 0, 0]);
  doc.frame.members[0] = { ...member('A'), start: [-1, 0, 0] };
  const crossing = analyse(doc).connections[0]!; eq(crossing.rays.length, 3); near(crossing.min_angle_deg, 90);
  same(crossing.rays.filter(r => r.member_id === 'A').map(r => r.end), ['crossing', 'crossing']);
  doc.frame.members[0] = { ...member('A'), shape: 'spline', path: [[-1, 0, 0], [0, 0, 0], [1, 0, 1]] };
  const kink = analyse(doc).connections[0]!.rays.filter(r => r.member_id === 'A');
  vnear(kink[0]!.dir, [-1, 0, 0]); vnear(kink[1]!.dir, [Math.SQRT1_2, 0, Math.SQRT1_2]);
  const coincident = jointDoc(0), j = analyse(coincident).connections[0]!;
  eq(j.rays.length, 2); eq(j.min_angle_deg, 0); eq(j.strategy, 'refused');
  coincident.connections[0]!.members.push('missing'); match(analyse(coincident).summary.fix!, /repair connection member references/);
});

test('acute, cone, WAAM and spline routing', () => {
  const conventional = analyse(jointDoc()), j = conventional.connections[0]!;
  near(j.min_angle_deg, 20); eq(j.strategy, 'refused'); eq(j.pass, false); eq(conventional.summary.refused_joints, 1);
  match(j.fix!, /20 deg \(< 35 deg weld torch cone\).*robotic-forming/); eq(conventional.weld_seams.length, 0);
  eq(analyse(jointDoc(35)).connections[0]!.strategy, 'laser-cope-tab');
  const doc = jointDoc(20, 'robotic-forming'), result = analyse(doc), node = result.waam_nodes[0]!;
  eq(result.connections[0]!.strategy, 'waam-node'); eq(node.pass, true); eq(result.summary.pass, true);
  near(node.hub_radius_mm, 65); eq(node.stub_length_mm, 292); eq(node.wall_mm, 8);
  eq(node.step_file, 'node-J1.stp'); eq(result.weld_seams.length, 2);
  result.weld_seams.forEach((s, i) => { vnear(s.at_mm, node.stub_tips_mm[i]!); vnear(s.normal, node.rays[i]!.dir); eq(s.strategy, 'waam-node'); });
  ok(formats.robot(doc).some(f => f.name === node.step_file));
  const five = docOf([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1]].map((p, i) => member(`M${i}`, p as Point3)), 'robotic-forming');
  five.connections = [{ id: 'hub', members: five.frame.members.map(m => m.id), at: [0, 0, 0], type: 'weld' }];
  const hub = analyse(five).waam_nodes[0]!; ok(hub.max_overhang_deg > 45); eq(hub.pass, true);
  match(hub.overhang_warning!, /multi-axis robotic WAAM tilt-turn positioner required/);
  const spline = jointDoc(90, 'robotic-forming');
  spline.frame.members[0] = { ...member('A'), shape: 'spline', path: [[0, 0, 0], [1, 0, 0]] };
  eq(analyse(spline).connections[0]!.strategy, 'waam-node');
});

test('WAAM envelope and 66-axis search', () => {
  const doc = jointDoc(20, 'robotic-forming'); doc.connections[0]!.node = { angle_deg: 20, zone_m: 2 };
  const limited = analyse(doc).waam_nodes[0]!; eq(limited.stub_length_mm, 350);
  doc.frame.members.forEach(m => { m.section = 'CHS1000x10'; });
  const result = analyse(doc), node = result.waam_nodes[0]!;
  ok(Math.max(...node.bbox_mm) > 900); eq(node.bbox_ok, false); eq(node.pass, false);
  eq(result.connections[0]!.pass, false); eq(result.summary.pass, false); match(node.fix!, /> 900 mm; reduce section size or split the node/);
  ok(result.weld_seams.every(s => !s.pass));
  const rays = analyse(jointDoc(20, 'robotic-forming')), joint = rays.connections[0]!, n = rays.waam_nodes[0]!;
  eq(ROBOT_DIRECTIONS.length, 66); ROBOT_DIRECTIONS.forEach(d => near(Math.hypot(...d), 1));
  const cone = (axis: Point3) => Math.min(...joint.rays.map(r => Math.acos(Math.max(-1, Math.min(1, dot(axis, r.dir)))) * 180 / Math.PI));
  const overhang = (axis: Point3) => Math.max(...joint.rays.map(r => Math.acos(Math.min(1, Math.abs(dot(axis, r.dir)))) * 180 / Math.PI));
  near(joint.torch_clearance_deg, cone(joint.torch_approach)); near(n.max_overhang_deg, overhang(n.build_axis));
  ROBOT_DIRECTIONS.forEach(d => { ok(cone(d) <= joint.torch_clearance_deg + 1e-9); ok(overhang(d) >= n.max_overhang_deg - 1e-9); });
  near(Math.hypot(...joint.torch_approach), 1); near(Math.hypot(...n.build_axis), 1);
});

test('wind uplift: 0.9G, anchors and provenance', () => {
  const doc = docOf(); doc.frame.members[0]!.mass_kg = 100; doc.loads.cladding_dead_kpa = 0.1;
  doc.panels.items = [{ id: 'P', type: 'T', kind: 'flat', corners: [[0, 0, 2], [10, 0, 2], [10, 10, 2], [0, 10, 2]],
    area_m2: 100, developed: { width_m: 10, length_m: 10 } }];
  doc.frame.supports = Array.from({ length: 4 }, () => ({ at: [0, 0, 0] as Point3 }));
  const w = analyse(doc).wind_uplift, gross = 0.72 * 0.9 * 85, dead = 100 * 9.81 / 1000 + 10;
  near(w.plan_area_m2, 85); near(w.steel_mass_kg, 100); near(w.cladding_mass_kg, 10000 / 9.81); near(w.dead_kn, dead);
  near(w.gross_uplift_kn, gross); near(w.net_uplift_kn, gross - 0.9 * dead); near(w.anchor_tension_kn, (gross - 0.9 * dead) / 4);
  eq(w.tie_down_required, true); eq(w.preliminary, true); eq(w.verified, false);
  match(w.basis, /AS\/NZS 1170.2.*Region A2.*not certified.*licensed engineer/);
  doc.frame.supports = []; near(analyse(doc).wind_uplift.anchor_tension_kn, w.net_uplift_kn);
  doc.brief_measured = { footprint_m2: 40 } as DesignDoc['brief_measured']; near(analyse(doc).wind_uplift.plan_area_m2, 40);
  doc.frame.members[0]!.mass_kg = 100000; const heavy = analyse(doc).wind_uplift;
  eq(heavy.net_uplift_kn, 0); eq(heavy.anchor_tension_kn, 0); eq(heavy.tie_down_required, false);
  delete doc.brief_measured; doc.panels.items = []; doc.frame.members = [member('D', [3, 4, 2])];
  near(analyse(doc).wind_uplift.plan_area_m2, 12);
});
function args(value: string): string[] {
  const out: string[] = []; let start = 0, depth = 0, quoted = false;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "'") { if (quoted && value[i + 1] === "'") { i++; continue; } quoted = !quoted; }
    if (quoted) continue;
    if (value[i] === '(') depth++; if (value[i] === ')') depth--;
    if (!depth && value[i] === ',') { out.push(value.slice(start, i)); start = i + 1; }
  }
  out.push(value.slice(start)); return out;
}
const items = (value: string) => args(value.slice(1, -1));
function verifyStep(text: string) {
  ok(text.startsWith('ISO-10303-21;\nHEADER;\n')); ok(text.endsWith('ENDSEC;\nEND-ISO-10303-21;\n'));
  match(text, /FILE_SCHEMA\(\('AUTOMOTIVE_DESIGN'\)\)/); match(text, /2026-01-01T00:00:00/);
  match(text, /SI_UNIT\(\.MILLI\.,\.METRE\.\)/); excludes(text, /[^\x00-\x7f]|NaN|Infinity|undefined/);
  match(text, /MANIFOLD_SURFACE_SHAPE_REPRESENTATION/); match(text, /OPEN_SHELL/);
  const data = text.split('\nDATA;\n')[1]!.split('\nENDSEC;')[0]!, rows = [...data.matchAll(/^#(\d+)=(.*);$/gm)];
  const entities = new Map(rows.map(m => [`#${m[1]}`, m[2]!])); eq(entities.size, rows.length);
  for (const value of entities.values()) for (const ref of value.replace(/'(?:''|[^'])*'/g, '').matchAll(/#\d+/g)) ok(entities.has(ref[0]), `dangling ${ref[0]}`);
  const records = (kind: string) => [...entities].filter(([, value]) => value.startsWith(kind + '(')).map(([id]) => id);
  const fields = (id: string) => { const value = entities.get(id)!; ok(value, id); return args(value.slice(value.indexOf('(') + 1, -1)); };
  const xyz = (id: string): Point3 => items(fields(id)[1]!).map(Number) as Point3;
  const points = records('CARTESIAN_POINT').map(xyz); ok(points.length > 0);
  points.forEach(p => { eq(p.length, 3); ok(p.every(Number.isFinite)); });
  records('DIRECTION').forEach(id => near(Math.hypot(...xyz(id)), 1, 2e-9));
  const faces = records('ADVANCED_FACE'); ok(faces.length > 0);
  const shellFaces = records('OPEN_SHELL').flatMap(id => items(fields(id)[1]!));
  eq(new Set(shellFaces).size, faces.length); eq(shellFaces.length, faces.length);
  const shells = records('OPEN_SHELL').map(id => ({ label: fields(id)[0]!.slice(1, -1), count: items(fields(id)[1]!).length }));
  const edgeUses = new Map<string, boolean[]>();
  for (const id of faces) {
    const face = fields(id), bounds = items(face[1]!); eq(bounds.length, 1); eq(face[3], '.T.');
    ok(entities.get(face[2]!)!.startsWith('PLANE('));
    const pose = fields(fields(face[2]!)[1]!), origin = xyz(pose[1]!), normal = xyz(pose[2]!), x = xyz(pose[3]!); near(dot(normal, x), 0, 2e-9);
    const bound = fields(bounds[0]!), loop = fields(bound[1]!), oriented = items(loop[1]!); eq(bound[2], '.T.'); eq(oriented.length, 3);
    const ends: string[][] = [], vertices: Point3[] = [];
    for (const oid of oriented) {
      const o = fields(oid), edge = fields(o[3]!), forward = o[4] === '.T.';
      const uses = edgeUses.get(o[3]!) ?? []; uses.push(forward); edgeUses.set(o[3]!, uses);
      eq(edge[4], '.T.'); ok(entities.get(edge[3]!)!.startsWith('LINE('));
      const a = xyz(fields(edge[1]!)[1]!), b = xyz(fields(edge[2]!)[1]!);
      const line = fields(edge[3]!), vector = fields(line[2]!), dir = xyz(vector[1]!); vnear(xyz(line[1]!), a);
      vnear(a.map((n, i) => n + dir[i]! * Number(vector[2])) as Point3, b, 2e-5);
      const pair = forward ? [edge[1]!, edge[2]!] : [edge[2]!, edge[1]!]; ends.push(pair);
      const p = forward ? a : b; vertices.push(p); near(dot(minus(p, origin), normal), 0, 2e-5);
    }
    ends.forEach((pair, i) => eq(pair[1], ends[(i + 1) % 3]![0], 'closed loop'));
    ok(dot(cross(minus(vertices[1]!, vertices[0]!), minus(vertices[2]!, vertices[0]!)), normal) > 0, 'face winding');
  }
  for (const uses of edgeUses.values()) { ok(uses.length <= 2); if (uses.length === 2) ok(uses[0] !== uses[1]); }
  return { points, shells, faces: faces.length };
}
function faceCount(doc: DesignDoc, nodeFile?: string) {
  const a = analyse(doc), nodeCount = (n: typeof a.waam_nodes[number]) => 8 + n.rays.reduce((s, r) => s + (r.family === 'CHS' ? 32 : 16), 0);
  if (nodeFile) return nodeCount(a.waam_nodes.find(n => n.step_file === nodeFile)!);
  return a.members.reduce((s, m) => s + (m.path_m.length - 1) * (m.family === 'CHS' ? 32 : 16), 0) + a.waam_nodes.reduce((s, n) => s + nodeCount(n), 0);
}

test('STEP dimensions, hollow walls and transported frames', () => {
  for (const [section, width, depth, wall, sides] of [['RHS150x100x5', 100, 150, 5, 4], ['CHS88.9x4', 88.9, 88.9, 4, 8]] as const) {
    const doc = docOf([member('tube', [0, 0, 2], section)]), file = formats.robot(doc)[2]!, s = verifyStep(file.text);
    eq(s.faces, sides * 4); eq(s.shells.length, 2);
    const start = s.points.filter(p => Math.abs(p[2]) < 1e-8), bound = (k: number) => Math.max(...start.map(p => p[k]!)) - Math.min(...start.map(p => p[k]!));
    near(bound(0), depth); near(bound(1), width); near(Math.max(...s.points.map(p => p[2])), 2000);
    ok(start.some(p => Math.abs(Math.abs(p[0]) - (depth / 2 - wall)) < 1e-8));
  }
  const arc: Member = { ...member('arc'), shape: 'arc', start: [1, 0, 0], mid: [Math.SQRT1_2, Math.SQRT1_2, 0], end: [0, 1, 0], radius_m: 1 };
  const doc = docOf([arc]), s = verifyStep(formats.robot(doc)[2]!.text);
  eq(s.faces, faceCount(doc));
  s.points.forEach(p => near(Math.min(...[45, 50].map(z => Math.abs(Math.abs(p[2]) - z))), 0));
});

test('WAAM local +Z build frame', () => {
  const doc = jointDoc(20, 'robotic-forming'), offset: Point3 = [3, -2, 4];
  doc.frame.members.forEach(m => { m.start = offset; m.end = m.end.map((x, i) => x + offset[i]!) as Point3; }); doc.connections[0]!.at = offset;
  const a = analyse(doc), n = a.waam_nodes[0]!, files = formats.robot(doc), local = verifyStep(files.find(f => f.name === n.step_file)!.text);
  eq(local.faces, faceCount(doc, n.step_file));
  const z = n.build_axis, seed: Point3 = Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
  const x = norm(seed.map((v, i) => v - dot(seed, z) * z[i]!) as Point3), y = cross(z, x);
  for (const axis of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as Point3[]) {
    const p = axis.map(v => v * n.hub_radius_mm) as Point3, expected: Point3 = [dot(p, x), dot(p, y), dot(p, z)];
    ok(local.points.some(q => Math.hypot(...minus(q, expected)) < 1e-7));
  }
  ok(local.points.every(p => Math.hypot(...p) < 400));
  const seam = JSON.parse(files[1]!.text); same(seam.weld_seams, JSON.parse(JSON.stringify(a.weld_seams))); eq(seam.notice, NOTICE);
});

const recipes: any[][] = [...read('docs/RECIPES.md').matchAll(/^```json\r?\n([\s\S]*?)^```/gm)].map(m => JSON.parse(m[1]!)).filter(Array.isArray);
const recipeSpec = (index: number): Spec => {
  const [[, first], [, frame], [, panels]] = recipes[index]!;
  return { id: first.name, profile: first.profile, surface: first.surface, frame, panels: { joint_m: 0.01, ...panels } };
};
for (const kind of ['vault', 'formfind'] as const) test(`${kind}: real AP214 assembly and node surfaces`, async () => {
  const doc = kind === 'vault' ? { ...fixture(), profile: 'conventional-2026' } : buildDoc(recipeSpec(4), await registry());
  const before = JSON.stringify(doc), files = formats.robot(doc), manifest = JSON.parse(files[0]!.text), a = analyse(doc);
  eq(doc.profile, kind === 'vault' ? 'conventional-2026' : 'robotic-forming');
  same(files.slice(0, 3).map(f => f.name), ['robot-manifest.json', 'weld-seams.json', 'frame-assembly.stp']);
  same(files.slice(3).map(f => f.name), files.slice(3).map(f => f.name).sort());
  eq(files.length, a.waam_nodes.length + 3); same(manifest.summary, api.robotSummary(doc));
  eq(manifest.framespec, 1); same(manifest.cell, ROBOT_CELL);
  eq(manifest.notice, NOTICE); eq(manifest.joint_stiffness_requirement, JOINT_STIFFNESS_REQUIREMENT);
  eq(manifest.interim_deflection_margin, DEFLECTION_MARGIN); eq(manifest.wind_uplift.preliminary, true);
  eq(manifest.members.length, doc.frame.members.length);
  for (const file of files.filter(f => f.name.endsWith('.stp'))) {
    const s = verifyStep(file.text); eq(s.faces, faceCount(doc, file.name === 'frame-assembly.stp' ? undefined : file.name));
    ok(file.text.includes(doc.notice)); ok(file.text.includes(ROBOT_CELL.id));
    ok(file.text.includes(`spec_hash: ${doc.spec_hash ?? 'unavailable'}`));
  }
  eq(JSON.stringify(doc), before);
});

test('ordering, summaries, filenames and ASCII', () => {
  const doc = jointDoc(20, 'robotic-forming');
  doc.connections = ['a/b', 'a?b', 'A_B', '../CON', 'nul'].map(id => ({ ...doc.connections[0]!, id }));
  doc.notice = "Review 'quoted' \\ Unicode \u03b1\n#999;";
  const a = api.robotAnalysis(doc), files = formats.robot(doc), before = JSON.stringify(doc);
  same(formats.robot(doc), files); eq(JSON.stringify(doc), before);
  const reversed = { ...doc, frame: { ...doc.frame, members: [...doc.frame.members].reverse() }, connections: [...doc.connections].reverse() };
  same(api.robotAnalysis(reversed), a); same(formats.robot(reversed), files);
  const names = a.waam_nodes.map(n => n.step_file.toLowerCase()); eq(new Set(names).size, names.length);
  ok(names.every(n => /^node-[a-z0-9._-]+\.stp$/.test(n)));
  for (const file of files.slice(2)) { excludes(file.text, /[^\x00-\x7f]/); match(file.text, /''quoted''/); match(file.text, /\\X2\\03B1\\X0\\/); }
  doc.frame.members[0]!.length_m = 13; const summary = api.robotSummary(doc);
  eq(summary.members_failed, 1); eq(summary.worst_item, 'A'); match(summary.fix!, /split into lengths/);
});

test('MCP stdio export', t => {
  const budget = Buffer.byteLength(JSON.stringify(definitions)) + Buffer.byteLength(instructions);
  ok(budget <= 9000, `${budget} bytes`); ok(Buffer.byteLength(instructions) <= 600);
  same((definitions.find(d => d.name === 'design_export')!.inputSchema as any).properties.format.enum, ['json', 'schedule', 'dxf', 'svg', 'isf', 'robot']);
  const scratch = join(root, '.agent-work/robot-step'); mkdirSync(scratch, { recursive: true }); const ws = mkdtempSync(join(scratch, 'stdio-'));
  const calls = [0, 4].flatMap(i => [...recipes[i]!.slice(0, 3).map(([name, a]: any[]) =>
    [name, { ...a, ...(name === 'design_new' ? {} : { design: recipes[i]![0][1].name }) }]),
  ['design_export', { design: recipes[i]![0][1].name, format: 'robot' }]]);
  const messages = [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    ...calls.map(([name, args], i) => ({ jsonrpc: '2.0', id: i + 2, method: 'tools/call', params: { name, arguments: args } }))];
  const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input: messages.map(m => JSON.stringify(m)).join('\n') + '\n', encoding: 'utf8', timeout: 60000, maxBuffer: 4 * 1024 * 1024,
  });
  eq(child.error, undefined); eq(child.status, 0, child.stderr); eq(child.stderr, '');
  const replies = child.stdout.trim().split('\n').map(line => JSON.parse(line)); eq(replies.length, calls.length + 1);
  const results = replies.slice(1).map(r => { eq(r.error, undefined); eq(r.result.isError, undefined, r.result.content[0].text); return JSON.parse(r.result.content[0].text); });
  for (const result of [results[3], results[7]]) {
    eq(result.files.length, 4); ok(Buffer.byteLength(JSON.stringify(result)) < 8192);
    const entry = (suffix: string) => result.files.find((f: any) => f.path.endsWith('/' + suffix));
    const manifest = JSON.parse(readFileSync(join(ws, entry('robot-manifest.json').path), 'utf8'));
    same(result.robot, manifest.summary); ok(readFileSync(join(ws, entry('preview.html').path), 'utf8').includes(NOTICE));
    const seams = JSON.parse(readFileSync(join(ws, entry('weld-seams.json').path), 'utf8')); ok(seams.weld_seams.length > 0);
    const group = entry('*.stp'), folder = join(ws, group.path.slice(0, -5)), names = readdirSync(folder).filter(n => n.endsWith('.stp')).sort();
    eq(group.count, manifest.waam_nodes.length + 1); eq(names.length, group.count); ok(names.includes('frame-assembly.stp'));
    const contents = names.map(n => readFileSync(join(folder, n))); eq(group.bytes, contents.reduce((s, b) => s + b.length, 0));
    eq(group.sha256, createHash('sha256').update(Buffer.concat(contents)).digest('hex'));
  }
  ok(readdirSync(ws, { recursive: true }).map(String).every(n => !n.includes('.tmp-')));
  t.diagnostic(`contract ${budget} bytes; instructions ${Buffer.byteLength(instructions)} bytes`);
});
