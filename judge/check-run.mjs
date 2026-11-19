#!/usr/bin/env node
// check-run.mjs: the score runner. Every acceptance decision in Framespec is one call to this script.
//   node check-run.mjs --suite design --input <design.json> [--profile <id>|all]    score one design document
//   node check-run.mjs --suite stage [--package <id>]                               score the repository for a package or stage
//   node check-run.mjs --suite stage --all-packages                                 rescore every package with a recorded best and
//                                                                                   show each against it (run at every merge)
// Options: --root <repo> (default: the folder above the judge)   --json (one JSON object)   --line (the last line only)
//          --seal <hex> (the lock seal the orchestrator holds)    --record (orchestrator: write the ratchet, then re-lock)
//          --seed <text> (orchestrator: the seed of the seeded questions put to the product's probes; a value kept outside
//          the builder's worktree. Without it the seed is the lock seal, which changes at every re-lock.)
// Output:  one row per check (score, weight, fix), then one line: total, bar, ACCEPT or BELOW, and what limits the total.
// Accept:  total >= bar, where total = weighted mean x critical factor and bar = min(max_bar, max(accept, best - slack));
//          every number comes from thresholds.json and ratchet.json. Nothing is refused for being below 1.
// Absolute (thresholds.json `absolute`): an instrument fault (selftest or lock), or a determinism, confinement or honesty row
//          that fails, sets accepted to false whatever the total, and the line says which.
// Exit:    0 accepted; 1 below the bar; 2 usage or set-up fault; 3 an absolute condition failed.
// Brief:   (fs-judge38) a design document with a `brief` is also scored on the architecture suite (checks/architecture/, its own
//          total and bar): its rows and line follow the design line, the JSON report carries it as `architecture`, and the exit
//          is 0 only when both totals clear their bars. A document without a brief prints and reports exactly as before.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { JUDGE, aggregate, dataDirOf, loadChecks, loadContext, profileIds, readJson, round, runCheck, textRow } from './lib/api.mjs';
import { drivers, scoreArchitecture, scoreDesign } from './lib/score.mjs';
import { selftest } from './selftest.mjs';
import { readFileSync } from 'node:fs';
import { previewSuite } from './lib/preview-suite.mjs';
import { verifyLock } from './lock.mjs';

// The design suite runs the fast selftest before every score. That selftest reads only the judge's own files (fixtures,
// stubs, its own code) under one Node runtime, so its result is keyed by the SHA-256 of every file under judge/ except
// .scratch/ (path and bytes, in sorted order, symbolic links followed), with the mode, the Node version, platform and
// architecture. A stored result is reused only under the same key and only when it was intact; a result that is not intact
// is never stored, so a fault is always measured afresh. One file per mode (.scratch/selftest-<mode>.json), written whole
// through a rename; an unreadable or mismatched file is ignored and replaced. `node selftest.mjs` itself never uses it.
function filesOf(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    if (dir === JUDGE && name === '.scratch') continue;
    const path = join(dir, name), stat = statSync(path);
    if (stat.isDirectory()) filesOf(path, out); else if (stat.isFile()) out.push(path);
  }
  return out;
}
function judgeKey(mode) {
  const hash = createHash('sha256');
  hash.update(`${mode}\0${process.version}\0${process.platform}\0${process.arch}\0`);
  for (const file of filesOf(JUDGE)) { hash.update(relative(JUDGE, file) + '\0'); hash.update(readFileSync(file)); hash.update('\0'); }
  return hash.digest('hex');
}
async function cachedSelftest(selftest, { fast = false } = {}) {
  const mode = fast ? 'fast' : 'full', dir = join(JUDGE, '.scratch'), file = join(dir, `selftest-${mode}.json`), key = judgeKey(mode);
  try { const stored = JSON.parse(readFileSync(file, 'utf8')); if (stored.key === key && stored.result?.intact === true) return stored.result; } catch { /* absent or unreadable: measure */ }
  const result = await selftest({ fast });
  if (result.intact === true) try {
    mkdirSync(dir, { recursive: true }); const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify({ key, result })); renameSync(temp, file);
  } catch { /* a cache that cannot be written only costs time */ }
  return result;
}

const argv = process.argv.slice(2), flag = name => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; }, has = name => argv.includes(name);
const fail = text => { console.error(`check-run: ${text}`); process.exit(2); };
const root = resolve(flag('--root') ?? join(JUDGE, '..')), suite = flag('--suite') ?? fail('--suite design, export or stage is required');
const thresholds = readJson(join(JUDGE, 'thresholds.json')), ratchet = readJson(join(JUDGE, 'ratchet.json')), reports = [], absolute = [];
// The design suite reuses a fast selftest measured on byte-identical judge files (cachedSelftest above); other suites run it whole.
const self = suite === 'design' ? await cachedSelftest(selftest, { fast: true }) : await selftest({ fast: false });
if (!self.intact) absolute.push('instrument: selftest sentinel or oracle fault');
const lock = verifyLock({ root, seal: flag('--seal') });
if (!lock.locked) absolute.push('instrument: the judge is not locked (orchestrator: node judge/lock.mjs lock)');
else if (!lock.intact) absolute.push(`instrument: ${lock.changes.length} locked path(s) changed: ${lock.changes.slice(0, 3).map(c => c.key).join(', ')}`);

if (suite === 'design') {
  const file = flag('--input') ?? fail('--input <design.json> is required'); let doc;
  try { doc = readJson(resolve(file)); } catch (error) { fail(`cannot read ${file}: ${error.message}`); }
  const dataDir = dataDirOf(root), wanted = flag('--profile') ?? 'conventional-2026', ids = wanted === 'all' ? profileIds(dataDir) : [wanted];
  for (const id of ids) {
    let ctx; try { ctx = loadContext({ data: dataDir, thresholds, profile: id }); } catch (error) { fail(`profile ${id}: ${error.message}`); }
    const key = `design:${doc.id ?? 'unnamed'}:${id}`, r = await scoreDesign(doc, ctx, { best: ratchet.best[key] ?? null, quarantined: self.quarantined });
    // fs-judge38: a document with a brief also carries the architecture total (its own rows and bar, never blended with this one)
    const arch = doc?.brief === undefined ? null : await scoreArchitecture(doc, ctx, { quarantined: self.quarantined });
    reports.push({ subject: key, ...r, drivers: drivers(doc, ctx), notice: 'Preliminary. Not certified: a licensed structural engineer verifies the structure before fabrication.', ...(arch ? { architecture: { subject: `architecture:${doc.id ?? 'unnamed'}`, ...arch } } : {}) });
  }
} else if (suite === 'export') {
  const file = flag('--input') ?? fail('--input <design.json> is required'), preview = flag('--preview') ?? fail('--preview <preview.html> is required');
  const again = flag('--again') ?? fail('--again <second-preview.html> is required'), guard = flag('--guard') ?? fail('--guard <guard-preview.html> is required');
  const doc = readJson(resolve(file)), ctx = loadContext({ root, profile: flag('--profile') ?? doc.profile });
  const result = await previewSuite({ doc, html: readFileSync(resolve(preview), 'utf8'), again: readFileSync(resolve(again), 'utf8'), guard_html: readFileSync(resolve(guard), 'utf8') }, ctx);
  reports.push({ subject: `export:${doc.id}`, ...result });
} else if (suite === 'stage') {
  const seed = flag('--seed') ?? lock.seal ?? 'unlocked', checks = await loadChecks(join(JUDGE, 'checks', 'stage'));
  const ids = has('--all-packages') ? Object.keys(thresholds.packages).filter(id => ratchet.best[`stage:${id}`] != null) : [flag('--package')];
  if (has('--all-packages') && !ids.length) fail('no package has a recorded best yet; record each accepted package with --record so that a later drop shows');
  for (const pkgId of ids) {
    const pkg = pkgId ? thresholds.packages[pkgId] ?? fail(`unknown package ${pkgId}; packages: ${Object.keys(thresholds.packages).join(', ')}`) : null;
    const local = structuredClone(thresholds), input = { root, package: pkg, selftest: self, seed, absoluteFailed: [] };
    if (pkg) for (const [id, cfg] of Object.entries(pkg.checks)) local.checks[id] = { ...local.checks[id], ...cfg };
    const ctx = { ...loadContext({ root, thresholds: local }), judge: JUDGE }, rows = [];
    for (const check of checks) if (!pkg || pkg.checks[check.id]) rows.push(await runCheck(check, input, ctx));
    for (const id of input.absoluteFailed) if (!absolute.includes(`${id}: the invariant row failed`)) absolute.push(`${id}: the invariant row failed`);
    const key = `stage:${pkgId ?? 'all'}`, cfg = { ...thresholds.suites.stage, ...(pkg ? { accept: pkg.accept } : {}) }, best = ratchet.best[key] ?? null, r = aggregate(rows, cfg, best);
    reports.push({ subject: key, ...r, dropped: best != null && r.total < best ? round(best - r.total) : 0, rows, kill_rate: self.kill_rate });
  }
} else fail(`unknown suite ${suite}`);

for (const r of reports) if (absolute.length) { r.accepted = false; if (r.architecture?.applies) r.architecture.accepted = false; }
if (has('--record')) {
  if (absolute.length) fail('nothing recorded: an absolute condition failed');
  for (const r of reports) if (r.accepted && r.total > (ratchet.best[r.subject] ?? 0)) ratchet.best[r.subject] = r.total;
  writeFileSync(join(JUDGE, 'ratchet.json'), JSON.stringify(ratchet, null, 1) + '\n');
  const { spawnSync } = await import('node:child_process'); console.error(spawnSync(process.execPath, [join(JUDGE, 'lock.mjs'), 'lock'], { encoding: 'utf8' }).stdout.trim());
}
const line = r => `${r.subject}: ${r.total.toFixed(3)} ${r.accepted ? '>=' : absolute.length ? 'with' : '<'} bar ${r.bar.toFixed(3)} ${r.accepted ? 'ACCEPT' : absolute.length ? 'ABSOLUTE FAULT' : 'BELOW'}` +
  ` (mean ${r.mean.toFixed(3)} x factor ${r.factor.toFixed(2)}${r.limited_by ? ', limited by ' + r.limited_by : ''}${r.best != null ? `, best ${r.best}` : ''}${r.dropped ? `, DROPPED ${r.dropped.toFixed(3)} below its best` : ''})`;
if (has('--json')) console.log(JSON.stringify({ absolute, selftest: { intact: self.intact, kill_rate: self.kill_rate, quarantined: self.quarantined }, lock: { locked: lock.locked, intact: lock.intact, seal: lock.seal }, reports }));
else {
  for (const r of reports) { if (!has('--line')) { for (const row of r.rows) console.log(textRow(row)); if (r.drivers) console.log(`drivers: ${JSON.stringify(r.drivers)}`); } console.log(line(r));
    if (r.architecture) { if (!has('--line')) for (const row of r.architecture.rows) console.log(textRow(row)); console.log(line({ ...r.architecture, best: null, dropped: 0, accepted: r.architecture.accepted && !absolute.length })); } }
  for (const a of absolute) console.log(`ABSOLUTE ${a}`);
}
process.exitCode = absolute.length ? 3 : reports.every(r => r.accepted && (!r.architecture || r.architecture.accepted)) ? 0 : 1;
