// Every TypeScript file of the product parses and uses erasable syntax only. With a TypeScript compiler on the machine
// (node_modules/.bin/tsc under the repository) this row runs `tsc --noEmit`; without one, as on the build machine of
// 12 Nov 2026 (no compiler, no network), it strips each file with Node's own stripper, which rejects syntax errors, enums,
// namespaces and parameter properties. The strip route is a syntax check: it does not compare types. `method` says which ran.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join, relative } from 'node:path';
export function typeScore(root) {
  const walk = dir => (existsSync(dir) ? readdirSync(dir).sort().flatMap(n => { const p = join(dir, n); return n === 'node_modules' ? [] : statSync(p).isDirectory() ? walk(p) : /\.ts$/.test(n) ? [p] : []; }) : []);
  const files = walk(join(root, 'packages')), tsc = join(root, 'node_modules', '.bin', 'tsc'); if (!files.length) return { score: 0, method: 'none', files: 0, failed: [] };
  if (existsSync(tsc)) { const r = spawnSync(tsc, ['--noEmit', '-p', root], { encoding: 'utf8', timeout: 120000 }), errors = (r.stdout.match(/error TS\d+/g) ?? []).length;
    return { score: r.status === 0 ? 1 : Math.max(0, 1 - errors / files.length), method: 'tsc', files: files.length, failed: r.stdout.split('\n').filter(l => /error TS/.test(l)).slice(0, 3) }; }
  const failed = [], warn = process.emitWarning; process.emitWarning = () => {};   // the stripper announces itself as experimental once per process
  try { for (const f of files) try { stripTypeScriptTypes(readFileSync(f, 'utf8'), { mode: 'strip' }); } catch (error) { failed.push(`${relative(root, f)}: ${String(error?.message).split('\n')[0].slice(0, 80)}`); } } finally { process.emitWarning = warn; }
  return { score: 1 - failed.length / files.length, method: 'strip', files: files.length, failed };
}
export default { id: 'typecheck', run(input) {
  const r = typeScore(input.root);
  return { score: r.score, evidence: { method: r.method, files: r.files, failed: r.failed.slice(0, 3) }, fix: r.score < 1 ? (r.files ? `these files do not ${r.method === 'tsc' ? 'type-check' : 'strip'}: ${r.failed.slice(0, 2).join('; ')}`.slice(0, 230) : 'no TypeScript file under packages/') : '' };
} };
