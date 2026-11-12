#!/usr/bin/env node
// lint.mjs: the mechanical rules of the Framespec repository as a score. No dependency; deterministic.
// Usage:  node lint.mjs [--json] [--root <repo>] [--walk]
//         (files come from git: tracked plus untracked-and-not-ignored; --walk, or a root that is not a checkout, walks the folder)
// Exit:   0 measured (the score is the output); 2 usage or set-up fault.
// Each rule scores 1 with no finding, 0.5 within its allowance, 0 beyond it; the lint score is the weighted mean.
// Allowances, weights and size limits are thresholds.json `lint`. Rules:
//   size              source and test files within line, byte and line-length limits; capped docs within their caps
//   network           server code (packages/*/src) imports no network or process module and calls no fetch
//   fs-write          server code writes files only from the listed writers (thresholds lint.fs_writers)
//   stdout            server code never prints; stdout belongs to the MCP transport
//   determinism       server code reads no clock, randomness, environment, host or eval
//   machine-path      no machine-specific absolute path anywhere
//   secrets           nothing that looks like a credential, no credentials file
//   module-boundary   a domain module imports nothing from another module's folder or from the registry (it receives init(get)),
//                     by a static import, by new URL(..., import.meta.url), by import() of a computed path or by createRequire
// A tree in which no file is scanned scores 0: an empty scan is not a clean one.
//   judge-independence  judge/ never imports product code statically; product code imports judge/ only through the listed entries
//   units             every numeric tool argument carries a unit suffix or is on the unitless list; a name on
//                     `unitless_integer` (offset: rows to skip, but also a distance in geometry) is exempt only as an integer
//   provenance        every catalogue, cladding and limits datum has source and verified; verified:true names checked_by and checked_on
//   derived-in-data   catalogue entries hold dimensions only; area, inertia and mass are computed by code
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JUDGE, readJson } from './lib/api.mjs';

const FS_WRITE = /\b(writeFileSync|appendFileSync|mkdirSync|renameSync|unlinkSync|linkSync|rmSync|rmdirSync|symlinkSync|copyFileSync|writeSync|mkdtempSync|createWriteStream|writeFile|appendFile|mkdir|rename|unlink|rm)\s*\(/;
const NETWORK = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](?:node:)?(http|https|http2|net|dgram|dns|tls|child_process|cluster|worker_threads)['"]|\bfetch\s*\(|\bWebSocket\b|\bXMLHttpRequest\b/;
const NONDETERMINISM = /\bMath\.random\b|\bDate\.now\b|\bnew Date\b|(?<![.\w])Date\s*\(|\bprocess\.(env|hrtime|uptime|pid|ppid|memoryUsage|cpuUsage)\b|\beval\s*\(|\bnew Function\b|\bperformance\.(now|timeOrigin)\b|\b(randomUUID|randomBytes|randomInt|randomFillSync|getRandomValues)\b|['"](?:node:)?os['"]/;
const COMPUTED_IMPORT = /\bimport\s*\(\s*(?!['"][^'"]*['"]\s*\))/, CREATE_REQUIRE = /\bcreateRequire\b|(?<![.\w])require\s*\(/, URL_IMPORT = /new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g;
const MACHINE = /\/(Users|home)\/(?!you\b|user\b|me\b|example\b|runner\b|name\b)[A-Za-z][A-Za-z0-9._-]*\/|[A-Za-z]:\\Users\\[A-Za-z]/;
const SECRETS = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bAKIA[0-9A-Z]{16}\b/, /\bgh[pousr]_[A-Za-z0-9]{36,}\b/, /\bsk-[A-Za-z0-9_-]{24,}\b/,
  /\b(api[_-]?key|secret|token|passwd|password)\b\s*[:=]\s*['"][A-Za-z0-9+/_=-]{20,}['"]/i];
const SECRET_FILES = /(^|\/)(\.env(\..*)?|id_rsa|id_ed25519|.*\.pem|credentials(\.json)?)$/;
const TEXT = /\.(ts|mjs|js|sh|md|json|toml|txt|yml|yaml|csv)$/, SKIP = /(^|\/)(node_modules|\.git|\.agent-work|\.scratch)(\/|$)/;
const DERIVED = /^(area|mass|kg|ix|iy|zx|zy|rx|ry|i_|z_|s_|j_)/i;
const IMPORT = /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;

function listFiles(root, walk) {
  if (!walk) try {
    const run = args => execFileSync('git', ['-C', root, 'ls-files', '-z', ...args], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }).split('\0').filter(Boolean);
    return [...new Set([...run([]), ...run(['--others', '--exclude-standard'])])].sort();
  } catch { /* not a checkout: walk */ }
  const out = [], visit = rel => { for (const name of readdirSync(join(root, rel)).sort()) { const r = rel ? posix.join(rel, name) : name;
    if (SKIP.test(r)) continue; if (statSync(join(root, r)).isDirectory()) visit(r); else out.push(r); } };
  visit(''); return out;
}

export async function runLint({ root = resolve(JUDGE, '..'), walk = false, thresholds = readJson(join(JUDGE, 'thresholds.json')) } = {}) {
  const cfg = thresholds.lint, findings = [], find = (rule, file, line, message) => findings.push({ rule, file, line, message });
  const plantedRoot = /(^|\/)fixtures\/lint\//, files = listFiles(root, walk).filter(f => !plantedRoot.test(f) && !SKIP.test(f));
  const writers = cfg.fs_writers ?? ['packages/mcp/src/workspace.ts', 'packages/mcp/src/store.ts', 'packages/mcp/src/log.ts'];
  const judgeEntries = cfg.judge_entries ?? ['judge/lib/score.mjs', 'judge/lib/api.mjs'], dynamicImporters = cfg.dynamic_importers ?? ['packages/core/src/registry.ts'];
  let scanned = 0;
  for (const file of files) {
    if (SECRET_FILES.test(file)) find('secrets', file, 0, 'a credentials file is in the tree; move it out of the repository');
    let stat; try { stat = statSync(join(root, file)); } catch { continue; }
    if (!stat.isFile() || !TEXT.test(file) || stat.size > 1 << 20) continue;
    const text = readFileSync(join(root, file), 'utf8'), lines = text.split('\n'), count = lines.length - (text.endsWith('\n') ? 1 : 0); scanned++;
    const isCode = /\.(ts|mjs|js|sh)$/.test(file), isTest = /(^|\/)test\//.test(file), server = /^packages\/[^/]+\/src\/.*\.(ts|mjs|js)$/.test(file);
    const inJudge = file.startsWith('judge/'), mod = file.match(/^packages\/core\/src\/modules\/([^/]+)\//)?.[1];
    const cap = cfg.size.doc[file], limit = cap ? [cap[0], cap[1], Infinity] : isCode && !inJudge ? (isTest ? cfg.size.test : cfg.size.source) : null;
    if (limit) {
      if (count > limit[0]) find('size', file, 0, `${count} lines; limit ${limit[0]}; split the file`);
      if (stat.size > limit[1]) find('size', file, 0, `${stat.size} bytes; limit ${limit[1]}; split the file`);
    }
    lines.forEach((line, i) => {
      const n = i + 1, code = line.replace(/^\s*(\/\/|\*|\/\*).*$/, '');
      if (limit && line.length > limit[2]) find('size', file, n, `line of ${line.length} characters; limit ${limit[2]}`);
      if (MACHINE.test(line)) find('machine-path', file, n, 'machine-specific absolute path; derive it from the repository root');
      if (!inJudge || !/lint\.mjs$/.test(file)) for (const pattern of SECRETS) if (pattern.test(line)) find('secrets', file, n, 'looks like a credential; remove it and rotate the key');
      if (isCode) for (const m of [...code.matchAll(IMPORT), ...(mod && !isTest ? code.matchAll(URL_IMPORT) : [])]) {
        const spec = m[1]; if (!spec.startsWith('.')) continue;
        const target = posix.normalize(posix.join(posix.dirname(file), spec));
        if (mod && !isTest) {
          const other = target.match(/^packages\/core\/src\/modules\/([^/]+)\//)?.[1];
          if (other && other !== mod) find('module-boundary', file, n, `module ${mod} imports from module ${other}; reach it through init(get) and get('${other}').api`);
          if (/^packages\/core\/src\/registry(\.ts)?$/.test(target)) find('module-boundary', file, n, 'a module does not import the registry; it receives get() in init');
        }
        if (inJudge && target.startsWith('packages/')) find('judge-independence', file, n, 'the judge imports product code; load it by path through lib/table.mjs or lib/probes.mjs');
        if (!inJudge && target.startsWith('judge/') && !judgeEntries.includes(target)) find('judge-independence', file, n, `product code imports ${target}; only ${judgeEntries.join(', ')} are entries`);
      }
      if (!server) return;
      if (COMPUTED_IMPORT.test(code) && !dynamicImporters.includes(file)) find('module-boundary', file, n, `import() of a computed path outside the listed loaders (${dynamicImporters.join(', ')}); a module is reached through init(get)`);
      if (CREATE_REQUIRE.test(code)) find('module-boundary', file, n, 'require or createRequire in server code loads modules outside the import graph; use a static import');
      const net = NETWORK.exec(code); if (net) find('network', file, n, `${net[1] ? 'node:' + net[1] : 'a network call'} in server code; the server makes no network request and starts no process`);
      if (FS_WRITE.test(code) && !writers.includes(file)) find('fs-write', file, n, `file write outside the listed writers (${writers.join(', ')}); write through the store`);
      if (/\bconsole\.(log|info|debug|table|dir|error|warn|trace)\b|\bprocess\.(stdout|stderr)\b/.test(code) && file !== 'packages/mcp/src/transport.ts') find('stdout', file, n, 'server code prints nothing, on stdout or stderr; return the value');
      if (NONDETERMINISM.test(code)) find('determinism', file, n, 'clock, randomness, environment, host or eval in server code; results depend on the spec alone');
    });
    if (/^data\/.*\.json$/.test(file)) {
      let data; try { data = JSON.parse(text); } catch { find('provenance', file, 0, 'not valid JSON'); continue; }
      const stamp = (node, where) => {
        if (typeof node.source !== 'string' || node.source.length < 8 || typeof node.verified !== 'boolean') find('provenance', file, 0, `${where}: needs source (text) and verified (true or false)`);
        else if (node.verified && !(node.checked_by && node.checked_on)) find('provenance', file, 0, `${where}: verified:true needs checked_by and checked_on`);
      };
      const rows = data.sections ?? data.sheets;
      if (Array.isArray(rows)) {
        const fileLevel = typeof data.source === 'string' && typeof data.verified === 'boolean'; if (fileLevel) stamp(data, 'file');
        for (const row of rows) {
          if (!fileLevel || row.source !== undefined || row.verified !== undefined) stamp(row, row.name ?? 'entry');
          if (data.sections) for (const key of Object.keys(row)) if (DERIVED.test(key)) find('derived-in-data', file, 0, `${row.name}.${key}: a derived property is stored; keep dimensions only and compute it`);
        }
      } else { const visit = (node, where) => { if (node && typeof node === 'object' && !Array.isArray(node)) { if ('value' in node) stamp(node, where); else for (const [k, v] of Object.entries(node)) visit(v, where ? `${where}.${k}` : k); } }; visit(data, ''); }
    }
  }
  const tablePath = join(root, 'packages/mcp/src/tools/index.ts');
  if (existsSync(tablePath)) try {
    const { definitions } = await import(pathToFileURL(tablePath).href);
    const visit = (schema, where) => { for (const [key, prop] of Object.entries(schema?.properties ?? {})) {
      if ((prop.type === 'number' || prop.type === 'integer') && !cfg.unit_suffixes.some(s => key.endsWith(s)) && !cfg.unitless.includes(key) && !(prop.type === 'integer' && (cfg.unitless_integer ?? []).includes(key))) find('units', 'packages/mcp/src/tools/index.ts', 0, `${where}.${key}: a number without a unit suffix (${cfg.unit_suffixes.join(' ')})${(cfg.unitless_integer ?? []).includes(key) ? '; as a count of rows it is exempt only with type integer' : ''}`);
      visit(prop, `${where}.${key}`); visit(prop.items, `${where}.${key}[]`); } };
    for (const d of definitions) visit(d.inputSchema, d.name);
  } catch (error) { find('units', 'packages/mcp/src/tools/index.ts', 0, `the tool table does not load: ${String(error.message).slice(0, 120)}`); }
  const rules = {}; let weight = 0, sum = 0;
  for (const rule of Object.keys(cfg.weight)) { const count = findings.filter(f => f.rule === rule).length, score = count === 0 ? 1 : count <= cfg.allowance[rule] ? 0.5 : 0;
    rules[rule] = { count, allowance: cfg.allowance[rule], score }; weight += cfg.weight[rule]; sum += cfg.weight[rule] * score; }
  return { score: scanned ? sum / weight : 0, rules, findings, files: scanned };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), i = argv.indexOf('--root'), root = i < 0 ? resolve(JUDGE, '..') : resolve(argv[i + 1] ?? '');
  if (!existsSync(root)) { console.error(`lint: no folder ${root}`); process.exit(2); }
  const out = await runLint({ root, walk: argv.includes('--walk') });
  if (argv.includes('--json')) console.log(JSON.stringify(out));
  else {
    for (const f of out.findings) console.log(`finding ${f.rule} ${f.file}${f.line ? ':' + f.line : ''} ${f.message}`);
    console.log(`lint: score ${out.score.toFixed(3)}; ${out.findings.length} findings in ${out.files} files; rules below 1: ${Object.entries(out.rules).filter(([, r]) => r.score < 1).map(([k, r]) => `${k}(${r.count})`).join(', ') || 'none'}`);
  }
}
