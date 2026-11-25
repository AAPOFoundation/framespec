#!/usr/bin/env node
// node judge/pilot/score-old.mjs <run folder> <task id> [--json]
// Read the saved export, never rebuild it or trust brief/measurement claims.
// check-run remains the acceptance authority (including its selftest and lock).
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadContext } from '../lib/api.mjs';
import { memberGeom, profileSegments, dist } from '../lib/geom.mjs';
import { patchPoint, patchCurvature } from '../lib/patch.mjs';
import { cageSkin, cageEdgeLoops, topology } from '../lib/cage.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, '../..');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const NUMERIC_EPS = 1e-6; // numerical zero only; never a dimensional allowance
// This new ab/ file is outside lock-paths; pin its bytes in the locked pilot code.
const TASK_SHA256 = '4fd4240d6ac2cf3bb152b2c9f0db89442e6a9c3b7e21952adceda6d7bf6ade1d';
export function geometryTasks() {
  const bytes = readFileSync(join(ROOT, 'judge/ab/old-tasks-geometry.json'));
  if (sha(bytes) !== TASK_SHA256) throw Error('old-tasks-geometry.json differs from its pinned digest');
  return JSON.parse(bytes);
}
export function oldTask(id) {
  const task = geometryTasks().tasks.find(t => t.id === id);
  if (!task) throw Error(`unknown old task: ${id}`);
  for (const fact of task.facts) if (!task.prompt.includes(fact.words)) throw Error(`${id}.${fact.id}: source words absent from prompt`);
  return task;
}
function bounds(points) {
  if (!points.length) throw Error('no built points');
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of points) {
    if (!Array.isArray(p) || p.length < 3 || !p.slice(0, 3).every(Number.isFinite)) throw Error('non-finite geometry');
    for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  }
  return { lo, hi, size: hi.map((v, i) => v - lo[i]) };
}
function skinPoints(s) {
  const pts = [];
  if (s.kind === 'patch' || s.kind === 'formfind') {
    for (let i = 0; i <= 64; i++) for (let j = 0; j <= 64; j++) pts.push(patchPoint(s, i / 64, j / 64));
  } else if (s.kind === 'cage') {
    const K = cageSkin(s);
    for (let f = 0; f < K.cage.faces.length; f++) for (let i = 0; i <= 16; i++) for (let j = 0; j <= 16; j++) pts.push(K.point(f, i / 16, j / 16));
  } else if (s.kind === 'extrude' || s.kind === 'revolve') {
    for (const seg of profileSegments(s)) for (let i = 0; i <= 128; i++) {
      const t = i / 128, a = seg.t0 + t * seg.sweep;
      const [x, z] = seg.type === 'arc' ? [seg.c[0] + seg.radius * Math.cos(a), seg.c[1] + seg.radius * Math.sin(a)]
        : seg.a.map((v, k) => v + t * (seg.b[k] - v));
      if (s.kind === 'extrude') pts.push([x, 0, z], [x, s.length_m, z]);
      else for (let j = 0; j <= 128; j++) {
        const theta = j / 128 * (s.sweep_deg ?? 360) * Math.PI / 180;
        pts.push([x * Math.cos(theta), x * Math.sin(theta), z]);
      }
    }
  } else throw Error(`unsupported surface kind: ${s?.kind}`);
  return pts;
}
function doubleCurved(s) {
  if (!['patch', 'formfind'].includes(s.kind)) return false;
  // Witness curvature in BOTH principal directions over the ordinary interior,
  // rather than trusting a kind, panel label, control-point height or brief word.
  return [.25, .5, .75].every(u => [.25, .5, .75].every(v => {
    const c = patchCurvature(s, u, v);
    return Number.isFinite(c.gauss_per_m2) && Math.abs(c.gauss_per_m2) > NUMERIC_EPS;
  }));
}
function noStraightRidge(s) {
  if (!['patch', 'formfind'].includes(s.kind)) return false;
  const z = (u, v) => patchPoint(s, u, v)[2], crown = z(.5, .5);
  return [[.25, .5], [.75, .5], [.5, .25], [.5, .75]].every(([u, v]) => crown > z(u, v) + NUMERIC_EPS);
}
function longEdgesOnly(doc, b) {
  const s = doc.surface, at = (doc.frame?.supports ?? []).map(p => p.at), tol = NUMERIC_EPS * 10;
  if (s.kind !== 'formfind' || !Array.isArray(s.supports?.edges)) return false;
  // In the old 12 x 8 task, v0/v1 run along x (the long edges).
  if ([...s.supports.edges].sort().join(',') !== 'v0,v1' || at.length < 4) return false;
  const on = (p, side) => Math.abs(p[1] - b[side][1]) <= tol;
  if (!at.every(p => on(p, 'lo') || on(p, 'hi'))) return false;
  // A pair of corner pins alone is not support along two edges.
  return ['lo', 'hi'].every(side => at.some(p => on(p, side) && p[0] > b.lo[0] + tol && p[0] < b.hi[0] - tol));
}
function cageOpenings(s, b) {
  if (s.kind !== 'cage') return { open_bottom: false, openings: [] };
  const K = cageSkin(s), V = K.cage.vertices;
  const bottom = b.lo[2], tol = NUMERIC_EPS * 10;
  const hasFloor = K.cage.faces.some(f => f.v.every(i => Math.abs(V[i][2] - bottom) <= tol));
  const loops = cageEdgeLoops(s), openBottom = !hasFloor && loops.some(loop => loop.flat().some(p => Math.abs(p[2] - bottom) <= tol));
  const openings = [];
  // A doorway is an excursion above the floor rim on a ground-connected loop.
  // Separate excursions by cage boundary connectivity, so two doors remain two.
  // A raised window has its own loop and cannot count as a ground-level entrance.
  const groups = new Map(), parent = new Map();
  const root = x => parent.get(x) === x ? x : (parent.set(x, root(parent.get(x))), parent.get(x));
  for (const on of K.adj.edges.values()) {
    if (on.length !== 1) continue;
    const edge = on[0], face = K.cage.faces[edge.f].v;
    const a = face[edge.k], c = face[(edge.k + 1) % face.length];
    if (V[a][2] <= bottom + tol && V[c][2] <= bottom + tol) continue;
    for (const v of [a, c]) if (!parent.has(v)) parent.set(v, v);
    parent.set(root(a), root(c));
  }
  for (const v of parent.keys()) { const r = root(v); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(V[v]); }
  const axis = b.size[0] >= b.size[1] ? 1 : 0;
  for (const points of groups.values()) {
    const g = bounds(points), ground = g.lo[2] <= bottom + tol;
    if (!ground) continue;
    // Side membership comes from the boundary's plane, not a declared door id.
    const sides = [0, 1].flatMap(a => ['lo', 'hi'].filter(side => Math.abs(g.hi[a] - g.lo[a]) <= tol &&
      Math.abs(g.lo[a] - b[side][a]) <= tol).map(side => ({ axis: a, end: side })));
    for (const side of sides) openings.push({ kind: 'door', side: side.axis === axis ? 'long' : 'short',
      end: side.end, width_m: g.size[1 - side.axis], height_m: g.size[2] });
  }
  return { open_bottom: openBottom, openings };
}
function measurements(doc, task) {
  const s = doc.surface, skin = skinPoints(s), frame = (doc.frame?.members ?? []).flatMap(m => memberGeom(m, 128).line);
  const B = bounds(skin), F = bounds(frame), values = {
    surface_kind: s.kind,
    span_m: [B.size[0], F.size[0]], length_m: [B.size[1], F.size[1]],
    rise_m: [B.size[2], F.size[2]], top_m: [B.hi[2], F.hi[2]],
    double_curved: doubleCurved(s), no_straight_ridge: noStraightRidge(s),
    long_edges_only: longEdgesOnly(doc, B), ...cageOpenings(s, B),
    smooth_body: false, closed_ring: false, three_centred_arch: false, haunch_radius_m: [],
    edge_height_m: [], thickness_m: [B.size[2], F.size[2]],
  };
  if (s.kind === 'patch' || s.kind === 'formfind') {
    for (let i = 0; i <= 64; i++) for (const [u, v] of [[0, i / 64], [1, i / 64], [i / 64, 0], [i / 64, 1]]) values.edge_height_m.push(patchPoint(s, u, v)[2]);
  }
  if (s.kind === 'extrude' || s.kind === 'revolve') {
    const seg = profileSegments(s);
    values.three_centred_arch = seg.length === 3 && seg.every(p => p.type === 'arc') &&
      dist([...seg[0].c, 0], [...seg[1].c, 0]) > NUMERIC_EPS && dist([...seg[1].c, 0], [...seg[2].c, 0]) > NUMERIC_EPS;
    if (values.three_centred_arch) values.haunch_radius_m = [seg[0].radius, seg[2].radius];
    if (s.kind === 'revolve') {
      const first = seg[0].a, last = seg.at(-1).b;
      values.closed_ring = Math.abs((s.sweep_deg ?? 360) - 360) < NUMERIC_EPS &&
        Math.hypot(first[0] - last[0], first[1] - last[1]) < NUMERIC_EPS &&
        skin.every(p => Math.hypot(p[0], p[1]) > NUMERIC_EPS);
      values.smooth_body = seg.every(p => p.type === 'arc');
    }
  }
  if (s.kind === 'cage') {
    const K = cageSkin(s), t = topology(K.cage);
    values.closed_ring = t.closed && t.handles === 1;
    values.smooth_body = K.cage.sharp.length === 0 && (t.handles === 0 || t.handles === 1);
  }
  if (task.facts.some(f => f.measurement === 'cladding_thickness_mm')) values.cladding_thickness_mm = [loadContext({ root: ROOT, profile: task.profile }).cladding.get(doc.panels?.sheet)?.thickness_mm];
  return { values, bounds: { skin: B, frame: F } };
}
export function compareOldGeometry(doc, task) {
  let m;
  try { m = measurements(doc, task); } catch (error) { return { ok: false, checks: [{ id: 'built-geometry', ok: false, detail: error.message }] }; }
  const checks = task.facts.map(fact => {
    const actual = m.values[fact.measurement], target = fact.expected_m ?? fact.expected_mm; let ok;
    if (target !== undefined) ok = Array.isArray(actual) && actual.length > 0 &&
      actual.every(v => Number.isFinite(v) && Math.abs(v - target) <= target * fact.tolerance_rel);
    else if (fact.measurement === 'surface_kind') ok = fact.expected.includes(actual);
    else if (fact.measurement === 'openings') ok = fact.expected.every(o => actual.filter(a => a.kind === o.kind && a.side === o.side && a.width_m > NUMERIC_EPS && a.height_m > NUMERIC_EPS).length === o.count);
    else ok = actual === fact.expected;
    // Keep reports compact: edge-height samples become a min/max pair.
    const measured = Array.isArray(actual) && actual.length > 8 ? [Math.min(...actual), Math.max(...actual)] : actual;
    return { id: fact.id, words: fact.words, ok, actual: measured, expected: target ?? fact.expected,
      ...(target !== undefined ? { tolerance_rel: fact.tolerance_rel } : {}) };
  });
  return { ok: checks.every(c => c.ok), checks, bounds: m.bounds };
}
export function scoreOldEvidence(doc, task, checkRun) {
  const geometry = compareOldGeometry(doc, task), report = checkRun?.reports?.find(r => r.subject === `design:${doc.id ?? 'unnamed'}:${task.profile}`);
  const instrument = checkRun?.selftest?.intact === true && checkRun?.lock?.intact === true && checkRun?.lock?.locked === true && checkRun?.absolute?.length === 0;
  const fabrication = instrument && checkRun?.code === 0 && report?.accepted === true && report?.profile === task.profile;
  const reasons = geometry.checks.filter(c => !c.ok).map(c => `geometry:${c.id}`);
  if (doc.profile !== task.profile) reasons.push('profile-mismatch');
  if (!fabrication) {
    if (!instrument) reasons.push('check-run:instrument');
    else {
      if (report?.accepted !== true || report?.profile !== task.profile || report?.architecture?.accepted !== false)
        reasons.push('check-run:fabrication-below-bar');
      if (report?.architecture?.accepted === false) reasons.push('check-run:architecture-below-bar');
    }
  }
  return { task: task.id, accepted: reasons.length === 0, geometry_accepted: geometry.ok, checks: geometry.checks,
    bounds: geometry.bounds, reasons, check_run: { code: checkRun?.code, instrument_intact: instrument, absolute: checkRun?.absolute,
      accepted: Boolean(fabrication), total: report?.total, bar: report?.bar, profile: report?.profile } };
}
export function readOldRun(folder) {
  const run = resolve(folder), meta = existsSync(join(run, 'run.json')) ? read(join(run, 'run.json')) : {};
  let file;
  if (meta.export) file = resolve(run, meta.export);
  else if (existsSync(join(run, 'design.json'))) file = join(run, 'design.json');
  else {
    const walk = path => !existsSync(path) ? [] : readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(e =>
      e.isDirectory() ? walk(join(path, e.name)) : e.name === 'design.json' && path.includes('/exports/') ? [join(path, e.name)] : []);
    const candidates = walk(join(run, 'ws'));
    const latest = candidates.filter(f => f.endsWith('/exports/latest/design.json'));
    const chosen = latest.length ? latest : candidates;
    if (chosen.length !== 1) throw Error(`expected one saved export, found ${chosen.length}; select it with run.json export`);
    file = chosen[0];
  }
  const bytes = readFileSync(file);
  return { file, doc: JSON.parse(bytes), sha256: sha(bytes) };
}
function checkRun(file, profile) {
  const scratch = join(homedir(), 'Worktrees/framespec-scratch');
  return new Promise((done, reject) => {
    const child = spawn(join(scratch, 'testlock.sh'), [join(scratch, 'bin/node25'), join(ROOT, 'judge/check-run.mjs'),
      '--suite', 'design', '--input', file, '--profile', profile, '--json'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', b => { stdout += b; }); child.stderr.on('data', b => { stderr += b; });
    child.on('error', reject);
    child.on('close', code => { try { done({ ...JSON.parse(stdout), code }); } catch { reject(Error(`check-run returned no JSON report: ${stderr.slice(0, 400)}`)); } });
  });
}
export async function scoreOldRun(folder, id) {
  const task = oldTask(id), evidence = readOldRun(folder);
  const checked = await checkRun(evidence.file, task.profile);
  return { ...scoreOldEvidence(evidence.doc, task, checked), export: { path: evidence.file, sha256: evidence.sha256 } };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [folder, id, ...flags] = process.argv.slice(2);
    if (!folder || !id || flags.some(f => f !== '--json')) throw Error('usage: score-old.mjs <run folder> <task id> [--json]');
    const result = await scoreOldRun(folder, id);
    console.log(flags.includes('--json') ? JSON.stringify(result) : `${id}: ${result.accepted ? 'ACCEPT' : 'REFUSED'}; ${result.reasons.join('; ') || 'stated geometry and check-run accepted'}`);
    process.exitCode = result.accepted ? 0 : 1;
  } catch (error) { console.error(`score-old: ${error.message}`); process.exitCode = 2; }
}
