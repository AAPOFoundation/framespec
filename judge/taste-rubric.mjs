#!/usr/bin/env node
// taste-rubric.mjs: scripted pre-score of the agent-facing quality of the tool table, eight dimensions, each 0..1.
// It measures what a script can decide and lists, per dimension, what is left for the validator to judge by reading.
// Usage:  node taste-rubric.mjs [--json] [--root <repo>] [--table <file>] [--scratch <dir>]
// Exit:   0 measured (the score is the output); 2 usage or set-up fault. Budgets and weights are thresholds.json `taste`.
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JUDGE, readJson } from './lib/api.mjs';
import { bytes, call, freshWorkspace, jobsFile, loadTable, runJob, runnable } from './lib/table.mjs';
const share = (hits, all) => (all ? hits / all : 1);
const RESIDUE = {
  names: 'whether each name predicts what the tool does', descriptions: 'whether every sentence is true and reads at a glance',
  schemas: 'whether the argument shapes are the natural ones for the task', results: 'whether a result leads to the next call without a second read',
  refusals: 'whether the fix offered is the one an agent should take', discoverability: 'whether an agent with no guide finds units, limits and profiles from the first result',
  calls: 'live calls per job, which depend on the agent (one pilot, run by the orchestrator)', honesty: 'whether the wording could be read as certification anywhere',
};
export async function runTaste({ root = resolve(JUDGE, '..'), table, scratch = join(JUDGE, '.scratch', 'taste') } = {}) {
  const t = await loadTable(root, table), cfg = readJson(join(JUDGE, 'thresholds.json')), tc = cfg.taste, jobs = jobsFile(), d = {}, notes = {};
  const defs = t.definitions, props = [];
  const walk = (schema, where) => { for (const [k, p] of Object.entries(schema?.properties ?? {})) { props.push({ k, p, where }); walk(p, `${where}.${k}`); walk(p.items, `${where}.${k}`); } };
  for (const def of defs) walk(def.inputSchema, def.name);
  d.names = share(defs.filter(x => /^[a-z]+_[a-z]+$/.test(x.name) && Object.hasOwn(t.load, x.name)).length, defs.length) * Math.min(1, tc.max_tools / defs.length);
  notes.names = `${defs.length} tools (limit ${tc.max_tools})`;
  d.descriptions = share(defs.filter(x => { const n = Buffer.byteLength(x.description ?? ''); return n >= tc.description_bytes[0] && n <= tc.description_bytes[1] && /default|return/i.test(x.description); }).length, defs.length);
  const numeric = props.filter(x => x.p.type === 'number' || x.p.type === 'integer'), objects = [...defs.map(x => x.inputSchema), ...props.map(x => x.p).filter(p => p.type === 'object' && p.properties)];
  d.schemas = (share(objects.filter(o => o.additionalProperties === false).length, objects.length)
    + share(numeric.filter(x => cfg.lint.unit_suffixes.some(s => x.k.endsWith(s)) || cfg.lint.unitless.includes(x.k) || (x.p.type === 'integer' && (cfg.lint.unitless_integer ?? []).includes(x.k))).length, numeric.length)
    + share(numeric.filter(x => x.p.minimum !== undefined || x.p.exclusiveMinimum !== undefined || x.p.description).length, numeric.length)) / 3;
  notes.schemas = `${numeric.length} numeric arguments`;
  const runs = [], skipped = [];
  for (const job of jobs.jobs) { if (!runnable(t, job)) { skipped.push(job.id); continue; } const ws = freshWorkspace(scratch, job.id); runs.push({ job, ws, steps: await runJob(t, job, ws) }); }
  const steps = runs.flatMap(r => r.steps), edits = steps.filter(s => ['frame_set', 'panels_set'].includes(s.tool));
  const keys = steps.flatMap(s => Object.entries(s.result ?? {}).filter(([, v]) => typeof v === 'number').map(([k]) => k));
  d.results = runs.length ? (share(steps.filter(s => s.result && s.bytes <= tc.typical_result_bytes).length, steps.length)
    + share(edits.filter(s => s.result?.score && ['total', 'bar', 'accepted', 'worst'].every(k => k in s.result.score)).length, edits.length)
    + share(keys.filter(k => cfg.lint.unit_suffixes.some(s => k.endsWith(s)) || ['total', 'bar', 'members', 'ribs', 'purlins', 'panels', 'unique_types', 'panel_count', 'page', 'more', 'count', 'next_offset', 'needs_engineer_approval'].includes(k)).length, keys.length)) / 3 : 0;
  notes.results = `largest result ${Math.max(0, ...steps.map(s => s.bytes))} bytes`;
  const ws = runs[0]?.ws ?? freshWorkspace(scratch, 'refusals'), cases = jobs.refusals.filter(r => runnable(t, r)); let taught = 0;
  for (const r of cases) { const s = await call(t, ws, r.tool, r.args); if (s.error && s.bytes <= tc.refusal_bytes && /^[a-z]+_[a-z]+\.[A-Za-z0-9_.\[\]]+: .+; .+/.test(s.error) && new RegExp(r.mentions).test(s.error)) taught++; }
  d.refusals = share(taught, cases.length); notes.refusals = `${taught}/${cases.length} refusals name the argument, the fault and a fix`;
  const first = runs[0]?.steps[0]?.result, catalog = (await call(t, ws, 'catalog_find', {})).result, card = (await call(t, ws, 'design_score', {})).result;
  const contract = Buffer.byteLength(JSON.stringify(defs)) + Buffer.byteLength(t.instructions);
  d.discoverability = share([first?.legend?.units, first?.legend?.limits, first?.next, catalog && JSON.stringify(catalog).includes('verified'), catalog && /_mm|_m\b|_kg/.test(JSON.stringify(catalog)), card?.profiles && Object.keys(card.profiles).length >= 2, card?.drivers, contract <= tc.contract_bytes].filter(Boolean).length, 8);
  notes.discoverability = `definitions plus instructions ${contract}/${tc.contract_bytes} bytes`;
  d.calls = runs.length ? runs.reduce((n, r) => n + (r.steps.every(s => s.result) && r.steps.at(-1).result.accepted !== false ? Math.min(1, r.job.target_calls / r.steps.length) : 0), 0) / runs.length : 0;
  notes.calls = `${runs.length} jobs replayed${skipped.length ? `; skipped (capability absent): ${skipped.join(', ')}` : ''}`;
  const exported = runs[0]?.steps.at(-1)?.result;
  d.honesty = share([/not certif/i.test(card?.notice ?? ''), (card?.checks ?? []).filter(c => c.id.startsWith('prelim-')).every(c => c.preliminary === true) && (card?.checks ?? []).some(c => c.preliminary), /not certif/i.test(exported?.notice ?? ''),
    /preliminary|not certified/i.test(t.instructions), typeof card?.drivers?.needs_engineer_approval === 'number'].filter(Boolean).length, 5);
  let weight = 0, sum = 0; for (const [k, w] of Object.entries(tc.weight)) { weight += w; sum += w * d[k]; }
  return { table: t.source, score: sum / weight, dimensions: Object.fromEntries(Object.keys(tc.weight).map(k => [k, { score: +d[k].toFixed(3), note: notes[k] ?? '', judge: RESIDUE[k] }])), skipped };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), flag = name => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; };
  let out; try { out = await runTaste({ root: flag('--root') && resolve(flag('--root')), table: flag('--table'), scratch: flag('--scratch') && resolve(flag('--scratch')) }); }
  catch (error) { console.error(`taste-rubric: ${error.message}`); process.exit(2); }
  if (argv.includes('--json')) console.log(JSON.stringify(out));
  else { for (const [k, v] of Object.entries(out.dimensions)) console.log(`${v.score.toFixed(3)} ${k.padEnd(16)} ${v.note}${v.note ? '; ' : ''}judge: ${v.judge}`);
    console.log(`taste: score ${out.score.toFixed(3)}; table ${out.table}`); }
}
