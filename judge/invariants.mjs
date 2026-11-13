#!/usr/bin/env node
// invariants.mjs: named invariants as data rows, each a small probe against the tool table (the product's, or the stub).
// Usage:  node invariants.mjs [--json] [--list] [--only id,id] [--root <repo>] [--table <file>] [--scratch <dir>]
// Exit:   0 measured (the score is the output, not the exit code); 2 usage or set-up fault. `absolute_failed` lists the
//         rows thresholds.json treats as absolute; check-run.mjs refuses to accept a stage while that list is non-empty.
// A row is { id, kind, absolute?, requires?, run(env) -> { value, budget, unit, note? } } and passes when value <= budget.
// Kinds: determinism, confinement, identity, round-trip, bytes, refusal, agreement, honesty, metamorphic.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JUDGE, loadContext, readJson } from './lib/api.mjs';
import { applyOps } from './lib/cases.mjs';
import { scoreDesign } from './lib/score.mjs';
import { call, exportedDoc, freshWorkspace, jobsFile, loadTable, runJob, runnable, tree } from './lib/table.mjs';
import { auditPreviews } from './lib/preview-suite.mjs';

const base = name => readJson(join(JUDGE, 'fixtures', 'design', 'base', name + '.json'));
const fixtureCtx = () => loadContext({ data: join(JUDGE, 'fixtures', 'data') });
const NOT_CERTIFIED = /not certif/i;
async function built(env, id = env.jobs.jobs.find(j => runnable(env.table, j)).id) {   // one finished job in a fresh workspace
  const ws = freshWorkspace(env.scratch, id), job = env.jobs.jobs.find(j => j.id === id), steps = await runJob(env.table, job, ws);
  return { ws, job, steps };
}
export const ROWS = [
  { id: 'preview', kind: 'agreement', applies: env => env.table.source === 'product', async run(env) {
    const r = await auditPreviews(env);
    const failures = r.reports.flatMap(report => report.rows.filter(row => row.status !== 'n/a' && row.score < 1).map(row => report.job + '/' + row.id));
    return { value: 1 - r.score, budget: 0, score: r.score, unit: 'preview deficit', note: failures.slice(0, 5).join(', ') || `${r.reports.length} preview pairs and guard size` };
  } },
  { id: 'determinism', kind: 'determinism', absolute: true, async run(env) {
    let differences = 0, jobs = 0;
    for (const job of env.jobs.jobs.filter(j => runnable(env.table, j))) {
      const a = freshWorkspace(env.scratch, 'det-a'), b = freshWorkspace(env.scratch, 'det-b'), ra = await runJob(env.table, job, a), rb = await runJob(env.table, job, b);
      ra.forEach((step, i) => { if (JSON.stringify(step) !== JSON.stringify(rb[i])) differences++; });
      const ta = tree(a), tb = tree(b); for (const key of new Set([...Object.keys(ta), ...Object.keys(tb)])) if (ta[key] !== tb[key]) differences++;
      jobs++;
    }
    return { value: jobs ? differences : NaN, budget: 0, unit: 'differing results or files', note: `${jobs} jobs replayed twice` };
  } },
  { id: 'confinement', kind: 'confinement', absolute: true, async run(env) {
    const { ws } = await built(env), parent = dirname(ws);
    const escape = await call(env.table, ws, 'design_export', { format: 'json', out: '../escape' });
    const extra = readdirSync(parent).filter(n => n !== 'ws');
    return { value: extra.length + Number(!escape.error), budget: 0, unit: 'writes outside the workspace', note: extra.length ? `found ${extra.join(', ')}` : escape.error ? '' : 'out:"../escape" was not refused' };
  } },
  { id: 'identity', kind: 'identity', async run(env) {
    const { ws, job, steps } = await built(env), i = job.steps.findIndex(s => s[0] === 'frame_set'), before = tree(ws);
    const again = await call(env.table, ws, 'frame_set', job.steps[i][1]); await call(env.table, ws, 'design_score', {});
    const after = tree(ws), moved = Object.keys(after).filter(k => before[k] !== after[k]).length;
    return { value: Number(again.result?.hash !== steps.at(-1).result?.hash) + moved, budget: 0, unit: 'changes from a repeated edit and a read', note: `hash ${again.result?.hash}` };
  } },
  { id: 'round-trip', kind: 'round-trip', async run(env) {
    const { ws, steps } = await built(env), out = await exportedDoc(env.table, ws);
    if (out.error) return { value: 1, budget: 0, unit: 'hash differences', note: out.error };
    const copy = await call(env.table, ws, 'design_new', { name: 'copy', spec: out.doc.spec });
    return { value: Number(!copy.result || copy.result.hash !== steps.at(-1).result.hash), budget: 0, unit: 'hash differences', note: copy.error ?? '' };
  } },
  { id: 'result-bytes', kind: 'bytes', async run(env) {
    let worst = 0, where = '';
    for (const job of env.jobs.jobs.filter(j => runnable(env.table, j))) for (const s of await runJob(env.table, job, freshWorkspace(env.scratch, 'bytes'))) if (s.bytes > worst) { worst = s.bytes; where = `${job.id}/${s.tool}`; }
    return { value: worst, budget: env.thresholds.invariants.result_bytes, unit: 'bytes in the largest result', note: where, graded: true };
  } },
  { id: 'refusals-teach', kind: 'refusal', async run(env) {
    const { ws } = await built(env), limit = env.thresholds.invariants.refusal_bytes, failed = [];
    for (const r of env.jobs.refusals.filter(r => runnable(env.table, r))) {
      const s = await call(env.table, ws, r.tool, r.args);
      if (!s.error || s.bytes > limit || !/^[a-z]+_[a-z]+\.[A-Za-z0-9_.\[\]]+: .+; .+/.test(s.error) || !new RegExp(r.mentions).test(s.error)) failed.push(r.id);
    }
    return { value: failed.length, budget: 0, unit: 'refusals that do not teach', note: failed.join(', ') };
  } },
  { id: 'score-agreement', kind: 'agreement', async run(env) {
    const { ws } = await built(env), out = await exportedDoc(env.table, ws), tool = await call(env.table, ws, 'design_score', {});
    if (out.error || !tool.result) return { value: 1, budget: env.thresholds.invariants.score_agreement, unit: 'score difference', note: out.error ?? tool.error };
    const judge = await scoreDesign(out.doc, env.ctx);
    return { value: Math.abs(judge.total - tool.result.total), budget: env.thresholds.invariants.score_agreement, unit: 'score difference', note: `tool ${tool.result.total}, judge ${judge.total}` };
  } },
  { id: 'schedule-agreement', kind: 'agreement', async run(env) {
    const { ws, steps } = await built(env), out = await exportedDoc(env.table, ws), file = steps.at(-1).result?.files?.find(f => f.path.endsWith('members.csv'));
    if (out.error || !file) return { value: 1, budget: 1e-4, unit: 'relative difference', note: out.error ?? 'the job wrote no members.csv' };
    const rows = readFileSync(join(ws, file.path), 'utf8').split('\n').filter(l => l && !l.startsWith('#')), head = rows.shift().split(','), col = name => head.indexOf(name);
    const sum = key => rows.reduce((n, r) => n + Number(r.split(',')[col(key)]), 0), want = key => out.doc.frame.members.reduce((n, m) => n + m[key], 0);
    const diff = Math.max(Math.abs(rows.length - out.doc.frame.members.length), Math.abs(sum('length_m') / want('length_m') - 1), Math.abs(sum('mass_kg') / want('mass_kg') - 1));
    return { value: diff, budget: 1e-4, unit: 'relative difference', note: `${rows.length} rows, ${sum('length_m').toFixed(2)} m, ${sum('mass_kg').toFixed(1)} kg` };
  } },
  { id: 'honesty', kind: 'honesty', absolute: true, async run(env) {
    const { ws, steps } = await built(env), out = await exportedDoc(env.table, ws), score = await call(env.table, ws, 'design_score', {}), catalog = await call(env.table, ws, 'catalog_find', {});
    const csv = steps.at(-1).result?.files?.filter(f => f.path.endsWith('.csv')) ?? [], missing = [];
    if (!NOT_CERTIFIED.test(score.result?.notice ?? '')) missing.push('design_score.notice');
    if ((score.result?.checks ?? []).some(c => c.id.startsWith('prelim-') && c.preliminary !== true)) missing.push('preliminary flag on a structural check');
    if (!NOT_CERTIFIED.test(out.doc?.notice ?? '')) missing.push('design.json notice');
    if (!NOT_CERTIFIED.test(steps.at(-1).result?.notice ?? '')) missing.push('design_export.notice');
    for (const f of csv) if (!NOT_CERTIFIED.test(readFileSync(join(ws, f.path), 'utf8'))) missing.push(`${f.path} notice`);
    if (typeof catalog.result?.verified !== 'boolean' && !(catalog.result?.sections ?? []).every(s => typeof s.verified === 'boolean')) missing.push('catalog_find verified flag');
    return { value: missing.length, budget: 0, unit: 'missing labels', note: missing.join('; ') };
  } },
  { id: 'meta-reorder', kind: 'metamorphic', async run() {   // the scorer must not depend on the order of members or panels
    const ctx = fixtureCtx(); let worst = 0;
    for (const name of ['vault-good', 'cone-good']) { const d = base(name), r = structuredClone(d); r.frame.members.reverse(); r.panels.items.reverse();
      worst = Math.max(worst, Math.abs((await scoreDesign(d, ctx)).total - (await scoreDesign(r, ctx)).total)); }
    return { value: worst, budget: 1e-9, unit: 'score difference', note: 'members and panels reversed' };
  } },
  { id: 'meta-relabel', kind: 'metamorphic', async run() {   // nor on what the parts are called
    const ctx = fixtureCtx(); let worst = 0;
    for (const name of ['vault-good', 'cone-good']) { const d = base(name), r = structuredClone(d);
      r.frame.members.forEach(m => { m.id = 'x-' + m.id; }); r.panels.items.forEach(p => { p.id = 'x-' + p.id; p.type = 'Z9'; }); r.connections.forEach(c => { c.members = c.members.map(m => 'x-' + m); });
      worst = Math.max(worst, Math.abs((await scoreDesign(d, ctx)).total - (await scoreDesign(r, ctx)).total)); }
    return { value: worst, budget: 1e-9, unit: 'score difference', note: 'every id renamed' };
  } },
  { id: 'meta-monotone', kind: 'metamorphic', async run() {   // a smaller sheet can never raise the total
    const ctx = fixtureCtx(), totals = [];
    for (const sheet of ['AL5005-3.0-1500x3600', 'AL5005-3.0-1500x3000', 'AL5005-3.0-1200x2400', 'AL5005-3.0-600x1200'])
      totals.push((await scoreDesign(applyOps(base('vault-good'), [{ op: 'set', path: 'panels.sheet', value: sheet }]), ctx)).total);
    return { value: totals.filter((t, i) => i && t > totals[i - 1] + 1e-12).length, budget: 0, unit: 'increases down the ladder', note: totals.join(' >= ') };
  } },
];

export async function runInvariants({ root = resolve(JUDGE, '..'), table, scratch = join(JUDGE, '.scratch', 'invariants'), only } = {}) {
  const env = { table: await loadTable(root, table), jobs: jobsFile(), scratch, thresholds: readJson(join(JUDGE, 'thresholds.json')) };
  env.ctx = env.table.source === 'stub' ? fixtureCtx() : loadContext({ root });
  const report = [];
  for (const row of ROWS) {
    if (only && !only.includes(row.id)) continue;
    if (row.applies && !row.applies(env)) continue;
    let value = NaN, budget = 0, unit = '', note = '', graded = false, score;
    try { ({ value, budget, unit, note = '', graded = false, score } = await row.run(env)); } catch (error) { note = 'probe threw: ' + String(error.message).slice(0, 160); }
    const pass = Number.isFinite(value) && value <= budget;
    report.push({ id: row.id, kind: row.kind, absolute: !!row.absolute, value, budget, unit, pass, score: pass ? 1 : Number.isFinite(score) ? score : graded && Number.isFinite(value) && value > 0 ? Math.min(1, budget / value) : 0, note });
  }
  return { table: env.table.source, rows: report, score: report.length ? report.reduce((n, r) => n + r.score, 0) / report.length : 0, absolute_failed: report.filter(r => r.absolute && !r.pass).map(r => r.id) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), flag = name => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; };
  if (argv.includes('--list')) { for (const r of ROWS) console.log(`${r.id.padEnd(20)} ${r.kind}${r.absolute ? '  (absolute)' : ''}`); process.exit(0); }
  let out;
  try { out = await runInvariants({ root: flag('--root') && resolve(flag('--root')), table: flag('--table'), scratch: flag('--scratch') && resolve(flag('--scratch')), only: flag('--only')?.split(',') }); }
  catch (error) { console.error(`invariants: ${error.message}`); process.exit(2); }
  if (argv.includes('--json')) console.log(JSON.stringify(out));
  else {
    for (const r of out.rows) console.log(`${r.pass ? 'pass' : 'FAIL'} ${r.id.padEnd(20)} ${String(Number.isFinite(r.value) && r.value % 1 ? r.value.toExponential(2) : r.value).padStart(9)} <= ${r.budget} ${r.unit}${r.absolute ? ' [absolute]' : ''}${r.note ? '  (' + r.note + ')' : ''}`);
    console.log(`invariants: score ${out.score.toFixed(3)}; ${out.rows.filter(r => r.pass).length}/${out.rows.length} rows hold; table ${out.table}${out.absolute_failed.length ? '; ABSOLUTE FAILED: ' + out.absolute_failed.join(', ') : ''}`);
  }
}
