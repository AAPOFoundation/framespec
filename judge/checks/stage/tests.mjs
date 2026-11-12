// The product's own unit tests, as a share. A builder's tests are weak evidence (the builder marks its own work), so the
// weight is low; the oracles carry the numbers. Fewer than `min_tests` executed scales the score down in proportion.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
export function testsScore(paths, minTests) {
  const files = p => (statSync(p).isDirectory() ? readdirSync(p).sort().flatMap(n => (n === 'node_modules' ? [] : files(join(p, n)))) : /\.test\.(ts|mjs|js)$/.test(p) ? [p] : []);
  const present = paths.filter(p => existsSync(p)).flatMap(files); if (!present.length) return { score: 0, pass: 0, fail: 0, note: 'no test file found' };
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...present], { encoding: 'utf8', timeout: 120000 }), count = name => Number(r.stdout.match(new RegExp(`^# ${name} (\\d+)$`, 'm'))?.[1] ?? 0);
  const pass = count('pass'), fail = count('fail') + count('cancelled'), ran = pass + fail;
  return { score: ran ? pass / ran * Math.min(1, ran / minTests) : 0, pass, fail, note: '' };
}
export default { id: 'tests', run(input, ctx) {
  const r = testsScore((input.package?.tests ?? ['packages']).map(p => join(input.root, p)), ctx.params.min_tests);
  return { score: r.score, evidence: { passed: r.pass, failed: r.fail, min_tests: ctx.params.min_tests, note: r.note }, fix: r.score < 1 ? `make the failing tests pass and keep at least ${ctx.params.min_tests} tests in the package's test files` : '' };
} };
