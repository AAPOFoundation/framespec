#!/usr/bin/env node
// ab.mjs: the A/B harness. It scores recorded outputs; it never calls a model.
//   node ab.mjs score [--task id] [--json]      external A/B over ab/recorded/<task>/<variant>/<run>/{design.json, meta.json}
//   node ab.mjs params [--json]                 internal A/B: jobs.json ab_params sets a and b through the tool table, same scorer
//   node ab.mjs replay [--task id]              writes variant B from a scripted replay of the task's reference job, and the
//                                               synthetic variant A of ab/synthetic-a/<task>.ops.json; both are marked synthetic
//   node ab.mjs record --task id --variant A|B --run name --design file --calls n --bytes n --wall-ms n [--model name]
//                                               files one live run (orchestrator, after the pilot)
// Options: --root <repo> --table <file> --dir <recorded folder> --scratch <dir>
// Per run: buildability = design-suite total under the task's profile; task_fit = how closely the frame's extents match the
// task's span, rise and length (measured from member points, not from claims); score = weighted sum (thresholds.json `ab`).
// Per variant: medians. Decision: the higher median score by at least `margin`; inside the margin, fewer calls, then fewer bytes.
// Exit: 0 measured; 2 usage or set-up fault.
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JUDGE, blend, dataDirOf, loadContext, median, ramp, readJson, round } from './lib/api.mjs';
import { applyOps } from './lib/cases.mjs';
import { scoreDesign, scoreProfiles } from './lib/score.mjs';
import { exportedDoc, freshWorkspace, jobsFile, loadTable, runJob, runnable } from './lib/table.mjs';

const cfg = () => readJson(join(JUDGE, 'thresholds.json')), tasks = () => readJson(join(JUDGE, 'ab', 'tasks.json')).tasks;
export function taskFit(doc, targets, ab) {
  const pts = (doc.frame?.members ?? []).flatMap(m => [m.start, m.end, m.mid, ...(m.path ?? [])]).filter(p => Array.isArray(p) && p.length === 3);
  if (!pts.length) return 0;
  const extent = k => Math.max(...pts.map(p => p[k])) - Math.min(...pts.map(p => p[k])), got = { span_m: extent(0), length_m: extent(1), rise_m: extent(2), top_m: Math.max(...pts.map(p => p[2])) };
  const parts = Object.entries(targets).map(([k, want]) => (k in got ? ramp(Math.abs(got[k] - want) / want, ab.fit_bad_error, ab.fit_good_error) : 0));   // a target the scorer cannot measure earns nothing
  return blend(parts, cfg().aggregation);   // one dimension badly off is a miss of the brief, so the minimum carries weight
}
export async function scoreRun(doc, task, { data }) {
  const t = cfg(), r = await scoreDesign(doc, loadContext({ data, profile: task.profile })), fit = taskFit(doc, task.targets, t.ab);
  return { buildability: r.total, limited_by: r.limited_by, task_fit: round(fit), score: round(t.ab.weights.buildability * r.total + t.ab.weights.task_fit * fit), profiles: (await scoreProfiles(doc, { data })).profiles };
}
export async function scoreRecorded({ dir = join(JUDGE, 'ab', 'recorded'), data = join(JUDGE, 'fixtures', 'data'), only } = {}) {
  const t = cfg(), out = [];
  for (const task of tasks()) {
    if (only && task.id !== only) continue;
    const variants = {};
    for (const v of ['A', 'B']) { const folder = join(dir, task.id, v), runs = [];
      for (const run of existsSync(folder) ? readdirSync(folder).sort() : []) { if (!existsSync(join(folder, run, 'design.json'))) continue;
        const meta = readJson(join(folder, run, 'meta.json')); let s; try { s = await scoreRun(readJson(join(folder, run, 'design.json')), task, { data }); } catch (error) { s = { buildability: 0, task_fit: 0, score: 0, error: error.message.slice(0, 120) }; }
        runs.push({ run, ...s, calls: meta.calls, output_bytes: meta.output_bytes, wall_ms: meta.wall_ms, synthetic: !!meta.synthetic }); }
      if (runs.length) variants[v] = { runs: runs.length, synthetic: runs.some(r => r.synthetic), score: median(runs.map(r => r.score)), buildability: median(runs.map(r => r.buildability)), task_fit: median(runs.map(r => r.task_fit)),
        calls: median(runs.map(r => r.calls)), output_bytes: median(runs.map(r => r.output_bytes)), wall_ms: median(runs.map(r => r.wall_ms)), detail: runs }; }
    const { A, B } = variants; let winner = null, reason = 'one variant has no recorded run';
    if (A && B) { const delta = B.score - A.score;
      if (Math.abs(delta) >= t.ab.margin) { winner = delta > 0 ? 'B' : 'A'; reason = `score ${delta > 0 ? '+' : ''}${round(delta)} for B, margin ${t.ab.margin}`; }
      else if (A.calls !== B.calls) { winner = B.calls < A.calls ? 'B' : 'A'; reason = 'scores within the margin; fewer calls'; }
      else { winner = B.output_bytes <= A.output_bytes ? 'B' : 'A'; reason = 'scores within the margin, equal calls; fewer bytes'; } }
    out.push({ task: task.id, profile: task.profile, variants, delta: A && B ? round(B.score - A.score) : null, winner, reason });
  }
  return out;
}
export async function scoreParams({ root = resolve(JUDGE, '..'), table, scratch = join(JUDGE, '.scratch', 'ab') } = {}) {
  const t = await loadTable(root, table), jobs = jobsFile(), set = jobs.ab_params, job = jobs.jobs.find(j => j.id === set.job), data = t.source === 'stub' ? join(JUDGE, 'fixtures', 'data') : dataDirOf(root), out = {};
  for (const v of ['a', 'b']) { const ws = freshWorkspace(scratch, 'params-' + v), steps = await runJob(t, job, ws, set[v]), got = await exportedDoc(t, ws);
    if (got.error) { out[v] = { error: got.error }; continue; }
    const r = await scoreDesign(got.doc, loadContext({ data })); const p = await scoreProfiles(got.doc, { data });
    out[v] = { args: set[v], total: r.total, limited_by: r.limited_by, drivers: p.drivers, mass_kg: +got.doc.frame.members.reduce((n, m) => n + (m.mass_kg ?? 0), 0).toFixed(1),
      calls: steps.length, lower: r.rows.filter(x => x.status === 'ok' && x.weight > 0 && x.score < 1).map(x => `${x.id}=${x.score}`) }; }
  const d = (out.b.total ?? 0) - (out.a.total ?? 0), m = cfg().ab.params_margin;   // the suite has no economy check yet, so inside the margin the lighter frame wins
  return { job: set.job, table: t.source, ...out, delta: round(d), winner: Math.abs(d) < m ? (out.b.mass_kg < out.a.mass_kg ? 'b' : 'a') : d > 0 ? 'b' : 'a', reason: Math.abs(d) < m ? `totals within ${m}; less steel` : 'higher total' };
}
async function replay({ root = resolve(JUDGE, '..'), table, dir = join(JUDGE, 'ab', 'recorded'), scratch = join(JUDGE, '.scratch', 'ab'), only }) {
  const t = await loadTable(root, table), jobs = jobsFile(), wrote = [];
  for (const task of tasks()) { const job = jobs.jobs.find(j => j.id === task.job); if ((only && task.id !== only) || !job || !runnable(t, job)) continue;
    const ws = freshWorkspace(scratch, 'replay-' + task.id), started = performance.now(), steps = await runJob(t, job, ws), got = await exportedDoc(t, ws); if (got.error) throw Error(`${task.id}: ${got.error}`);
    const put = (variant, doc, meta) => { const folder = join(dir, task.id, variant, 'synthetic-1'); mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'design.json'), JSON.stringify(doc)); writeFileSync(join(folder, 'meta.json'), JSON.stringify({ synthetic: true, ...meta }, null, 1) + '\n'); wrote.push(`${task.id}/${variant}`); };
    put('B', got.doc, { note: `scripted replay of reference job ${job.id} through the ${t.source} table; not a model run`, calls: steps.length, output_bytes: steps.reduce((n, s) => n + s.bytes, 0), wall_ms: Math.round(performance.now() - started) });
    const seed = join(JUDGE, 'ab', 'synthetic-a', task.id + '.ops.json');
    if (existsSync(seed)) { const a = readJson(seed); put('A', applyOps(got.doc, a.ops), { note: a.note, ...a.meta }); }
  }
  return wrote;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), cmd = argv[0], flag = name => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; }, json = argv.includes('--json');
  const common = { root: flag('--root') && resolve(flag('--root')), table: flag('--table'), scratch: flag('--scratch') && resolve(flag('--scratch')), dir: flag('--dir') && resolve(flag('--dir')), only: flag('--task') };
  for (const k of Object.keys(common)) if (common[k] === undefined) delete common[k];
  try {
    if (cmd === 'score') { const out = await scoreRecorded(common); if (json) console.log(JSON.stringify(out));
      else for (const r of out) { for (const [v, s] of Object.entries(r.variants)) console.log(`${r.task} ${v}: score ${s.score} (buildability ${s.buildability}, task fit ${s.task_fit}), ${s.calls} calls, ${s.output_bytes} bytes, ${s.wall_ms} ms, ${s.runs} run(s)${s.synthetic ? ' [synthetic]' : ''}`);
        console.log(`ab ${r.task} (${r.profile}): ${r.winner ? 'winner ' + r.winner : 'no decision'}; ${r.reason}`); } }
    else if (cmd === 'params') { const out = await scoreParams(common); if (json) console.log(JSON.stringify(out));
      else { for (const v of ['a', 'b']) console.log(`${v}: total ${out[v].total}, ${out[v].drivers.members} members (${out[v].drivers.unique_members} types), ${out[v].drivers.panels} panels (${out[v].drivers.unique_panels} types), ${out[v].mass_kg} kg steel; below 1: ${out[v].lower.join(' ') || 'none'}`);
        console.log(`ab params ${out.job}: winner ${out.winner}; ${out.reason}; delta ${out.delta}; table ${out.table}`); } }
    else if (cmd === 'replay') console.log(`ab replay: wrote ${(await replay(common)).join(', ') || 'nothing'}`);
    else if (cmd === 'record') { const need = k => flag(k) ?? (console.error(`ab record: ${k} is required`), process.exit(2));
      const folder = join(common.dir ?? join(JUDGE, 'ab', 'recorded'), need('--task'), need('--variant'), need('--run')); mkdirSync(folder, { recursive: true });
      copyFileSync(resolve(need('--design')), join(folder, 'design.json'));
      writeFileSync(join(folder, 'meta.json'), JSON.stringify({ synthetic: false, model: flag('--model') ?? null, calls: Number(need('--calls')), output_bytes: Number(need('--bytes')), wall_ms: Number(need('--wall-ms')) }, null, 1) + '\n');
      console.log(`ab record: filed ${folder}`); }
    else { console.error('ab: use score, params, replay or record'); process.exit(2); }
  } catch (error) { console.error(`ab: ${error.message}`); process.exit(2); }
}
