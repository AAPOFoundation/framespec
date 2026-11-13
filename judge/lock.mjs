#!/usr/bin/env node
// lock.mjs: hash lock on the judge. The builder may not change the judge's data (fixtures, oracles, thresholds, jobs, tasks,
// ratchet) at all, nor its code unless a brief names the path; this tool makes any change visible.
//   node lock.mjs lock                 orchestrator only: writes LOCK.sha256 and prints its seal (the hash of the lock file)
//   node lock.mjs verify [--seal hex]  lists every added, removed or changed path by tier; --seal also checks the lock file
//                                      itself against the seal the orchestrator keeps outside the builder's worktree
//   node lock.mjs list                 the locked paths and their tiers
// Exit: 0 intact; 1 a locked path changed, or the seal differs; 2 usage fault.
// Tiers (lock-paths.json): data = never edited by a builder; code = edited only when a brief names the path;
// product-data = the repository's data/ folder, locked by the orchestrator once fs-core merges.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JUDGE, readJson } from './lib/api.mjs';
const sha = data => createHash('sha256').update(data).digest('hex'), LOCK = join(JUDGE, 'LOCK.sha256');
function walk(dir, out = []) { for (const name of readdirSync(dir).sort()) { if (name === '.scratch' || name === 'LOCK.sha256' || name.startsWith('.scratch')) continue; const p = join(dir, name);
  if (statSync(p).isDirectory()) walk(p, out); else out.push(p); } return out; }
export function lockedFiles(root = resolve(JUDGE, '..')) {
  const tiers = readJson(join(JUDGE, 'lock-paths.json')).tiers, out = [];
  for (const [tier, spec] of Object.entries(tiers)) for (const rel of spec.paths) {
    const base = spec.base === 'repo' ? root : JUDGE, p = join(base, rel); if (!existsSync(p)) continue;
    for (const file of statSync(p).isDirectory() ? walk(p) : [p]) out.push({ tier, key: `${spec.base === 'repo' ? 'repo' : 'judge'}:${relative(base, file)}`, file });
  }
  const seen = new Set(); return out.filter(e => !seen.has(e.key) && seen.add(e.key)).sort((a, b) => (a.key < b.key ? -1 : 1));
}
const table = root => lockedFiles(root).map(e => `${sha(readFileSync(e.file))}  ${e.tier}  ${e.key}`).join('\n') + '\n';
export function verifyLock({ root, seal } = {}) {
  if (!existsSync(LOCK)) return { locked: false, intact: false, changes: [{ change: 'missing', tier: 'lock', key: 'LOCK.sha256' }], seal: null };
  const text = readFileSync(LOCK, 'utf8'), parse = t => new Map(t.split('\n').filter(Boolean).map(l => { const [hash, tier, ...key] = l.split('  '); return [key.join('  '), { hash, tier }]; }));
  const was = parse(text), now = parse(table(root)), changes = [];
  for (const [key, v] of now) { const old = was.get(key); if (!old) changes.push({ change: 'added', tier: v.tier, key }); else if (old.hash !== v.hash) changes.push({ change: 'changed', tier: v.tier, key }); }
  for (const [key, v] of was) if (!now.has(key)) changes.push({ change: 'removed', tier: v.tier, key });
  if (seal && sha(text) !== seal) changes.push({ change: 'resealed', tier: 'lock', key: 'LOCK.sha256' });
  return { locked: true, intact: !changes.length, changes, seal: sha(text), files: now.size };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), cmd = argv[0], i = argv.indexOf('--seal');
  if (cmd === 'lock') { const text = table(); writeFileSync(LOCK, text); console.log(`lock: ${text.split('\n').length - 1} files locked; seal ${sha(text)}`); }
  else if (cmd === 'list') for (const e of lockedFiles()) console.log(`${e.tier.padEnd(12)} ${e.key}`);
  else if (cmd === 'verify') { const out = verifyLock({ seal: i < 0 ? undefined : argv[i + 1] });
    for (const c of out.changes) console.log(`${c.change} ${c.tier} ${c.key}`);
    console.log(out.intact ? `lock: intact, ${out.files} files; seal ${out.seal}` : `lock: ${out.changes.length} change(s) since the lock`); process.exitCode = out.intact ? 0 : 1; }
  else { console.error('lock: use lock, verify [--seal hex] or list'); process.exit(2); }
}
