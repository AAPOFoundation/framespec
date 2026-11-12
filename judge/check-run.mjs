#!/usr/bin/env node
// check-run.mjs: the score runner. Every acceptance decision in Framespec is one call to this script.
//   node check-run.mjs --suite design --input <design.json> [--profile <id>|all]    score one design document
//   node check-run.mjs --suite stage [--package <id>]                               score the repository for a package or stage
// Options: --root <repo> (default: the folder above the judge)   --json (one JSON object)   --line (the last line only)
//          --seal <hex> (the lock seal the orchestrator holds)    --record (orchestrator: write the ratchet, then re-lock)
// Output:  one row per check (score, weight, fix), then one line: total, bar, ACCEPT or BELOW, and what limits the total.
// Accept:  total >= bar, where total = weighted mean x critical factor and bar = min(max_bar, max(accept, best - slack));
//          every number comes from thresholds.json and ratchet.json. Nothing is refused for being below 1.
// Absolute (thresholds.json `absolute`): an instrument fault (selftest or lock), or a determinism, confinement or honesty row
//          that fails, sets accepted to false whatever the total, and the line says which.
// Exit:    0 accepted; 1 below the bar; 2 usage or set-up fault; 3 an absolute condition failed.
import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { JUDGE, aggregate, dataDirOf, loadChecks, loadContext, profileIds, readJson, runCheck, textRow } from './lib/api.mjs';
import { drivers, scoreDesign } from './lib/score.mjs';
import { selftest } from './selftest.mjs';
import { verifyLock } from './lock.mjs';

const argv = process.argv.slice(2), flag = name => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; }, has = name => argv.includes(name);
const fail = text => { console.error(`check-run: ${text}`); process.exit(2); };
const root = resolve(flag('--root') ?? join(JUDGE, '..')), suite = flag('--suite') ?? fail('--suite design or --suite stage is required');
const thresholds = readJson(join(JUDGE, 'thresholds.json')), ratchet = readJson(join(JUDGE, 'ratchet.json')), reports = [], absolute = [];
const self = await selftest({ fast: suite === 'design' });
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
    reports.push({ subject: key, ...r, drivers: drivers(doc, ctx), notice: 'Preliminary. Not certified: a licensed structural engineer verifies the structure before fabrication.' });
  }
} else if (suite === 'stage') {
  const pkgId = flag('--package'), pkg = pkgId ? thresholds.packages[pkgId] ?? fail(`unknown package ${pkgId}; packages: ${Object.keys(thresholds.packages).join(', ')}`) : null;
  const local = structuredClone(thresholds), input = { root, package: pkg, selftest: self, absoluteFailed: [] };
  if (pkg) for (const [id, cfg] of Object.entries(pkg.checks)) local.checks[id] = { ...local.checks[id], ...cfg };
  const ctx = { ...loadContext({ root, thresholds: local }), judge: JUDGE }, rows = [];
  for (const check of await loadChecks(join(JUDGE, 'checks', 'stage'))) if (!pkg || pkg.checks[check.id]) rows.push(await runCheck(check, input, ctx));
  for (const id of input.absoluteFailed) absolute.push(`${id}: the invariant row failed`);
  const key = `stage:${pkgId ?? 'all'}`, cfg = { ...thresholds.suites.stage, ...(pkg ? { accept: pkg.accept } : {}) };
  reports.push({ subject: key, ...aggregate(rows, cfg, ratchet.best[key] ?? null), rows, kill_rate: self.kill_rate });
} else fail(`unknown suite ${suite}`);

for (const r of reports) if (absolute.length) r.accepted = false;
if (has('--record')) {
  if (absolute.length) fail('nothing recorded: an absolute condition failed');
  for (const r of reports) if (r.accepted && r.total > (ratchet.best[r.subject] ?? 0)) ratchet.best[r.subject] = r.total;
  writeFileSync(join(JUDGE, 'ratchet.json'), JSON.stringify(ratchet, null, 1) + '\n');
  const { spawnSync } = await import('node:child_process'); console.error(spawnSync(process.execPath, [join(JUDGE, 'lock.mjs'), 'lock'], { encoding: 'utf8' }).stdout.trim());
}
const line = r => `${r.subject}: ${r.total.toFixed(3)} ${r.accepted ? '>=' : absolute.length ? 'with' : '<'} bar ${r.bar.toFixed(3)} ${r.accepted ? 'ACCEPT' : absolute.length ? 'ABSOLUTE FAULT' : 'BELOW'}` +
  ` (mean ${r.mean.toFixed(3)} x factor ${r.factor.toFixed(2)}${r.limited_by ? ', limited by ' + r.limited_by : ''}${r.best != null ? `, best ${r.best}` : ''})`;
if (has('--json')) console.log(JSON.stringify({ absolute, selftest: { intact: self.intact, kill_rate: self.kill_rate, quarantined: self.quarantined }, lock: { locked: lock.locked, intact: lock.intact, seal: lock.seal }, reports }));
else {
  for (const r of reports) { if (!has('--line')) { for (const row of r.rows) console.log(textRow(row)); if (r.drivers) console.log(`drivers: ${JSON.stringify(r.drivers)}`); } console.log(line(r)); }
  for (const a of absolute) console.log(`ABSOLUTE ${a}`);
}
process.exit(absolute.length ? 3 : reports.every(r => r.accepted) ? 0 : 1);
