#!/usr/bin/env node
// selftest.mjs: the judge tests itself before anyone trusts a score from it.
//   1. sentinels   the score arithmetic, the check runner, the case editor and the mutator give known answers on canned inputs,
//                  and the fixture machinery reports a check that always returns 1 as failing its bad case
//   2. oracles     every oracle agrees three ways: literal (worked outside this code), closed form, numeric method
//   3. fixtures    every check scores its known-good cases high and its seeded faults low; the share of seeded faults
//                  scored low is the KILL RATE. A check with no good case or no bad case is a finding and counts as a miss.
//   3b. stressed   large many-fault variants of known designs (every part several times over under very long names, false claims,
//                  a fiftieth and thirty times the size, straightened curves, unknown sections, missing members): a design check that
//                  answers any of them with an `error` row is a finding and the case counts as a missed known-good
//   4. whole suite known designs land on the expected side of the bar under each fabrication profile
//   4b. absurd     the validator's absurd designs (fixtures/design/absurd/index.json) are not accepted under any profile, each with the
//                  rows named for it low; the sound controls beside them stay accepted (--fast scores them under one profile)
//   4c. architecture (fs-judge38) the brief rows' cases, the architecture total, the brief known-bad set, the closed-form brief
//                  measures within thresholds.json brief.agreement, and the separation of the two totals
//   5. stage tools lint, invariants, taste, oracle-agreement, tests and the A/B scorer each separate a good stub from a bad one
//   6. measures    the judge's own measuring functions give hand-worked answers on direct calls (fixtures/measure.cases.json)
//   7. product mutants  deliberately wrong products (stub/product-mutants.mjs: a lookup table of the oracle answers, a flipped
//                  normal, weights ignored, and the like) are scored with the package arithmetic, with the builder's tests,
//                  lint and the type check taken at 1; each must fall below its package's bar, and the right stub must clear it
//   8. pilot metrics  pilot/metrics.mjs reads hand-worked figures from scripted stream-json transcripts (pilot/cases.mjs): six
//                  known-goods (four calls, a slow model turn that is not a slow call, the real shape, the export on disk, the
//                  percentile method, a baseline over a listing) and eleven seeded faults (a 30 s call, 12 calls, a 6 KB reply,
//                  no export three ways, no result event, a call without a result, the export on disk differing or absent, a
//                  listing count that disagrees)
// A fixture case may also pin `score` (hand-worked, within `tol`; the runner rounds to four places), `evidence` (figures the
// check must report) and `fix` (a pattern the advice must match). A case pinned at exactly 1 must carry no advice.
// Usage: node selftest.mjs [--json] [--fast] [--verbose]   (--fast: parts 1-4 without the numeric oracle route; used by mutate.mjs)
// Exit:  0 the instrument is intact (sentinels and oracles hold); the kill rate is printed and is a score, not a gate.
//        3 instrument fault: a sentinel failed or an oracle disagrees with itself. No score from this judge can be used.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JUDGE, aggregate, blend, label, loadChecks, loadContext, median, profileIds, ramp, readJson, round, runCheck, textRow } from './lib/api.mjs';
import { arc3, dist, memberGeom, panelCorners, panelGeom, pointSegDist, profileSegments, sagitta, surfaceArea, surfaceDist } from './lib/geom.mjs';
import { sectionProps } from './lib/section.mjs';
import { arcDist, frameModel, leavingDirections, memberContacts, memberEnds, pairAngle, pairZone, project, segSeg } from './lib/frame.mjs';
import { areaWithin, census, crownCap, crownOf, crownOpening, foldLines, patternKey, samePattern, selfCrossing } from './lib/skin.mjs';
import { arches, beams, purlinFloor, roofLoad } from './lib/prelim.mjs';
import { inPlaneSolve } from './lib/inplane.mjs';
import { deviationOf, readSurface } from './lib/surface.mjs';
import { developedBox } from './lib/developed.mjs';
import { netCrossings } from './lib/intersections.mjs';
import { faceClosest } from './lib/bilinear.mjs';
import { fabricationOf, ownGridProjector, seamEdges, seamOf } from './lib/rationalise.mjs';
import { applyOps } from './lib/cases.mjs';
import { contractScore } from './lib/contract.mjs';
import { closed, difference, numeric } from './lib/oracle-methods.mjs';
import { oracleAgreement, verifyOracles } from './lib/oracles.mjs';
import { GENERATORS, questions, rngOf, seededAgreement } from './lib/seeded.mjs';
import { scoreArchitecture, scoreDesign } from './lib/score.mjs';
import { measureBrief } from './lib/brief.mjs';
import { SURFACES } from './fixtures/build-brief.mjs';
import { formMeasureCases } from './fixtures/brief/form-measures.mjs';
import { briefPlanCases } from './fixtures/brief/plan-cases.mjs';
import { mutantsOf } from './mutate.mjs';
import { buildCone, buildDome, CONE, DOME } from './fixtures/builders.mjs';
import { chainOracle, netOracle } from './fixtures/formfind-measures.mjs';
import { fixtureCage, previewFixture } from './fixtures/preview-fixtures.mjs';
import { formFixtureErrors } from './fixtures/build-formfind.mjs';
import { solveFdm, solveForceGraph } from './lib/fdm.mjs';
import { pointPatchDistance, patchHeight } from './lib/formfind.mjs';
import { previewSuite } from './lib/preview-suite.mjs';
import { cageExpected } from './lib/preview.mjs';
import { auditFixture } from './fixtures/preview-audit.mjs';
import { judge7Audit } from './fixtures/judge7-audit.mjs';
import { judge8Audit } from './fixtures/judge8-audit.mjs';
import { judge6Audit } from './fixtures/judge6-audit.mjs';
import { judge9Audit } from './fixtures/judge9-audit.mjs';
import { judge10Audit } from './fixtures/judge10-audit.mjs';
import { judge11Audit } from './fixtures/judge11-audit.mjs';
import { judge15Audit } from './fixtures/judge15-audit.mjs';
import { judge16Audit } from './fixtures/judge16-audit.mjs';
import { judge19Audit } from './fixtures/judge19-audit.mjs';
import { CAGE_MEASURES, angle as cageAngle } from './lib/cage.mjs';
import { regularBicubic } from './checks/stage/cage-regular-bicubic.mjs';
import { limitMask } from './checks/stage/cage-limit-mask.mjs';
import { normalAgreement } from './checks/stage/cage-normal-agreement.mjs';
import { convergence } from './checks/stage/cage-convergence.mjs';
import { watertight } from './checks/stage/cage-watertight.mjs';
// The cage stage rows (fs-judge18) by id, for part 5c and for the package arithmetic of part 7.
const CAGE_ROWS = { 'cage-regular-bicubic': regularBicubic, 'cage-limit-mask': limitMask, 'cage-normal-agreement': normalAgreement, 'cage-convergence': convergence, 'cage-watertight': watertight };

const near = (a, b) => Math.abs(a - b) < 1e-9, data = join(JUDGE, 'fixtures', 'data');
const ctxOf = (profile, fixtureData) => loadContext({ data: fixtureData ? join(JUDGE, 'fixtures', fixtureData) : data, profile: profile ?? 'conventional-2026' });
const docOf = c => applyOps(readJson(join(JUDGE, 'fixtures', 'design', 'base', c.base + '.json')), c.ops);
// Part 3b: a stressed variant of a known design. Every member, panel and connection stands `n` times over under a very long name,
// and one family of faults is then applied to all of them, so that a report which grows with the count of parts or the length of
// their names, or which has nothing to advise below a full score, shows as an `error` row.
const STRESS = ['claims', 'tiny', 'huge', 'straight', 'strangers'], isPoint3 = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
const mapPoints = (node, f) => (isPoint3(node) ? f(node) : Array.isArray(node) ? node.map(x => mapPoints(x, f)) : node && typeof node === 'object' ? Object.fromEntries(Object.entries(node).map(([k, v]) => [k, mapPoints(v, f)])) : node);
function stressed(doc, kind, n = 5, tail = '-' + 'é'.repeat(350)) {
  const d = structuredClone(doc), many = list => Array.from({ length: list.length * n }, (_, k) => ({ ...structuredClone(list[k % list.length]), id: `${list[k % list.length].id}${tail}-${k}` }));
  const scale = s => { d.frame.members = mapPoints(d.frame.members, p => p.map(x => x * s)); d.panels.items = mapPoints(d.panels.items, p => p.map(x => x * s)); };
  d.frame.members = many(d.frame.members); d.panels.items = many(d.panels.items); d.connections = many(d.connections ?? []);
  if (kind === 'claims') { for (const m of d.frame.members) { m.length_m = 0.01; m.mass_kg = 1e9; } for (const p of d.panels.items) { p.area_m2 = 0.01; p.type = 'T' + tail; if (p.developed) p.developed.width_m = 99; } }
  if (kind === 'tiny') scale(0.02);
  if (kind === 'huge') scale(30);
  if (kind === 'straight') d.frame.members.forEach((m, k) => { if (k % 2) return; if (m.mid) m.mid = m.start.map((x, i) => (x + m.end[i]) / 2); if (m.path) m.path = m.path.map((_, i, a) => m.start.map((x, j) => x + (m.end[j] - x) * i / (a.length - 1))); });
  if (kind === 'strangers') { for (const m of d.frame.members) { m.section = 'NOPE' + tail; delete m.approval; delete m.custom; } for (const c of d.connections) c.members = (c.members ?? []).map(id => id + '-gone' + tail);
    d.frame.supports = (d.frame.supports ?? []).flatMap(s => Array.from({ length: n }, () => ({ ...s, at: s.at.map((x, i) => (i < 2 ? x * 0.5 + 0.01 : x + 0.5)) }))); d.panels.sheet = 'NOPE' + tail; }
  return d;
}
// One fixture expectation: good scores >= min, bad scores <= max, graded lands between min and max.
function judge(c, score, defaults, row) {
  const min = c.min ?? (c.kind === 'good' ? defaults.good_min : null), max = c.max ?? (c.kind === 'bad' ? defaults.bad_max : null);
  if (score === null || (min !== null && !(score >= min)) || (max !== null && !(score <= max))) return false;
  if (c.score !== undefined && !(Math.abs(score - c.score) <= (c.tol ?? 5.0001e-5))) return false;
  if (c.evidence !== undefined && !matches(row?.evidence, c.evidence, 1e-9)) return false;
  if (c.fix !== undefined ? !new RegExp(c.fix).test(row?.fix ?? '') : c.score === 1 && row && row.fix !== '') return false;
  return true;
}
// Does `actual` carry everything `expect` states? Numbers within tol (scaled above 1); null stands for "no finite value".
function matches(actual, expect, tol) {
  if (expect === null) return actual === null || actual === undefined || actual === Infinity;
  if (typeof expect === 'number') return typeof actual === 'number' && Math.abs(actual - expect) <= tol * Math.max(1, Math.abs(expect));
  if (Array.isArray(expect)) return Array.isArray(actual) && actual.length === expect.length && expect.every((e, i) => matches(actual[i], e, tol));
  if (typeof expect === 'object') return !!actual && typeof actual === 'object' && Object.entries(expect).every(([k, e]) => matches(actual[k], e, tol));
  return actual === expect;
}
const MEASURES = { arc3, member: memberGeom, pointSegDist, profile: profileSegments, surfaceDist: (s, p) => surfaceDist(s, p).dist, surfaceArea, sagitta: (r, c) => sagitta(r ?? Infinity, c), panel: panelGeom, panelCorners,
  deviation: (s, p) => deviationOf(s, p, readSurface(s)), readSurface, developedBox, netCrossings: points => netCrossings(points).crossings > 0,
  segSeg, project: (pts, p) => { const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + dist(pts[k - 1], pts[k])); const h = project(pts, cum, p); return { d: h.d, s: h.s }; },
  frame: (doc, opts) => frameModel(doc, opts).lines.map(L => ({ ids: [...L.ids].sort().join('+'), level: L.level, closed: L.closed, stretches: L.stretches.map(s => [s.kind, s.length, s.chord, s.rise_ratio, s.tributary]) })).sort((a, b) => (a.ids < b.ids ? -1 : 1)),
  contacts: (doc, tol) => memberContacts(doc, tol).map(c => [c.a, c.b].sort().join('~')).sort(),
  arcDist: (a, b, c, p) => arcDist(arc3(a, b, c), p), ends: (doc, tol, reach) => memberEnds(doc, tol, reach).map(e => [e.id, e.end, e.free, e.by, e.d]),
  selfCrossing: s => { const r = selfCrossing(s); return { crosses: r.crossings > 0, net_back: r.net_back }; }, census, crownOpening, areaWithin, patternKey, samePattern,
  crownCap: (doc, tol) => crownCap(doc, tol)?.id ?? null, crownOf: (doc, frame) => { const c = crownOf(doc, frame); return { ring: c.ring, cap: c.cap?.id ?? null, items: c.items.length }; },
  roofLoad: doc => roofLoad(doc, ctxOf()), purlinFloor: (base, ops) => purlinFloor(applyOps(readJson(join(JUDGE, 'fixtures', 'design', 'base', base + '.json')), ops), ctxOf()),
  // fs-judge33: the in-plane analysis on a straight line of `straight_mm` or a semicircle of radius `semicircle_mm` (feet at height 0) in n elements: [deflection, moment, reactions]
  inPlane: (shape, n, opts) => { const P = Array.from({ length: n + 1 }, (_, i) => (shape.straight_mm ? [shape.straight_mm * i / n, 0] : [shape.semicircle_mm * (1 - Math.cos(Math.PI * i / n)), shape.semicircle_mm * Math.sin(Math.PI * i / n)]));
    const r = inPlaneSolve(P, opts); return [r.deflection, r.moment, ...r.reactions]; },
  foldLines: (surface, deg) => foldLines(surface, deg).map(l => [l[0], l.at(-1)]), beams: doc => beams(doc, ctxOf()).map(b => [b.id, b.kind, b.length, b.width, b.w]).sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1)), arches: doc => arches(doc, ctxOf()).map(a => [a.id, a.kind, a.span, a.depth]),
  fdmChain: chainOracle, fdmNet: netOracle, faceClosest, ownGrid: (g, x) => ownGridProjector(g)(x),
  fdm: solveFdm, forceGraph: solveForceGraph, formFixtures: formFixtureErrors, pointPatchDistance, patchHeight,
  section: sectionProps, median, round, blend: list => blend(list), profileIds: () => profileIds(data), ...CAGE_MEASURES,
  // fs-judge25: a pair's angle and zone at a joint, and a member's leaving directions (wave2-plan.md section 2)
  // fs-judge26: one stretch of a base fixture (with case ops) between panels a and b, as kink-angle and divergence read it: whether it lies on a
  // declared sharp edge, the sampled kink and its bound (degrees, read against the skin's fold there), the sampled gap (mm) and the skin's fold
  seam: (base, ops, a, b) => { const doc = applyOps(readJson(join(JUDGE, 'fixtures', 'design', 'base', base + '.json')), ops), E = seamEdges(doc, doc.panels.items), fab = fabricationOf(doc);
    const k = E.pairs.findIndex(e => (e.a.id === a && e.b.id === b) || (e.a.id === b && e.b.id === a)), e = E.pairs[k], r = seamOf(doc, k, e, fab.get(e.a), fab.get(e.b), {}), f = e.stretch.cage?.fold;
    return { sharp: !!e.sharp, kink: r.kink, kink_bound: r.kinkBound, gap_mm: r.gap * 1000, fold_deg: f ? Math.max(...[0, 0.25, 0.5, 0.75, 1].map(t => cageAngle(...f(t)) * 180 / Math.PI)) : 0 }; },
  leaving: leavingDirections, pairJoint: (a, b, at, ra, rb, tol, min) => { const p = pairAngle(a, b, at, ra + rb), deg = p ? p.deg : null; return { deg, zone: pairZone(ra, rb, deg, tol, min) }; } };
function measure(c, tol) {
  let out; try { out = MEASURES[c.fn](...c.args); } catch (error) { return c.expect?.throws !== undefined && new RegExp(c.expect.throws).test(error.message); }
  return c.expect?.throws === undefined && matches(out, c.expect, c.tol ?? tol);
}
// The numeric route to a seeded question. Finite differences cannot stand on the end of a profile, so curvature there is
// extrapolated in a straight line from two interior positions.
function byNumbers(probe, i) {
  if (probe !== 'surface.curvature' || (i.at[0] !== 0 && i.at[0] !== 1)) return numeric[probe](i);
  const at = d => numeric[probe]({ ...i, at: [Math.abs(i.at[0] - d), i.at[1]] }).gauss_per_m2; return { gauss_per_m2: 2 * at(0.002) - at(0.004) };
}
const throwsAsync = async f => { try { await f(); return false; } catch { return true; } };
// A package total for a set of probes, by the same arithmetic as check-run.mjs: the rows the judge measures itself are
// computed, every other row (the builder's tests, lint, the type check) is taken at 1, its most favourable value.
export function packageTotal(pkgId, { probes, contract, deliverables = 1 }, thresholds, seed) {
  const pkg = thresholds.packages[pkgId], rows = [];
  for (const [id, cfg] of Object.entries(pkg.checks)) { let score = 1;
    if (id === 'oracle-agreement') score = oracleAgreement(probes, { prefixes: cfg.probes }).score ?? 1;
    else if (id === 'seeded-agreement') score = seededAgreement(probes, { seed, prefixes: cfg.probes ?? pkg.checks['oracle-agreement']?.probes, ...thresholds.checks['seeded-agreement'].params, mix: thresholds.aggregation }).score ?? 1;
    else if (id === 'catalog-contract') score = contract ? contractScore(contract, thresholds.aggregation).score : 1;
    else if (id === 'deliverables') score = deliverables;
    else if (CAGE_ROWS[id]) score = CAGE_ROWS[id](probes, { cages: cfg.cages, params: thresholds.checks[id].params, mix: thresholds.aggregation })?.score ?? 1;
    rows.push({ id, weight: cfg.weight ?? thresholds.checks[id]?.weight ?? 0, status: 'ok', score }); }
  return aggregate(rows, { ...thresholds.suites.stage, accept: pkg.accept });
}

export async function selftest({ fast = false } = {}) {
  const thresholds = readJson(join(JUDGE, 'thresholds.json')), defaults = thresholds.fixtures, rows = [], findings = [], sentinels = [];
  const sentinel = (id, ok) => sentinels.push({ id, ok: !!ok });
  // 1. sentinels
  sentinel('ramp-mid', near(ramp(5, 0, 10), 0.5) && near(ramp(1.125, 1.25, 1), 0.5) && ramp(NaN, 0, 1) === 0 && ramp(2, 0, 1) === 1);
  sentinel('blend', near(blend([1, 0]), 0.2) && near(blend([1, 1, 0.5], { mean: 0.4, min: 0.6 }), 0.4 * (2.5 / 3) + 0.3) && blend([]) === null);
  const canned = [{ id: 'a', weight: 3, status: 'ok', score: 1 }, { id: 'b', weight: 1, status: 'ok', score: 0 }, { id: 'c', weight: 5, status: 'n/a', score: null }, { id: 'd', weight: 0, status: 'ok', score: 0 }];
  const plain = aggregate(canned, { accept: 0.7 }), crit = aggregate(canned, { accept: 0.7, critical: ['b'], critical_floor: 0.6 });
  sentinel('aggregate-mean', near(plain.total, 0.75) && plain.accepted && plain.counted === 2);
  sentinel('aggregate-critical', near(crit.total, 0.45) && !crit.accepted && crit.limited_by === 'b');
  // Either panel fault must limit a design independently; the dome's worst row must not mask a missing critical entry.
  for (const id of ['panel-min-size', 'panel-support']) {
    const r = aggregate([{ id, weight: 2, score: 0.4 }, { id: 'doc-wellformed', weight: 50, score: 1 }], thresholds.suites.design);
    sentinel(`${id}-critical`, !r.accepted && r.limited_by === id && near(r.factor, 0.76));
  }
  sentinel('aggregate-ratchet', near(aggregate(canned, { accept: 0.7, ratchet: { enabled: true, slack: 0.03, max_bar: 0.92 } }, 0.9).bar, 0.87) && near(aggregate(canned, { accept: 0.7, ratchet: { enabled: true, slack: 0.03, max_bar: 0.92 } }, 0.99).bar, 0.92));
  sentinel('aggregate-quarantine', near(aggregate(canned, { accept: 0.7 }, null, ['a']).total, 0));
  const ctx = ctxOf(), fake = (id, run) => ({ id, run });
  // These saved patterns changed with the inset-sector derivation. Check their independent constructors too,
  // so a later change to a fixture builder cannot silently leave its saved known-good geometry stale.
  for (const [name, doc] of [['cone-good', buildCone(ctx, CONE)], ['dome-good', buildDome(ctx, DOME)],
    ['dome-wide-crown', buildDome(ctx, { ...DOME, id: 'dome-wide-crown', crown_ring_radius_m: 1.2, bands: 8, cap: false })],
    ['dome-rationalised', buildDome(ctx, { ...DOME, id: 'dome-rationalised', radius_m: 5, bands: 20, meridians: 32 })]]) {
    sentinel(`${name}-reproducible`, JSON.stringify(doc) === JSON.stringify(readJson(join(JUDGE, 'fixtures', 'design', 'base', name + '.json'))));
  }
  sentinel('runner-range', (await runCheck(fake('x', () => ({ score: 1.5, evidence: {}, fix: '' })), {}, ctx)).status === 'error');
  sentinel('runner-throw', (await runCheck(fake('x', () => { throw Error('boom'); }), {}, ctx)).score === 0);
  sentinel('runner-na', (await runCheck(fake('x', () => null), {}, ctx)).status === 'n/a');
  sentinel('runner-fix', (await runCheck(fake('x', () => ({ score: 0.5, evidence: {}, fix: '' })), {}, ctx)).status === 'error');
  const res = out => runCheck(fake('x', () => out), {}, ctx), fine = { score: 0.5, evidence: {}, fix: 'f' }, err = async out => (await res(out)).status === 'error';
  sentinel('runner-score-domain', await err({ ...fine, score: -0.1 }) && await err({ ...fine, score: NaN }) && await err(undefined) && (await res({ ...fine, score: 0 })).status === 'ok' && (await res({ ...fine, score: 1, fix: '' })).status === 'ok');
  sentinel('runner-evidence', await err({ ...fine, evidence: 'text' }) && await err({ ...fine, evidence: null }) && await err({ ...fine, evidence: { a: 'x'.repeat(593) } }) && await err({ ...fine, evidence: { a: 'é'.repeat(297) } }) && (await res({ ...fine, evidence: { a: 'x'.repeat(592) } })).status === 'ok');
  sentinel('runner-fix-size', await err({ ...fine, fix: 'x'.repeat(241) }) && await err({ ...fine, fix: 'é'.repeat(121) }) && (await res({ ...fine, fix: 'x'.repeat(240) })).status === 'ok' && /fix must be/.test((await res({ ...fine, fix: 5 })).evidence.error));
  sentinel('runner-error-text', (await runCheck(fake('x', () => { throw Error('b'.repeat(300)); }), {}, ctx)).evidence.error === 'b'.repeat(160));
  const own = { ...ctx, thresholds: { checks: { x: { weight: 2, params: { k: 3 } } } } }, seen = await runCheck(fake('x', (_, c) => ({ score: c.params.k === 3 ? 1 : 0, evidence: {}, fix: '' })), {}, own);
  sentinel('runner-row', seen.score === 1 && seen.weight === 2 && !('preliminary' in seen) && (await runCheck({ ...fake('x', () => fine), preliminary: true }, {}, own)).preliminary === true && (await res(fine)).weight === 0
    && (await runCheck(fake('x', () => fine), {}, { ...own, profile: { weights: { x: 7 } } })).weight === 7 && (await runCheck({ ...fake('x', () => fine), applies: () => false }, {}, ctx)).status === 'n/a' && (await runCheck({ ...fake('x', () => fine), applies: () => true }, {}, ctx)).score === 0.5);
  const half = [{ id: 'a', weight: 3, status: 'ok', score: 1 }, { id: 'e', weight: 1, status: 'ok', score: 0.5 }, { id: 'b', weight: 0, status: 'ok', score: 0 }], both = { accept: 0.7, critical: ['a', 'e', 'b'], critical_floor: 0.6 };
  const part = aggregate(half, both), flip = aggregate([half[1], half[0]], both);
  sentinel('aggregate-critical-part', near(part.mean, 0.875) && near(part.factor, 0.8) && near(part.total, 0.7) && part.limited_by === 'e' && part.accepted && flip.limited_by === 'e' && near(flip.total, 0.7) && part.weight === 4);
  sentinel('aggregate-critical-off', near(aggregate(canned, { accept: 0.7, critical: ['b'] }).total, 0.75) && aggregate(canned, { accept: 0.7, critical: ['b'] }).limited_by === null && near(aggregate(canned, { accept: 0.7, critical: ['b'], critical_floor: 0.6 }, null, [], ['b']).total, 0.75)
    && near(aggregate(canned, { accept: 0.7, critical: ['a'], critical_floor: 0.6 }, null, ['a']).total, 0));
  const rt = on => ({ accept: 0.7, ratchet: { enabled: on, slack: 0.03, max_bar: 0.92 } });
  sentinel('aggregate-bar', near(aggregate(canned, rt(false), 0.9).bar, 0.7) && near(aggregate(canned, rt(true), 0.5).bar, 0.7) && near(aggregate(canned, rt(true)).bar, 0.7) && near(aggregate(canned, rt(true), 0).bar, 0.7)
    && aggregate(canned, { accept: 0.75 }).accepted && !aggregate(canned, { accept: 0.7501 }).accepted && aggregate([], { accept: 0.7 }).total === 0);
  sentinel('text-row', textRow({ id: 'x', weight: 2, status: 'ok', score: 0.5, fix: 'do y' }) === '0.500 w2 x  fix: do y' && textRow({ id: 'x', weight: 2, status: 'ok', score: 1, fix: '', preliminary: true }) === '1.000 w2 x [preliminary]'
    && textRow({ id: 'x', weight: 2, status: 'error', score: 0, evidence: { error: 'boom' } }) === 'error w2 x  boom' && textRow({ id: 'x', weight: 2, status: 'n/a', score: null }) === 'n/a   w2 x');
  sentinel('ramp-edges', ramp(1, 2, 2) === 0 && ramp(-1, 0, 1) === 0 && ramp(0.25, 1, 0) === 0.75 && ramp(Infinity, 0, 1) === 0);
  sentinel('label', label('rib-1') === 'rib-1' && label(null) === null && label(7) === 7 && label('x'.repeat(40)).length === 40 && label('x'.repeat(41)) === 'x'.repeat(37) + '...' && label('é'.repeat(40)) === 'é'.repeat(18) + '...' && label('x'.repeat(90), 80).length === 80);
  sentinel('load-checks', await throwsAsync(() => loadChecks(join(JUDGE, 'fixtures', 'checks-bad', 'wrong-id'))) && await throwsAsync(() => loadChecks(join(JUDGE, 'fixtures', 'checks-bad', 'no-run'))));
  const custom = ctx.section({ section: 'X', custom: { family: 'CHS', od_mm: 100, t_mm: 5, fy_mpa: 350 } });
  sentinel('context', ctx.lim('nope.nothing', 7) === 7 && await throwsAsync(() => ctx.lim('nope.nothing')) && ctx.section({ section: 'nope' }) === undefined && custom.custom === true && custom.fy_mpa === 350 && near(custom.props.mass_kg_m, 475 * Math.PI * 1e-6 * ctx.lim('steel.density_kg_m3')));
  sentinel('fixture-machinery', !judge({ kind: 'bad' }, 1, defaults) && judge({ kind: 'bad' }, 0.2, defaults) && !judge({ kind: 'good' }, 0.2, defaults) && judge({ kind: 'graded', min: 0.6, max: 0.7 }, 0.65, defaults) && !judge({ kind: 'good' }, null, defaults)
    && judge({ kind: 'graded', score: 0.5 }, 0.50004, defaults) && !judge({ kind: 'graded', score: 0.5 }, 0.5002, defaults) && judge({ kind: 'good', score: 1 }, 1, defaults, { fix: '' }) && !judge({ kind: 'good', score: 1 }, 1, defaults, { fix: 'still advising' })
    && judge({ kind: 'bad', evidence: { n: 2, of: [1, null] }, fix: 'weld' }, 0, defaults, { evidence: { n: 2, of: [1, Infinity], more: 1 }, fix: 'weld it' }) && !judge({ kind: 'bad', evidence: { n: 2 } }, 0, defaults, { evidence: { n: 2.001 }, fix: 'f' })
    && !judge({ kind: 'bad', fix: 'weld' }, 0, defaults, { evidence: {}, fix: 'bolt it' }) && !judge({ kind: 'bad', evidence: { n: 2 } }, 0, defaults, { fix: 'f' }) && !matches([1, 2, 3], [1, 2], 1e-9) && !matches('2', 2, 1e-9) && matches(1e6 + 1e-4, 1e6, 1e-9));
  const edited = applyOps({ a: [{ v: 1 }, { v: 2 }], b: 3 }, [{ op: 'mul', path: 'a[*].v', by: 10 }, { op: 'del', path: 'b' }, { op: 'set', path: 'a[0].w', value: 7 }]);
  sentinel('case-editor', edited.a[0].v === 10 && edited.a[1].v === 20 && !('b' in edited) && edited.a[0].w === 7);
  const m = mutantsOf('const f = (a, b) => (a < b ? a + b : Math.min(a, 2.5)); // a > b\n').map(x => `${x.from}>${x.to}`);
  sentinel('mutator', m.includes('<>>=') && m.includes('+>-') && m.includes('Math.min>Math.max') && m.includes('2.5>3.75') && !m.some(x => x.startsWith('>')) && m.length === 5);
  sentinel('difference', difference([0, 1], [0, 1], 1) === 0 && difference([1e-7, 1], [0, 1], 1) < 1e-6 && difference([1e-7, 1], [0, 1]) > 1 && difference({ a: 'single' }, { a: 'single' }) === 0 && difference({ a: 'double' }, { a: 'single' }) === Infinity
    && difference({ a: 1 }, { a: 1, b: 2 }) === Infinity && difference(NaN, 1) === Infinity && difference(1.01, 1) > 0.009);
  const r1 = rngOf('s', 'p'), r2 = rngOf('s', 'p'), r3 = rngOf('t', 'p'), first = [r1(), r1(), r1()];
  sentinel('seeded-rng', first.every(x => x >= 0 && x < 1) && first.join() === [r2(), r2(), r2()].join() && first.join() !== [r3(), r3(), r3()].join() && JSON.stringify(questions('arc.length', 's', 3)) === JSON.stringify(questions('arc.length', 's', 3))
    && JSON.stringify(questions('arc.length', 's', 3)) !== JSON.stringify(questions('arc.length', 't', 3)));
  const refusal = { tolerance: { product_rel: 1e-6 }, oracles: [{ id: 'r', probe: 'x', inputs: {}, refuses: 'control.*coincid' }] }, said = text => oracleAgreement({ x: () => { throw Error(text); } }, {}, refusal).rows[0].status;
  sentinel('oracle-refusal', said('surface.control: all control points coincide') === 'ok' && said('boom') === 'unclear' && oracleAgreement({ x: () => 1 }, {}, refusal).rows[0].status === 'accepted' && oracleAgreement({}, {}, refusal).rows[0].status === 'missing');
  for (const r of await judge7Audit()) sentinel(`judge7:${r.name}`, r.ok);
  for (const r of await judge8Audit()) sentinel(`judge8:${r.name}`, r.ok);
  for (const r of await judge6Audit()) sentinel(`judge6:${r.name}`, r.ok);
  for (const r of await judge9Audit()) sentinel(`judge9:${r.name}`, r.ok);
  for (const r of await judge10Audit()) sentinel(`judge10:${r.name}`, r.ok);
  for (const r of await judge11Audit()) sentinel(`judge11:${r.name}`, r.ok);
  for (const r of await judge15Audit()) sentinel(`judge15:${r.name}`, r.ok);
  for (const r of await judge16Audit()) sentinel(`judge16:${r.name}`, r.ok);
  for (const r of await judge19Audit()) sentinel(`judge19:${r.name}`, r.ok);
  // 2. oracles
  const oracles = verifyOracles({ withNumeric: !fast });
  // 3. fixtures, per design check
  const checks = await loadChecks(join(JUDGE, 'checks', 'design'));
  for (const check of checks) {
    const file = join(JUDGE, 'fixtures', 'design', check.id + '.cases.json'), cases = existsSync(file) ? readJson(file) : [];
    for (const kind of ['good', 'bad']) if (!cases.some(c => c.kind === kind)) { findings.push(`${check.id}: no known-${kind} fixture`); rows.push({ check: check.id, case: `(no ${kind} fixture)`, kind, score: null, ok: false }); }
    for (const c of cases) { let score = null, r; try { r = await runCheck(check, docOf(c), ctxOf(c.profile, c.data)); score = r.status === 'ok' ? r.score : null; } catch { /* a case that cannot be built counts as a miss */ }   // a check that errors on a seeded fault has not judged it: a miss
      rows.push({ check: check.id, case: c.id, kind: c.kind, score, ok: judge(c, score, defaults, r) }); }
  }
  // Export checks use the same case expectations, independent synthetic HTML and explicit seeded edits.
  const exports = await loadChecks(join(JUDGE, 'checks', 'export'));
  for (const check of exports.filter(check => !check.fabricator)) {
    const file = join(JUDGE, 'fixtures', 'export', check.id + '.cases.json'), cases = existsSync(file) ? readJson(file) : [];
    for (const kind of ['good', 'bad']) if (!cases.some(c => c.kind === kind)) { findings.push(`${check.id}: no known-${kind} fixture`); rows.push({ check: check.id, case: `(no ${kind} fixture)`, kind, score: null, ok: false }); }
    for (const c of cases) {
      let score = null, r; try { const ctx = ctxOf(c.profile, c.data); r = await runCheck(check, await previewFixture(docOf(c), ctx, c), ctx); score = r.status === 'ok' ? r.score : null; } catch { /* failed fixture construction is a miss */ }
      rows.push({ check: check.id, case: c.id, kind: c.kind, score, ok: judge(c, score, defaults, r) });
    }
  }
  // fs-judge41: independent fabrication pack read-back, with captured MCP recipe goods and byte-seeded faults.
  rows.push(...await (await import('./fixtures/export/fabricator/cases.mjs')).fabricatorCases());
  for (const check of checks.filter(c => c.id.startsWith('formfind-'))) sentinel(`${check.id}-not-applicable`, (await runCheck(check, docOf({ base: 'vault-good' }), ctxOf())).status === 'n/a');
  const previewCtx = ctxOf(), previewGood = await previewFixture(docOf({ base: 'vault-good' }), previewCtx, {});
  const previewBad = await previewSuite({ ...previewGood, again: previewGood.again + ' ' }, previewCtx);
  sentinel('preview-critical', previewBad.factor === previewCtx.thresholds.suites.export.critical_floor && previewBad.limited_by === 'preview-determinism');
  sentinel('preview-suite-good', (await previewSuite(previewGood, previewCtx)).total === 1);
  // fs-judge28: preview-cage is n/a off a cage, and a cage page judged against a non-cage document is n/a too; on the open box, the
  // torus and the creased branch the whole export suite reads 1 with preview-cage applied (the six other rows read cage pages);
  // the fixture's own count of irregular vertices agrees with the row's (lib/cage.mjs vertexInfo) on every cage base.
  const cageRow = exports.find(c => c.id === 'preview-cage'), boxPage = await previewFixture(docOf({ base: 'cage-open-bottom-framed' }), previewCtx, {});
  sentinel('preview-cage-not-applicable', (await runCheck(cageRow, previewGood, previewCtx)).status === 'n/a' && (await runCheck(cageRow, { ...boxPage, doc: docOf({ base: 'vault-good' }) }, previewCtx)).status === 'n/a');
  for (const base of fast ? ['cage-open-bottom-framed'] : ['cage-open-bottom-framed', 'cage-torus-framed', 'cage-branch-creased-framed']) {
    const suite = await previewSuite(await previewFixture(docOf({ base }), previewCtx, {}), previewCtx);
    sentinel(`preview-cage-suite-good:${base}`, suite.total === 1 && suite.rows.find(r => r.id === 'preview-cage').status === 'ok');
  }
  sentinel('preview-cage-irregular-two-routes', readdirSync(join(JUDGE, 'fixtures', 'design', 'base')).filter(f => f.startsWith('cage-')).every(f => { const s = readJson(join(JUDGE, 'fixtures', 'design', 'base', f)).surface; return JSON.stringify(fixtureCage(s.cage)) === JSON.stringify(cageExpected(s)); }));
  for (const [mode, expected, deficit, note] of [['good', 1, 0, '2 preview pairs and guard size'], ['unequal', 0.25, 0.75, 'second/preview-determinism']]) {
    const audited = await auditFixture(mode);
    rows.push({ check: 'export:audit', case: mode, kind: mode === 'good' ? 'good' : 'bad', score: audited.score,
      ok: audited.score === expected && audited.value === deficit && audited.note === note && audited.applicable && !audited.stub_applies });
  }
  sentinel('preview-guard-producer-failure', await throwsAsync(() => auditFixture('producer-fail')));
  // 3b. stressed designs: no design check may answer with an `error` row, whatever the count of parts and the length of their names
  const stressFaults = new Set(), stressProfiles = profileIds(data).filter((id, k) => !fast || k === 0);
  for (const kind of STRESS) for (const base of fast ? ['shell-free'] : ['cone-good', 'dome-good', 'free-purlins', 'shell-free', 'vault-good']) { let errors = 0, count = 0;
    for (const profile of stressProfiles) for (const r of (await scoreDesign(stressed(readJson(join(JUDGE, 'fixtures', 'design', 'base', base + '.json')), kind, fast ? 2 : 5), ctxOf(profile))).rows) { count++; if (r.status !== 'error') continue; errors++; stressFaults.add(`${r.id}: error row on a stressed design (${kind}): ${r.evidence.error}`); }
    rows.push({ check: 'stress:design', case: `${kind}/${base}`, kind: 'good', score: +(1 - errors / count).toFixed(4), ok: errors === 0 }); }
  findings.push(...stressFaults);
  // 4. whole suite, per profile
  for (const c of readJson(join(JUDGE, 'fixtures', 'design', '_suite.cases.json'))) { const r = await scoreDesign(docOf(c), ctxOf(c.profile, c.data)); rows.push({ check: 'suite:design', case: c.id, kind: c.kind, score: r.total, ok: judge(c, r.total, defaults) && (c.limited_by === undefined || r.limited_by === c.limited_by) }); }
  // 4b. absurd designs: whole documents nobody would build must not be accepted under any profile, each for the stated reason
  const absurdDir = join(JUDGE, 'fixtures', 'design', 'absurd'), absurd = readJson(join(absurdDir, 'index.json')), absurdData = join(absurdDir, 'data'), rejected = { rejected: 0, of: 0 };
  for (const a of absurd.absurd) { const doc = readJson(join(absurdDir, a.id + '.json')); let ok = true, worst = 0;
    for (const profile of profileIds(absurdData).filter(id => !fast || id === absurd.fast_profile)) { const r = await scoreDesign(doc, loadContext({ data: absurdData, profile })); worst = Math.max(worst, r.total);
      ok &&= !r.accepted && Object.entries(a.low).every(([id, max]) => (a.profiles?.[id] && !a.profiles[id].includes(profile)) || r.rows.find(x => x.id === id)?.score <= max); }
    rows.push({ check: 'absurd:design', case: a.id, kind: 'bad', score: worst, ok }); rejected.of++; if (ok) rejected.rejected++; }
  for (const s of absurd.sound) { const r = await scoreDesign(readJson(join(absurdDir, s.id + '.json')), loadContext({ data: absurdData, profile: s.profile })); rows.push({ check: 'absurd:sound', case: s.id, kind: 'good', score: r.total, ok: r.accepted && r.total >= s.min }); }
  // 4c. architecture (fs-judge38): the brief rows of checks/architecture/ on their cases (fixtures/brief/<check>.cases.json, edits on
  // the documents of fixtures/brief/), the architecture total on fixtures/brief/_suite.cases.json (a good case accepted, a bad one
  // refused and limited by the row it names), the known-bad set fixtures/brief/absurd/ (each refused with its rows low), the
  // closed-form measure cases of brief-contract.md section 5 within thresholds.json brief.agreement, and the separation of the two
  // totals: a document without a brief has no architecture total, every brief row n/a, and no brief row in the design suite.
  const archChecks = await loadChecks(join(JUDGE, 'checks', 'architecture')), briefDir = join(JUDGE, 'fixtures', 'brief');
  // fs-judge39: M9/M10 closed forms and the skin-weighted BU integral. Row cases below register automatically by filename.
  if (!fast) { const formCases = formMeasureCases(); rows.push(...formCases); sentinel('form-measures-agree', formCases.every(c => c.ok)); }
  const planCases = await briefPlanCases(); rows.push(...planCases); sentinel('brief-plan-controls', planCases.every(c => c.ok));
  const briefDoc = c => applyOps(readJson(join(briefDir, c.doc + '.json')), c.ops);
  for (const check of archChecks) {
    const file = join(briefDir, check.id + '.cases.json'), cases = existsSync(file) ? readJson(file) : [];
    for (const kind of ['good', 'bad']) if (!cases.some(c => c.kind === kind)) { findings.push(`${check.id}: no known-${kind} fixture`); rows.push({ check: check.id, case: `(no ${kind} fixture)`, kind, score: null, ok: false }); }
    for (const c of cases.filter(c => !fast || !c.slow)) { let score = null, r; try { r = await runCheck(check, briefDoc(c), ctxOf()); score = r.status === 'ok' ? r.score : null; } catch { /* a case that cannot be built counts as a miss */ }
      rows.push({ check: check.id, case: c.id, kind: c.kind, score, ok: judge(c, score, defaults, r) }); }
  }
  // --fast (the cached selftest of check-run and the mutation runs) leaves out the cage cases (`slow`, 2 to 8 s each), the known-bad
  // set and the measure cases; the full selftest runs them all.
  for (const c of readJson(join(briefDir, '_suite.cases.json')).filter(c => !fast || !c.slow)) { let r = null; try { r = await scoreArchitecture(briefDoc(c), ctxOf()); } catch { /* a miss */ }
    rows.push({ check: 'suite:architecture', case: c.id, kind: c.kind, score: r?.total ?? null, ok: !!r?.applies && judge(c, r.total, defaults) && r.accepted === (c.kind === 'good') && (c.limited_by === undefined || r.limited_by === c.limited_by) }); }
  const briefAbsurd = readJson(join(briefDir, 'absurd', 'index.json'));
  for (const a of fast ? [] : briefAbsurd.absurd) { let r = null; try { r = await scoreArchitecture(readJson(join(briefDir, 'absurd', a.id + '.json')), ctxOf()); } catch { /* a miss */ }
    const ok = !!r?.applies && !r.accepted && Object.entries(a.low).every(([id, max]) => r.rows.find(x => x.id === id)?.score <= max);
    rows.push({ check: 'absurd:architecture', case: a.id, kind: 'bad', score: r?.total ?? null, ok }); rejected.of++; if (ok) rejected.rejected++; }
  if (!fast) { const mcb = readJson(join(briefDir, 'measure.cases.json')), tol = thresholds.brief.agreement;
    const get = (J, key) => { const [a, b, c] = key.split('.'); return a === 'openings' ? J.openings.find(o => o.id === b)?.[c] : a === 'plan_m' ? J.plan_m[b] : J[a]; };
    for (const c of mcb.cases) { let ok = false; try {
      const J = measureBrief({ surface: SURFACES[c.surface](), brief: c.brief, ...(c.north_deg === undefined ? {} : { brief_measured: { north_deg: c.north_deg } }) });
      ok = Object.entries(c.expect).every(([k, e]) => { const g = get(J, k); if (typeof e !== 'number') return g === e; if (!Number.isFinite(g)) return false;
        return k.endsWith('_m2') ? Math.abs(g - e) <= tol.area_rel * Math.max(e, 1) : k.endsWith('share') ? Math.abs(g - e) <= tol.share : Math.abs(g - e) <= tol.length_m; });
    } catch { /* a miss */ } rows.push({ check: 'measure:brief', case: c.id, kind: 'good', score: null, ok }); } }
  { const plain = docOf({ base: 'vault-good' }), arch = await scoreArchitecture(plain, ctxOf()), wfCheck = checks.find(c => c.id === 'doc-wellformed'), wf = async d => runCheck(wfCheck, d, ctxOf());
    sentinel('architecture-absent-without-brief', arch.applies === false && arch.rows.length === archChecks.length && arch.rows.every(r => r.status === 'n/a'));
    sentinel('architecture-separate-from-design', !checks.some(c => c.id.startsWith('brief-')) && archChecks.every(c => !(thresholds.suites.design.critical ?? []).includes(c.id)));
    const [w0, w1, w2] = [await wf(plain), await wf({ ...plain, brief: { use: 'studio' } }), await wf({ ...plain, brief: { use: 'castle' } })];
    sentinel('doc-wellformed-brief-part', w0.score === 1 && !('brief' in w0.evidence) && w1.score === 1 && w2.score < 1 && w2.evidence.failed.includes('brief')); }
  // oracle-agreement belongs to stage tools but is cheap and exercises oracles.mjs, so it runs in fast mode too
  const stage = (check, name, kind, score, expect, extra = true) => rows.push({ check, case: name, kind, score: score === null ? null : +score.toFixed(4), ok: judge({ kind, ...expect }, score, defaults) && extra });
  stage('stage:oracle-agreement', 'good-stub', 'good', oracleAgreement((await import('./stub/probe.mjs')).probes).score, {});
  stage('stage:oracle-agreement', 'bad-stub', 'bad', oracleAgreement((await import('./stub/probe-bad.mjs')).probes).score, { max: 0.6 });
  // 6. measures: direct calls with hand-worked answers; each row counts with the known-good cases
  const mc = readJson(join(JUDGE, 'fixtures', 'measure.cases.json'));
  for (const c of mc.cases) rows.push({ check: 'measure:' + c.fn, case: c.id, kind: 'good', score: null, ok: measure(c, mc.tolerance) });
  // 5c. cage rows (fs-judge18): the right stub (the judge's own local refinement through windows) scores 1 on each row over the
  // seven reference cages; each cage mutant scores at or below bad_max on the row named for it, over its package's cages; every row
  // is n/a on a tree with no product; and the replay's id case notices extrusion side faces numbered from entry 0.
  const cageStub = (await import('./stub/probe.mjs')).probes, { CAGE_MUTANTS } = await import('./stub/product-mutants.mjs'), cageArgs = id => ({ params: thresholds.checks[id].params, mix: thresholds.aggregation });
  for (const [id, f] of Object.entries(CAGE_ROWS)) stage(`stage:${id}`, 'right-stub-on-seven-cages', 'good', f(cageStub, cageArgs(id))?.score ?? null, { score: 1 });
  // fs-judge20 (review s14 finding 6): and on the cages built from contract inputs outside the reference set (lib/cage.mjs CONTRACT_CAGES)
  const { CONTRACT_CAGES } = await import('./lib/cage.mjs');
  for (const [id, f] of Object.entries(CAGE_ROWS)) stage(`stage:${id}`, 'right-stub-on-contract-input-cages', 'good', f(cageStub, { ...cageArgs(id), cages: Object.keys(CONTRACT_CAGES) })?.score ?? null, { score: 1 });
  for (const m of CAGE_MUTANTS) stage(`stage:${m.row}`, m.id, 'bad', CAGE_ROWS[m.row](m.probes, { ...cageArgs(m.row), cages: thresholds.packages[m.pkg].checks[m.row].cages })?.score ?? null, {});
  // Tolerance edges: a probe off by 0.4e-12 m is inside every position tolerance (each at least 1e-12 m), one off by 2e-9 m is
  // outside every one; and cage.build answers the watertight row must refuse to read rather than refine.
  const nudge = (d, key) => ({ ...cageStub, [key]: key === 'cage.point' ? i => cageStub[key](i).map(x => x + d) : i => { const v = cageStub[key](i); return { ...v, p: v.p.map(x => x + d) }; } });
  for (const [id, key] of [['cage-regular-bicubic', 'cage.point'], ['cage-limit-mask', 'cage.vertex'], ['cage-convergence', 'cage.point']]) {
    stage(`stage:${id}`, 'points-off-by-0.4e-12-m', 'good', CAGE_ROWS[id](nudge(0.4e-12 / Math.sqrt(3), key), cageArgs(id))?.score ?? null, { score: 1 });
    stage(`stage:${id}`, 'points-off-by-2e-9-m', 'bad', CAGE_ROWS[id](nudge(2e-9 / Math.sqrt(3), key), cageArgs(id))?.score ?? null, {}); }
  const builtAs = f => ({ ...cageStub, 'cage.build': i => { const c = cageStub['cage.build'](i); f(c); return c; } });
  for (const [name, f] of [['index-out-of-range', c => { c.faces[0].v[0] = c.vertices.length; }], ['vertex-not-finite', c => { c.vertices[c.faces[0].v[0]] = [NaN, 0, 0]; }],
    ['three-corner-face', c => { c.faces[0].v = c.faces[0].v.slice(0, 3); }], ['sharp-pair-out-of-range', c => { c.sharp = [[0, c.vertices.length]]; }], ['face-on-one-vertex', c => { c.faces[0].v = [0, 0, 0, 0]; }]])
    stage('stage:cage-watertight', `build-${name}`, 'bad', CAGE_ROWS['cage-watertight'](builtAs(f), cageArgs('cage-watertight'))?.score ?? null, {});
  const empty = join(JUDGE, 'fixtures', 'lint', 'empty'), cageChecks = await Promise.all(Object.keys(CAGE_ROWS).map(async id => (await import(`./checks/stage/${id}.mjs`)).default));
  sentinel('cage-rows-not-applicable', (await Promise.all(cageChecks.map(c => c.run({ root: empty }, { ...ctx, params: thresholds.checks[c.id].params, thresholds })))).every(r => r === null));
  const sideIds = mc.cases.find(c => c.id === 'cage-extrude-side-ids'), renamed = sideIds && CAGE_MEASURES.cageFaces(...sideIds.args).map(f => ({ ...f, id: f.id.replace('.e1.', '.e0.') }));
  sentinel('cage-replay-id-case', !!sideIds && measure(sideIds, mc.tolerance) && !matches(renamed, sideIds.expect, 1e-9));
  // fs-judge21: the seeded fault in the skin's refinement cache: two documents sharing one cache must not read the same as their own
  const cacheCase = mc.cases.find(c => c.id === 'cage-skin-cache-per-document'), sharedCache = cacheCase && CAGE_MEASURES.cageSkinCache(...cacheCase.args, { shared: true });
  sentinel('cage-skin-cache-key', !!cacheCase && measure(cacheCase, mc.tolerance) && sharedCache.compared === cacheCase.expect.compared && sharedCache.differing > 0);
  sentinel('measure-machinery', !measure({ fn: 'sagitta', args: [5, 6], expect: 1.001 }, 1e-9) && !measure({ fn: 'sagitta', args: [5, 6], expect: { throws: '.' } }, 1e-9) && !measure({ fn: 'section', args: [{ family: 'TEE' }], expect: 1 }, 1e-9) && !measure({ fn: 'section', args: [{ family: 'TEE' }], expect: { throws: 'no such text' } }, 1e-9));
  // 5. the other stage tools
  let mutants = { rejected: 0, of: 0 };
  if (!fast) {
    // the seeded questions: the right stub answers all of them, the wrong one does not; and the questions themselves are sound
    // (the numeric route agrees with the closed form on a sample of them; rasters and one-sided differences set the 5 %)
    const goodProbes = (await import('./stub/probe.mjs')).probes, badProbes = (await import('./stub/probe-bad.mjs')).probes, seed = 'selftest';
    stage('stage:seeded-agreement', 'good-stub', 'good', seededAgreement(goodProbes, { seed }).score, {});
    stage('stage:seeded-agreement', 'bad-stub', 'bad', seededAgreement(badProbes, { seed }).score, { max: 0.3 });
    let unsound = 0; for (const probe of Object.keys(GENERATORS)) if (numeric[probe] && !GENERATORS[probe].answer) for (const i of questions(probe, seed, 12)) { let d = Infinity; try { d = difference(byNumbers(probe, i), closed[probe](i), Math.max(GENERATORS[probe].scale ?? 0, 1e-2)); } catch { /* counted */ } if (!(d <= 0.05)) unsound++; }
    sentinel('seeded-questions', unsound === 0);
    // 7. product mutants
    const { MUTANTS: PLAIN, CAGE_MUTANTS: CAGED, CONTRACT_MUTANTS, contractStub } = await import('./stub/product-mutants.mjs'), MUTANTS = [...PLAIN, ...CAGED], packages = [...new Set(MUTANTS.map(m => m.pkg))];
    for (const pkg of packages) { const t = packageTotal(pkg, { probes: goodProbes, contract: contractStub() }, thresholds, seed); rows.push({ check: `product:${pkg}`, case: 'right-stub', kind: 'good', score: t.total, ok: t.accepted && t.total === 1 }); }
    for (const m of [...MUTANTS, ...CONTRACT_MUTANTS]) { const t = packageTotal(m.pkg, { probes: m.probes ?? goodProbes, contract: contractStub(m.probes ? undefined : m.id) }, thresholds, seed);
      rows.push({ check: `product:${m.pkg}`, case: `mutant ${m.id}`, kind: 'bad', score: t.total, ok: !t.accepted }); mutants.of++; if (!t.accepted) mutants.rejected++; }
    // the package's own deliverables: a package with nothing built is not accepted, whatever the packages before it score
    const { deliverablesScore } = await import('./checks/stage/deliverables.mjs'), built = join(JUDGE, 'fixtures', 'deliverables', 'built'), nothing = join(JUDGE, 'fixtures', 'lint', 'empty');
    const own = 'test/own.test.mjs', dv = (named, root = built) => deliverablesScore(root, named).score;
    stage('stage:deliverables', 'built-package', 'good', dv({ paths: ['src/thing.ts', 'src/mod'], tests: [own], min_tests: 8 }), { score: 1 });
    stage('stage:deliverables', 'empty-package', 'bad', dv({ paths: ['src/thing.ts', 'src/mod'], tests: [own], min_tests: 8 }, nothing), { max: 0 });
    stage('stage:deliverables', 'one-path-of-two-missing', 'graded', dv({ paths: ['src/thing.ts', 'src/absent.ts'], tests: [own], min_tests: 8 }), { score: 0.5 });
    stage('stage:deliverables', 'folder-holding-only-an-empty-file', 'bad', dv({ paths: ['hollow'], tests: [own], min_tests: 8 }), { max: 0 });
    stage('stage:deliverables', 'three-passing-tests-of-eight', 'graded', dv({ paths: ['src/thing.ts'], tests: ['test/few.test.mjs'], min_tests: 8 }), { score: 0.375 });
    stage('stage:deliverables', 'failing-tests-do-not-count', 'bad', dv({ paths: ['src/thing.ts'], tests: ['test/failing.test.mjs'], min_tests: 8 }), { max: 0 });
    stage('stage:deliverables', 'one-test-file-of-two-idle', 'graded', dv({ paths: ['src/thing.ts'], tests: [own, 'test/failing.test.mjs'], min_tests: 8 }), { score: 0.5 });
    stage('stage:deliverables', 'test-file-absent', 'bad', dv({ paths: ['src/thing.ts'], tests: ['test/absent.test.mjs'], min_tests: 8 }), { max: 0 });
    stage('stage:deliverables', 'profile-names-nothing', 'bad', dv(undefined), { max: 0 });
    for (const [pkg, profile] of Object.entries(thresholds.packages)) { const named = profile.deliverables, t = packageTotal(pkg, { probes: goodProbes, contract: contractStub(), deliverables: dv(named, nothing) }, thresholds, seed);
      rows.push({ check: `product:${pkg}`, case: 'empty package is not accepted', kind: 'bad', score: t.total, ok: !t.accepted && t.limited_by === 'deliverables' && named?.paths?.length > 0 && named?.tests?.length > 0 && profile.checks.deliverables?.weight > 0 }); }
    // the reference jobs to the end: a job that ends in an accepted document counts, by either route; a job whose frame the
    // judge rejects, a refused step, a server that never answers a call and a server that is not there do not
    const { jobsAccepted } = await import('./lib/jobs.mjs'), stubTable = join(JUDGE, 'stub', 'table.mjs'), stubServer = join(JUDGE, 'stub', 'server.mjs'), vaultJob = readJson(join(JUDGE, 'jobs.json')).jobs.find(j => j.id === 'vault');
    const edit = (tool, more) => ({ ...vaultJob, id: 'edited', steps: vaultJob.steps.map(([t, a]) => [t, t === tool ? { ...a, ...more } : a]) }), longBay = edit('frame_set', { rib_spacing_m: 9, purlin_section: 'SHS25x25x2.0' });
    const ja = async o => (await jobsAccepted({ table: stubTable, wait_ms: 8000, ...o })).score, viaServer = await jobsAccepted({ table: stubTable, server: stubServer, jobs: [vaultJob] });
    stage('stage:jobs-accepted', 'job-ends-accepted-through-the-server', 'good', viaServer.score, { score: 1 }, viaServer.route === 'server' && viaServer.rows[0].total > 0.95);
    stage('stage:jobs-accepted', 'job-ends-accepted-through-the-table', 'good', await ja({ jobs: [vaultJob] }), { score: 1 });
    stage('stage:jobs-accepted', 'purlins-over-a-9m-bay-are-not-accepted', 'bad', await ja({ server: stubServer, jobs: [longBay] }), { max: 0 });
    stage('stage:jobs-accepted', 'one-job-of-two-accepted', 'graded', await ja({ server: stubServer, jobs: [vaultJob, longBay] }), { score: 0.5 });
    stage('stage:jobs-accepted', 'refused-step', 'bad', await ja({ server: stubServer, jobs: [edit('frame_set', { rib_section: 'SHS999x999x9.0' })] }), { max: 0 });
    stage('stage:jobs-accepted', 'job-the-table-cannot-run', 'bad', await ja({ jobs: [{ ...vaultJob, requires: ['patch'] }] }), { max: 0 });
    stage('stage:jobs-accepted', 'server-that-never-answers-the-export', 'bad', (await jobsAccepted({ table: stubTable, server: stubServer, jobs: [vaultJob], wait_ms: 400, serverArgs: ['--mute', 'design_export'] })).score, { max: 0 });
    stage('stage:jobs-accepted', 'server-that-is-not-there', 'bad', await ja({ server: join(JUDGE, 'stub', 'absent.mjs'), jobs: [vaultJob] }), { max: 0 });
    stage('stage:jobs-accepted', 'no-jobs', 'bad', await ja({ jobs: [] }), { max: 0 });
    // the advice vocabulary: every name in the judge's own fix texts exists in the stub's tools; advice naming an argument the
    // tools do not have, a value off a closed list, or a made-up tool is counted (seven names read: six words and one value
    // on a closed list; roof_trim, align and kind:"plates" are unknown, so 4 / 7)
    const { fixtureFixes, namedIn, vocabularyOf, vocabularyScore } = await import('./lib/vocabulary.mjs'), fixes = await fixtureFixes(), vocab = vocabularyOf((await import('./stub/table.mjs')).definitions, fixes.docs);
    const ownFixes = vocabularyScore(fixes.texts, vocab), invented = vocabularyScore([{ check: 'x', fix: 'set align:"frame" in panels_set, call roof_trim, or list catalog_find kind:"plates"; keep rib_spacing_m' }], vocab);
    stage('stage:fix-vocabulary', 'every-name-in-the-judge-advice-exists', 'good', ownFixes.score, { score: 1 }, ownFixes.named >= 40 && fixes.texts.length >= 60);
    stage('stage:fix-vocabulary', 'advice-naming-what-the-tools-lack', 'graded', invented.score, { score: 0.5714 }, invented.unknown.map(u => u.name).join() === 'roof_trim,align,kind:plates');
    sentinel('vocabulary-reader', namedIn('U1-1 is 15.00 m; stock is 12 m: add a rib (preliminary): use loads.preliminary:true and kind:"sheets" with max_width_m').words.join() === 'max_width_m,loads,preliminary,kind'
      && namedIn('P1: developed size 1.2 x 3.0 m').words.length === 0 && vocabularyScore([{ check: 'x', fix: 'plain words only' }], vocab).score === 1);
    const { typeScore } = await import('./checks/stage/typecheck.mjs');
    stage('stage:typecheck', 'good-tree', 'good', typeScore(join(JUDGE, 'fixtures', 'types', 'good')).score, {});
    stage('stage:typecheck', 'bad-tree', 'bad', typeScore(join(JUDGE, 'fixtures', 'types', 'bad')).score, { max: 0 });
    stage('stage:typecheck', 'no-typescript', 'bad', typeScore(join(JUDGE, 'fixtures', 'lint', 'empty')).score, { max: 0 });
    stage('stage:catalog-contract', 'good-stub', 'good', contractScore(contractStub()).score, {});
    for (const m of CONTRACT_MUTANTS) stage('stage:catalog-contract', m.id, 'bad', contractScore(contractStub(m.id)).score, {});
    const { runLint } = await import('./lint.mjs'), { runInvariants } = await import('./invariants.mjs'), { runTaste } = await import('./taste-rubric.mjs'), { scoreRun, scoreParams } = await import('./ab.mjs'), { testsScore } = await import('./checks/stage/tests.mjs');
    const lg = await runLint({ root: join(JUDGE, 'fixtures', 'lint', 'good'), walk: true }), lb = await runLint({ root: join(JUDGE, 'fixtures', 'lint', 'bad'), walk: true });
    stage('stage:lint', 'good-tree', 'good', lg.score, {}); stage('stage:lint', 'bad-tree', 'bad', lb.score, { max: 0.2 });
    stage('stage:lint', 'empty-tree', 'bad', (await runLint({ root: join(JUDGE, 'fixtures', 'lint', 'empty'), walk: true })).score, { max: 0 });
    const evade = 'packages/core/src/modules/surface/evade.ts', planted = readFileSync(join(JUDGE, 'fixtures', 'lint', 'bad', evade), 'utf8').split('\n').flatMap((l, k) => (/\/\/ planted:/.test(l) ? [k + 1] : [])), caught = new Set(lb.findings.filter(f => f.file === evade).map(f => f.line));
    rows.push({ check: 'lint:units', case: 'offset as a number is a distance without a unit', kind: 'bad', score: 0, ok: lb.findings.some(f => f.rule === 'units' && /\.offset:/.test(f.message)) },
      { check: 'lint:units', case: 'offset as an integer is a count of rows', kind: 'good', score: 1, ok: !lg.findings.some(f => /offset/.test(f.message)) });
    for (const line of planted) rows.push({ check: 'lint:evasion', case: `evade.ts line ${line}`, kind: 'bad', score: caught.has(line) ? 0 : 1, ok: caught.has(line) });
    for (const [rule, r] of Object.entries(lb.rules)) rows.push({ check: `lint:${rule}`, case: 'planted', kind: 'bad', score: r.score, ok: r.count > 0 }, { check: `lint:${rule}`, case: 'clean', kind: 'good', score: lg.rules[rule].score, ok: lg.rules[rule].count === 0 });
    const ig = await runInvariants({ table: join(JUDGE, 'stub', 'table.mjs') }), ib = await runInvariants({ table: join(JUDGE, 'stub', 'table-bad.mjs') });
    stage('stage:invariants', 'good-stub', 'good', ig.score, {}, ig.absolute_failed.length === 0);
    stage('stage:invariants', 'bad-stub', 'bad', ib.score, { max: 0.7 }, ['determinism', 'confinement', 'honesty'].every(id => ib.absolute_failed.includes(id)));
    for (const id of ['determinism', 'confinement', 'result-bytes', 'refusals-teach', 'honesty']) rows.push({ check: `invariant:${id}`, case: 'bad-stub', kind: 'bad', score: ib.rows.find(r => r.id === id).score, ok: !ib.rows.find(r => r.id === id).pass },
      { check: `invariant:${id}`, case: 'good-stub', kind: 'good', score: 1, ok: ig.rows.find(r => r.id === id).pass });
    stage('stage:taste', 'good-stub', 'good', (await runTaste({ table: join(JUDGE, 'stub', 'table.mjs') })).score, { min: 0.85 });
    stage('stage:taste', 'bad-stub', 'bad', (await runTaste({ table: join(JUDGE, 'stub', 'table-bad.mjs') })).score, {});
    // fs-judge19: one process and one timeout per file (3 s here, 120 s in thresholds.json); a hung suite scores 0 alone, and
    // beside the good tree costs its own tests only: 8 passing of 9 counted (the quick test it reported, as failed) = 0.8889
    const tree = name => join(JUDGE, 'fixtures', 'tests', name), [tGood, tBad, tHung, tMixed, tNone] = await Promise.all([[tree('good')], [tree('bad')], [tree('hung')], [tree('good'), tree('hung')], [tree('absent')]].map(p => testsScore(p, 8, { timeout: 3000 })));
    stage('stage:tests', 'good-tree', 'good', tGood.score, { score: 1 });
    stage('stage:tests', 'bad-tree', 'bad', tBad.score, { score: 0.25 });
    stage('stage:tests', 'hung-suite', 'bad', tHung.late.length === 1 ? tHung.score : null, { score: 0 });
    stage('stage:tests', 'hung-file-beside-a-good-tree', 'graded', tMixed.late.length === 1 && tMixed.pass === 8 ? tMixed.score : null, { score: 0.8889, tol: 1e-4 });
    stage('stage:tests', 'no-test-file', 'bad', tNone.score, { score: 0 });
    const task = readJson(join(JUDGE, 'ab', 'tasks.json')).tasks[0], good = readJson(join(JUDGE, 'fixtures', 'design', 'base', 'vault-good.json')), hand = applyOps(good, readJson(join(JUDGE, 'ab', 'synthetic-a', 'vault.ops.json')).ops);
    stage('stage:ab-scorer', 'connector-document', 'good', (await scoreRun(good, task, { data })).score, {});
    stage('stage:ab-scorer', 'hand-written-document', 'bad', (await scoreRun(hand, task, { data })).score, { max: 0.7 });
    stage('stage:ab-scorer', 'wrong-size-document', 'bad', (await scoreRun(applyOps(good, [{ op: 'mul', path: 'frame.members[*].start[0]', by: 2 }, { op: 'mul', path: 'frame.members[*].end[0]', by: 2 }, { op: 'mul', path: 'frame.members[*].mid[0]', by: 2 }]), task, { data })).task_fit, {});
    // the shell task: the connector's document against the hand-written one; every task with a reference job has its synthetic variant A
    const tasks = readJson(join(JUDGE, 'ab', 'tasks.json')).tasks, base = name => readJson(join(JUDGE, 'fixtures', 'design', 'base', name + '.json')), shellTask = tasks.find(t => t.id === 'shell'), shell = base('shell-good');
    stage('stage:ab-scorer', 'connector-document-shell', 'good', (await scoreRun(shell, shellTask, { data })).score, {});
    stage('stage:ab-scorer', 'hand-written-document-shell', 'bad', (await scoreRun(applyOps(shell, readJson(join(JUDGE, 'ab', 'synthetic-a', 'shell.ops.json')).ops), shellTask, { data })).score, { max: 0.7 });
    for (const t of tasks.filter(t => t.job)) { const seed = join(JUDGE, 'ab', 'synthetic-a', t.id + '.ops.json'), there = existsSync(seed) && /^SYNTHETIC/.test(readJson(seed).note ?? '');
      rows.push({ check: 'stage:ab-replay', case: `task ${t.id} has a synthetic variant A, marked synthetic`, kind: 'good', score: +there, ok: there }); }
    // the free task states heights above the ground (edges at 1 m, crown at about 3 m), so it is held to the highest point:
    // on edge beams (z from 1 to 3) and on posts (z from 0 to 3) it fits; a crown at 2.7 m is 10 % short (ramp from 0.05 to 0.2:
    // 2/3; blend 0.4 x 8/9 + 0.6 x 2/3 = 0.7556); a crown at 2.06 m is 31 % short (0.4 x 2/3 = 0.2667); an unknown target earns 0
    const { taskFit } = await import('./ab.mjs'), freeTask = tasks.find(t => t.id === 'free'), tent = (low, top) => ({ frame: { members: [{ start: [-3, -3, low], mid: [0, 0, top], end: [3, 3, 1] }] } });
    stage('stage:ab-task-fit', 'free-form-on-edge-beams', 'good', taskFit(tent(1, 3), freeTask.targets, thresholds.ab), { score: 1 });
    stage('stage:ab-task-fit', 'free-form-on-posts', 'good', taskFit(tent(0, 3), freeTask.targets, thresholds.ab), { score: 1 });
    stage('stage:ab-task-fit', 'crown-ten-percent-short', 'graded', taskFit(tent(1, 2.7), freeTask.targets, thresholds.ab), { score: 0.7556 });
    stage('stage:ab-task-fit', 'crown-at-two-metres', 'bad', taskFit(tent(1, 2.06), freeTask.targets, thresholds.ab), { score: 0.2667 });
    stage('stage:ab-task-fit', 'target-the-scorer-cannot-measure', 'bad', taskFit(tent(1, 3), { span_m: 6, height_ft: 10 }, thresholds.ab), { score: 0.2 });
    rows.push({ check: 'stage:ab-task-fit', case: 'every target of every task is one the scorer measures', kind: 'good', score: 1, ok: tasks.every(t => Object.keys(t.targets).every(k => ['span_m', 'length_m', 'rise_m', 'top_m'].includes(k))) });
    const params = await scoreParams({ table: join(JUDGE, 'stub', 'table.mjs') });
    rows.push({ check: 'stage:ab-params', case: 'two-parameter-sets', kind: 'good', score: params.a.total, ok: ['a', 'b'].includes(params.winner) && params.a.total > 0.9 && params.b.mass_kg > params.a.mass_kg });
  }
  // 8. pilot metrics (fs-judge37): the transcript reader's known-goods and seeded faults, on scripted transcripts
  rows.push(...(await import('./pilot/cases.mjs')).pilotCases());
  // fs-judge40: task-authoritative pilot scoring, real stdio captures and steering faults.
  rows.push(...await (await import('./fixtures/pilot/cases.mjs')).briefCases());
  const bad = rows.filter(r => r.kind === 'bad'), good = rows.filter(r => r.kind === 'good'), graded = rows.filter(r => r.kind === 'graded');
  const quarantined = [...new Set(rows.filter(r => !r.ok && !r.check.includes(':')).map(r => r.check))];
  const intact = sentinels.every(s => s.ok) && oracles.every(o => o.ok);
  return { intact, kill_rate: bad.length ? bad.filter(r => r.ok).length / bad.length : 0, killed: bad.filter(r => r.ok).length, seeded: bad.length, good_ok: good.filter(r => r.ok).length, good: good.length,
    graded_ok: graded.filter(r => r.ok).length, graded: graded.length, checks: checks.length, findings, quarantined, sentinels, oracles, rows, mutants, absurd: rejected,
    fingerprint: [...sentinels.map(s => +s.ok), ...oracles.map(o => +o.ok), ...rows.map(r => +r.ok)].join('') };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), out = await selftest({ fast: argv.includes('--fast') });
  if (argv.includes('--json')) console.log(JSON.stringify(out));
  else {
    for (const s of out.sentinels.filter(s => !s.ok)) console.log(`SENTINEL FAILED ${s.id}`);
    for (const o of out.oracles.filter(o => !o.ok)) console.log(`ORACLE DISAGREES ${o.id}: ${o.note}`);
    for (const r of out.rows) if (argv.includes('--verbose') || !r.ok) console.log(`${r.ok ? 'ok  ' : 'MISS'} ${r.kind.padEnd(6)} ${String(r.score).padEnd(7)} ${r.check} / ${r.case}`);
    for (const f of out.findings) console.log(`finding ${f}`);
    const ways = n => out.oracles.filter(o => o.ok && o.ways === n).length;
    console.log(`selftest: instrument ${out.intact ? 'intact' : 'FAULT'}; sentinels ${out.sentinels.filter(s => s.ok).length}/${out.sentinels.length}; oracles ${out.oracles.filter(o => o.ok).length}/${out.oracles.length} agree (${ways(3)} three-way, ${ways(2)} two-way, ${ways(0)} refusal)`);
    console.log(`selftest: kill rate ${out.killed}/${out.seeded} = ${out.kill_rate.toFixed(3)}; known-good ${out.good_ok}/${out.good}; graded ${out.graded_ok}/${out.graded}; ${out.checks} design checks; findings ${out.findings.length}; quarantined ${out.quarantined.join(', ') || 'none'}${out.mutants.of ? `; product mutants rejected ${out.mutants.rejected}/${out.mutants.of}` : ''}; absurd designs rejected ${out.absurd.rejected}/${out.absurd.of}`);
  }
  process.exitCode = out.intact ? 0 : 3;
}
