// The product's own unit tests, as a share. A builder's tests are weak evidence (the builder marks its own work), so the
// weight is low; the oracles carry the numbers. Fewer than `min_tests` executed scales the score down in proportion.
// Each test file runs in its own `node --test` process under its own timeout (`timeout_ms_per_file`, fs-judge19), as many
// two at a time (owner, 18 Nov 2026: full parallel runs exhausted the 16 GB Mac's memory), so one slow or hung file costs its own tests and no more. A file that times out
// prints no summary: it counts the top-level tests it reported, at least one, all as failed, and its process group is killed.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
const count = (out, name) => Number(out.match(new RegExp(`^# ${name} (\\d+)$`, 'm'))?.[1] ?? 0);
function runFile(file, timeout) {
  return new Promise(done => {
    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', file], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '', late = false; child.stdout.setEncoding('utf8'); child.stdout.on('data', d => { out += d; });
    const timer = setTimeout(() => { late = true; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } }, timeout);
    child.on('close', () => { clearTimeout(timer);
      if (late) { const seen = (out.match(/^(?:not )?ok \d+ /gm) ?? []).length; return done({ file, pass: 0, fail: Math.max(1, seen), late: true }); }
      done({ file, pass: count(out, 'pass'), fail: count(out, 'fail') + count(out, 'cancelled'), late: false }); });
  });
}
export async function testsScore(paths, minTests, { timeout = 120000, jobs = Math.min(2, Math.max(1, availableParallelism() - 1)) } = {}) {
  const files = p => (statSync(p).isDirectory() ? readdirSync(p).sort().flatMap(n => (n === 'node_modules' ? [] : files(join(p, n)))) : /\.test\.(ts|mjs|js)$/.test(p) ? [p] : []);
  const present = paths.filter(p => existsSync(p)).flatMap(files); if (!present.length) return { score: 0, pass: 0, fail: 0, late: [], note: 'no test file found' };
  const results = [], queue = [...present];
  await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => { while (queue.length) results.push(await runFile(queue.shift(), timeout)); }));
  const pass = results.reduce((n, r) => n + r.pass, 0), fail = results.reduce((n, r) => n + r.fail, 0), ran = pass + fail, late = results.filter(r => r.late).map(r => r.file).sort();
  return { score: ran ? pass / ran * Math.min(1, ran / minTests) : 0, pass, fail, late, note: late.length ? `${late.length} file(s) timed out` : '' };
}
export default { id: 'tests', async run(input, ctx) {
  const r = await testsScore((input.package?.tests ?? ['packages']).map(p => join(input.root, p)), ctx.params.min_tests, { timeout: ctx.params.timeout_ms_per_file ?? 120000 });
  return { score: r.score, evidence: { passed: r.pass, failed: r.fail, min_tests: ctx.params.min_tests, timed_out: r.late.slice(0, 3).map(f => f.slice(input.root.length + 1).slice(-80)), note: r.note },
    fix: r.score < 1 ? `make the failing tests pass and keep at least ${ctx.params.min_tests} tests in the package's test files${r.late.length ? `; each test file must finish within ${(ctx.params.timeout_ms_per_file ?? 120000) / 1000} s` : ''}` : '' };
} };
