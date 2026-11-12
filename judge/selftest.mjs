#!/usr/bin/env node
// selftest.mjs: the judge tests itself before anyone trusts a score from it.
//   1. sentinels   the score arithmetic, the check runner, the case editor and the mutator give known answers on canned inputs,
//                  and the fixture machinery reports a check that always returns 1 as failing its bad case
//   2. oracles     every oracle agrees three ways: literal (worked outside this code), closed form, numeric method
//   3. fixtures    every check scores its known-good cases high and its seeded faults low; the share of seeded faults
//                  scored low is the KILL RATE. A check with no good case or no bad case is a finding and counts as a miss.
//   4. whole suite known designs land on the expected side of the bar under each fabrication profile
//   5. stage tools lint, invariants, taste, oracle-agreement, tests and the A/B scorer each separate a good stub from a bad one
//   6. measures    the judge's own measuring functions give hand-worked answers on direct calls (fixtures/measure.cases.json)
// A fixture case may also pin `score` (hand-worked, within `tol`; the runner rounds to four places), `evidence` (figures the
// check must report) and `fix` (a pattern the advice must match). A case pinned at exactly 1 must carry no advice.
// Usage: node selftest.mjs [--json] [--fast] [--verbose]   (--fast: parts 1-4 without the numeric oracle route; used by mutate.mjs)
// Exit:  0 the instrument is intact (sentinels and oracles hold); the kill rate is printed and is a score, not a gate.
//        3 instrument fault: a sentinel failed or an oracle disagrees with itself. No score from this judge can be used.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JUDGE, aggregate, blend, loadChecks, loadContext, median, profileIds, ramp, readJson, round, runCheck, textRow } from './lib/api.mjs';
import { arc3, memberGeom, panelCorners, panelGeom, pointSegDist, profileSegments, sagitta, surfaceArea, surfaceDist } from './lib/geom.mjs';
import { sectionProps } from './lib/section.mjs';
import { deviationOf, readSurface } from './lib/surface.mjs';
import { applyOps } from './lib/cases.mjs';
import { oracleAgreement, verifyOracles } from './lib/oracles.mjs';
import { scoreDesign } from './lib/score.mjs';
import { mutantsOf } from './mutate.mjs';

const near = (a, b) => Math.abs(a - b) < 1e-9, data = join(JUDGE, 'fixtures', 'data');
const ctxOf = profile => loadContext({ data, profile: profile ?? 'conventional-2026' });
const docOf = c => applyOps(readJson(join(JUDGE, 'fixtures', 'design', 'base', c.base + '.json')), c.ops);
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
  deviation: (s, p) => deviationOf(s, p, readSurface(s)), section: sectionProps, median, round, blend: list => blend(list), profileIds: () => profileIds(data) };
function measure(c, tol) {
  let out; try { out = MEASURES[c.fn](...c.args); } catch (error) { return c.expect?.throws !== undefined && new RegExp(c.expect.throws).test(error.message); }
  return c.expect?.throws === undefined && matches(out, c.expect, c.tol ?? tol);
}
const throwsAsync = async f => { try { await f(); return false; } catch { return true; } };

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
  sentinel('aggregate-ratchet', near(aggregate(canned, { accept: 0.7, ratchet: { enabled: true, slack: 0.03, max_bar: 0.92 } }, 0.9).bar, 0.87) && near(aggregate(canned, { accept: 0.7, ratchet: { enabled: true, slack: 0.03, max_bar: 0.92 } }, 0.99).bar, 0.92));
  sentinel('aggregate-quarantine', near(aggregate(canned, { accept: 0.7 }, null, ['a']).total, 0));
  const ctx = ctxOf(), fake = (id, run) => ({ id, run });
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
  // 2. oracles
  const oracles = verifyOracles({ withNumeric: !fast });
  // 3. fixtures, per design check
  const checks = await loadChecks(join(JUDGE, 'checks', 'design'));
  for (const check of checks) {
    const file = join(JUDGE, 'fixtures', 'design', check.id + '.cases.json'), cases = existsSync(file) ? readJson(file) : [];
    for (const kind of ['good', 'bad']) if (!cases.some(c => c.kind === kind)) { findings.push(`${check.id}: no known-${kind} fixture`); rows.push({ check: check.id, case: `(no ${kind} fixture)`, kind, score: null, ok: false }); }
    for (const c of cases) { let score = null, r; try { r = await runCheck(check, docOf(c), ctxOf(c.profile)); score = r.status === 'ok' ? r.score : null; } catch { /* a case that cannot be built counts as a miss */ }   // a check that errors on a seeded fault has not judged it: a miss
      rows.push({ check: check.id, case: c.id, kind: c.kind, score, ok: judge(c, score, defaults, r) }); }
  }
  // 4. whole suite, per profile
  for (const c of readJson(join(JUDGE, 'fixtures', 'design', '_suite.cases.json'))) { const total = (await scoreDesign(docOf(c), ctxOf(c.profile))).total; rows.push({ check: 'suite:design', case: c.id, kind: c.kind, score: total, ok: judge(c, total, defaults) }); }
  // oracle-agreement belongs to stage tools but is cheap and exercises oracles.mjs, so it runs in fast mode too
  const stage = (check, name, kind, score, expect, extra = true) => rows.push({ check, case: name, kind, score: score === null ? null : +score.toFixed(4), ok: judge({ kind, ...expect }, score, defaults) && extra });
  stage('stage:oracle-agreement', 'good-stub', 'good', oracleAgreement((await import('./stub/probe.mjs')).probes).score, {});
  stage('stage:oracle-agreement', 'bad-stub', 'bad', oracleAgreement((await import('./stub/probe-bad.mjs')).probes).score, { max: 0.6 });
  // 6. measures: direct calls with hand-worked answers; each row counts with the known-good cases
  const mc = readJson(join(JUDGE, 'fixtures', 'measure.cases.json'));
  for (const c of mc.cases) rows.push({ check: 'measure:' + c.fn, case: c.id, kind: 'good', score: null, ok: measure(c, mc.tolerance) });
  sentinel('measure-machinery', !measure({ fn: 'sagitta', args: [5, 6], expect: 1.001 }, 1e-9) && !measure({ fn: 'sagitta', args: [5, 6], expect: { throws: '.' } }, 1e-9) && !measure({ fn: 'section', args: [{ family: 'TEE' }], expect: 1 }, 1e-9) && !measure({ fn: 'section', args: [{ family: 'TEE' }], expect: { throws: 'no such text' } }, 1e-9));
  // 5. the other stage tools
  if (!fast) {
    const { runLint } = await import('./lint.mjs'), { runInvariants } = await import('./invariants.mjs'), { runTaste } = await import('./taste-rubric.mjs'), { scoreRun, scoreParams } = await import('./ab.mjs'), { testsScore } = await import('./checks/stage/tests.mjs');
    const lg = await runLint({ root: join(JUDGE, 'fixtures', 'lint', 'good'), walk: true }), lb = await runLint({ root: join(JUDGE, 'fixtures', 'lint', 'bad'), walk: true });
    stage('stage:lint', 'good-tree', 'good', lg.score, {}); stage('stage:lint', 'bad-tree', 'bad', lb.score, { max: 0.2 });
    for (const [rule, r] of Object.entries(lb.rules)) rows.push({ check: `lint:${rule}`, case: 'planted', kind: 'bad', score: r.score, ok: r.count > 0 }, { check: `lint:${rule}`, case: 'clean', kind: 'good', score: lg.rules[rule].score, ok: lg.rules[rule].count === 0 });
    const ig = await runInvariants({ table: join(JUDGE, 'stub', 'table.mjs') }), ib = await runInvariants({ table: join(JUDGE, 'stub', 'table-bad.mjs') });
    stage('stage:invariants', 'good-stub', 'good', ig.score, {}, ig.absolute_failed.length === 0);
    stage('stage:invariants', 'bad-stub', 'bad', ib.score, { max: 0.7 }, ['determinism', 'confinement', 'honesty'].every(id => ib.absolute_failed.includes(id)));
    for (const id of ['determinism', 'confinement', 'result-bytes', 'refusals-teach', 'honesty']) rows.push({ check: `invariant:${id}`, case: 'bad-stub', kind: 'bad', score: ib.rows.find(r => r.id === id).score, ok: !ib.rows.find(r => r.id === id).pass },
      { check: `invariant:${id}`, case: 'good-stub', kind: 'good', score: 1, ok: ig.rows.find(r => r.id === id).pass });
    stage('stage:taste', 'good-stub', 'good', (await runTaste({ table: join(JUDGE, 'stub', 'table.mjs') })).score, { min: 0.85 });
    stage('stage:taste', 'bad-stub', 'bad', (await runTaste({ table: join(JUDGE, 'stub', 'table-bad.mjs') })).score, {});
    stage('stage:tests', 'good-tree', 'good', testsScore([join(JUDGE, 'fixtures', 'tests', 'good')], 8).score, {});
    stage('stage:tests', 'bad-tree', 'bad', testsScore([join(JUDGE, 'fixtures', 'tests', 'bad')], 8).score, {});
    const task = readJson(join(JUDGE, 'ab', 'tasks.json')).tasks[0], good = readJson(join(JUDGE, 'fixtures', 'design', 'base', 'vault-good.json')), hand = applyOps(good, readJson(join(JUDGE, 'ab', 'synthetic-a', 'vault.ops.json')).ops);
    stage('stage:ab-scorer', 'connector-document', 'good', (await scoreRun(good, task, { data })).score, {});
    stage('stage:ab-scorer', 'hand-written-document', 'bad', (await scoreRun(hand, task, { data })).score, { max: 0.7 });
    stage('stage:ab-scorer', 'wrong-size-document', 'bad', (await scoreRun(applyOps(good, [{ op: 'mul', path: 'frame.members[*].start[0]', by: 2 }, { op: 'mul', path: 'frame.members[*].end[0]', by: 2 }, { op: 'mul', path: 'frame.members[*].mid[0]', by: 2 }]), task, { data })).task_fit, {});
    const params = await scoreParams({ table: join(JUDGE, 'stub', 'table.mjs') });
    rows.push({ check: 'stage:ab-params', case: 'two-parameter-sets', kind: 'good', score: params.a.total, ok: ['a', 'b'].includes(params.winner) && params.a.total > 0.9 && params.b.mass_kg > params.a.mass_kg });
  }
  const bad = rows.filter(r => r.kind === 'bad'), good = rows.filter(r => r.kind === 'good'), graded = rows.filter(r => r.kind === 'graded');
  const quarantined = [...new Set(rows.filter(r => !r.ok && !r.check.includes(':')).map(r => r.check))];
  const intact = sentinels.every(s => s.ok) && oracles.every(o => o.ok);
  return { intact, kill_rate: bad.length ? bad.filter(r => r.ok).length / bad.length : 0, killed: bad.filter(r => r.ok).length, seeded: bad.length, good_ok: good.filter(r => r.ok).length, good: good.length,
    graded_ok: graded.filter(r => r.ok).length, graded: graded.length, checks: checks.length, findings, quarantined, sentinels, oracles, rows,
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
    console.log(`selftest: instrument ${out.intact ? 'intact' : 'FAULT'}; sentinels ${out.sentinels.filter(s => s.ok).length}/${out.sentinels.length}; oracles ${out.oracles.filter(o => o.ok).length}/${out.oracles.length} agree (${ways(3)} three-way, ${ways(2)} two-way)`);
    console.log(`selftest: kill rate ${out.killed}/${out.seeded} = ${out.kill_rate.toFixed(3)}; known-good ${out.good_ok}/${out.good}; graded ${out.graded_ok}/${out.graded}; ${out.checks} design checks; findings ${out.findings.length}; quarantined ${out.quarantined.join(', ') || 'none'}`);
  }
  process.exit(out.intact ? 0 : 3);
}
