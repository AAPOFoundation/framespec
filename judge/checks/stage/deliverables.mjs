// The package's own deliverables: the paths its brief names exist and hold something, and its named test files ran with at
// least `min_tests` passing tests between them. Every other stage row reads the repository as it stands, so a package whose
// builder wrote nothing would otherwise be carried by the packages merged before it (fs-ab scored 0.978 on a worktree with
// nothing built). The row is critical in thresholds.json: with nothing delivered the total is at most the critical floor.
//   paths   share of the named paths present: a file with content, or a folder that holds at least one such file
//   tests   share of the named test files in which at least one test passed, times min(1, passing tests / min_tests)
//   score   the lower of the two
// Passing tests are counted, not the share that pass: a failing test lowers the `tests` row, and this row asks only whether
// the package's own tests exist and run. A profile that names no deliverable scores 0, so a new package must name them.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const filled = p => { if (!existsSync(p)) return false; const s = statSync(p); return s.isDirectory() ? readdirSync(p).some(n => n !== 'node_modules' && filled(join(p, n))) : s.size > 0; };
export function passingIn(file) {
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', file], { encoding: 'utf8', timeout: 120000 });
  return Number(String(r.stdout).match(/^# pass (\d+)$/m)?.[1] ?? 0);
}
export function deliverablesScore(root, named, run = passingIn) {
  const paths = named?.paths ?? [], tests = named?.tests ?? [], min = named?.min_tests ?? 1;
  if (!paths.length || !tests.length) return { score: 0, missing: [], idle: [], passing: 0, min_tests: min, note: 'the package profile names no path or no test file' };
  const missing = paths.filter(p => !filled(join(root, p))), counts = tests.map(t => (filled(join(root, t)) ? run(join(root, t)) : 0));
  const idle = tests.filter((_, k) => counts[k] === 0), passing = counts.reduce((n, c) => n + c, 0);
  const pathShare = 1 - missing.length / paths.length, testShare = (1 - idle.length / tests.length) * Math.min(1, passing / min);
  return { score: Math.min(pathShare, testShare), missing, idle, passing, min_tests: min, note: '' };
}
export default { id: 'deliverables', applies: input => !!input.package, run(input) {
  const r = deliverablesScore(input.root, input.package.deliverables), lacking = [...r.missing, ...r.idle];
  return { score: r.score, evidence: { missing: r.missing.slice(0, 4), idle_tests: r.idle.slice(0, 3), passing: r.passing, min_tests: r.min_tests, note: r.note },
    fix: r.score < 1 ? (r.note ? `name the package's paths and test files under deliverables in thresholds.json (orchestrator)`
      : lacking.length ? `build ${lacking.slice(0, 3).join(', ')}${lacking.length > 3 ? ` and ${lacking.length - 3} more` : ''}: the package's own files, with tests that run`.slice(0, 240)
      : `${r.passing} passing tests in the package's own test files; ${r.min_tests} are asked for`) : '' };
} };
