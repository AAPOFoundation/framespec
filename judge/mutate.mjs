#!/usr/bin/env node
// mutate.mjs: mutation testing of the scoring code. It copies the judge into scratch, applies one small change at a time
// (flip a comparison, swap an operator, perturb a constant, drop a term, swap min and max, swap && and ||) and runs the
// copy's selftest. A mutant is killed when the selftest's fingerprint differs from the unmutated run or the run fails.
// A surviving mutant means no fixture or oracle notices that change: either a fixture is missing or the mutant is equivalent.
//   node mutate.mjs [--json] [--max N] [--files a,b] [--list]
// Targets: thresholds.json mutation.targets. Survivors listed in mutation-equivalents.json are reported apart.
// Exit: 0 measured (the mutation score is the output); 2 set-up fault (the unmutated copy does not pass its own selftest).
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JUDGE, readJson } from './lib/api.mjs';

// Blank out comments, strings, template literals and regex literals so that only code is mutated.
export function mask(src) {
  const out = src.split(''); let i = 0, n = src.length;
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
  while (i < n) { const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { const e = src.indexOf('\n', i); blank(i, e < 0 ? n : e); i = e < 0 ? n : e; }
    else if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); blank(i, e < 0 ? n : e + 2); i = e < 0 ? n : e + 2; }
    else if (c === "'" || c === '"' || c === '`') { let k = i + 1; while (k < n && src[k] !== c) k += src[k] === '\\' ? 2 : 1; blank(i, k + 1); i = k + 1; }
    else if (c === '/' && /[(,=:[!&|?{};\n]\s*$/.test(src.slice(Math.max(0, i - 12), i))) { let k = i + 1; while (k < n && src[k] !== '/' && src[k] !== '\n') k += src[k] === '\\' ? 2 : 1; while (/[a-z]/.test(src[k + 1] ?? '')) k++; blank(i, k + 1); i = k + 1; }
    else i++; }
  return out.join('');
}
const RULES = [
  [/if \(plan\) parts\.push\(plan\);/g, () => 'if (false) parts.push(plan);', 'brief-plan-drop'],
  [/ctx\.(?:params|thresholds\.checks\[row\.id\]\.params)\.footed_hard_ratio\b/g, () => '1', 'footed-limit-revert'],
  [/(===|!==|<=|>=|(?<![=<>-])<(?![=<])|(?<![=<>-])>(?![=>]))/g, m => ({ '===': '!==', '!==': '===', '<=': '>', '>=': '<', '<': '>=', '>': '<=' })[m], 'comparison'],
  [/ (\+|-|\*|\/) (?!=)/g, m => ` ${({ '+': '-', '-': '+', '*': '/', '/': '*' })[m.trim()]} `, 'operator'],
  [/(&&|\|\|)/g, m => (m === '&&' ? '||' : '&&'), 'logic'],
  [/Math\.(min|max)\b/g, m => (m === 'Math.min' ? 'Math.max' : 'Math.min'), 'min-max'],
  [/(?<![\w.$[])(\d+\.\d+|[1-9]\d*)(?![\w.\]])/g, m => (m.includes('.') ? String(+(Number(m) * 1.5).toPrecision(6)) : String(Number(m) + 1)), 'constant'],
  [/ [+-] [A-Za-z_$][\w$.]*(?![\w$.(\[])/g, () => '', 'drop-term'],
];
export function mutantsOf(src) {
  const code = mask(src), out = [];
  for (const [pattern, change, kind] of RULES) for (const m of code.matchAll(pattern)) {
    const to = change(m[0]); if (to === undefined || to === m[0]) continue;
    out.push({ kind, index: m.index, line: src.slice(0, m.index).split('\n').length, from: m[0].trim(), to: to.trim() || '(dropped)', text: src.slice(0, m.index) + to + src.slice(m.index + m[0].length) });
  }
  return out.sort((a, b) => a.index - b.index);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), flag = name => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; }, cfg = readJson(join(JUDGE, 'thresholds.json')).mutation;
  const files = (flag('--files')?.split(',') ?? cfg.targets).flatMap(t => (statSync(join(JUDGE, t)).isDirectory() ? readdirSync(join(JUDGE, t)).filter(n => n.endsWith('.mjs')).sort().map(n => `${t}/${n}`) : [t]));
  let all = files.flatMap(file => mutantsOf(readFileSync(join(JUDGE, file), 'utf8')).map(m => ({ file, ...m })));
  if (argv.includes('--list')) { for (const m of all) console.log(`${m.file}:${m.line} ${m.kind} ${m.from} -> ${m.to}`); console.log(`mutate: ${all.length} mutants in ${files.length} files`); process.exitCode = 0; }
  else {
  const max = Number(flag('--max') ?? 0); if (max && all.length > max) { const step = all.length / max; all = Array.from({ length: max }, (_, i) => all[Math.floor(i * step)]); }   // an even, repeatable sample
  const copy = join(JUDGE, '.scratch', `mutate-${process.pid}`); mkdirSync(copy, { recursive: true });
  for (const name of readdirSync(JUDGE)) if (!name.startsWith('.scratch')) cpSync(join(JUDGE, name), join(copy, name), { recursive: true });   // a folder cannot be copied into itself, so entry by entry
  const run = () => { const r = spawnSync(process.execPath, [join(copy, 'selftest.mjs'), '--json', '--fast'], { encoding: 'utf8', timeout: cfg.timeout_ms }); try { return r.status === 0 ? JSON.parse(r.stdout).fingerprint : `fail:${r.status}`; } catch { return 'fail:output'; } };
  const baseline = run(); if (baseline.startsWith('fail')) { console.error(`mutate: the unmutated copy does not pass its own selftest (${baseline})`); process.exit(2); }
  const equivalents = readJson(join(JUDGE, 'mutation-equivalents.json')).equivalents, killed = [], survived = [], invalid = [], started = performance.now();
  for (const m of all) { const path = join(copy, m.file), original = readFileSync(path, 'utf8');
    writeFileSync(path, m.text);
    try { execFileSync(process.execPath, ['--check', path], { stdio: 'ignore' }); (run() === baseline ? survived : killed).push(m); } catch { invalid.push(m); }
    writeFileSync(path, original); }
  const known = m => equivalents.some(e => e.file === m.file && e.line === m.line && e.from === m.from && e.to === m.to), open = survived.filter(m => !known(m)), judged = killed.length + open.length;
  const out = { score: judged ? killed.length / judged : 0, mutants: all.length, killed: killed.length, survived: open.length, equivalent: survived.length - open.length, invalid: invalid.length, seconds: Math.round((performance.now() - started) / 1000),
    survivors: open.map(({ file, line, kind, from, to }) => ({ file, line, kind, from, to })) };
  writeFileSync(join(JUDGE, '.scratch', 'mutation-last.json'), JSON.stringify(out, null, 1) + '\n');
  if (argv.includes('--json')) console.log(JSON.stringify(out));
  else { for (const s of out.survivors) console.log(`survived ${s.file}:${s.line} ${s.kind} ${s.from} -> ${s.to}`);
    console.log(`mutate: score ${out.score.toFixed(3)}; ${out.killed} killed, ${out.survived} survived, ${out.equivalent} listed equivalent, ${out.invalid} did not parse; ${out.mutants} mutants in ${out.seconds} s`); }
  }
}
