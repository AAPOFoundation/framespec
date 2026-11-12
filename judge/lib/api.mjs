// api.mjs: the check interface and the score arithmetic shared by every judge script.
//
// A check module (checks/<suite>/<id>.mjs) default-exports:
//   { id,                      // equals the file name
//     preliminary?: true,      // structural checks: the row carries the label into every report
//     applies?(input, ctx),    // false -> row status "n/a", left out of the weighted total
//     run(input, ctx) }        // -> { score: 0..1, evidence: {...}, fix: 'what to change' }, or null for "n/a"
// Weights, parameters and bars are data (thresholds.json); a check holds no bar of its own.
// ctx = { thresholds, params, catalog, cladding, limits, root, judge }.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sectionProps } from './section.mjs';

export const JUDGE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
export const clamp01 = x => Math.max(0, Math.min(1, x));
export const round = (x, digits = 4) => Math.round(x * 10 ** digits) / 10 ** digits;
export const median = list => { const s = [...list].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };

// 1 at `good`, 0 at `bad`, linear between; either ordering of the two works. A non-finite value scores 0.
export function ramp(value, bad, good) {
  if (!Number.isFinite(value) || bad === good) return 0;
  return clamp01((value - bad) / (good - bad));
}
// Per-item scores -> one check score. The minimum carries weight so that one unbuildable item cannot hide in a good mean.
export function blend(scores, mix = { mean: 0.4, min: 0.6 }) {
  if (!scores.length) return null;
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  return mix.mean * mean + mix.min * Math.min(...scores);
}

// A name the document supplies (a member, panel or type id, a section or sheet name) as a check may quote it in `fix` or `evidence`:
// unchanged while it fits `max` bytes, else its head and three dots, so a report keeps to the size contract below whatever the parts are called.
export function label(name, max = 40) {
  if (name === null || name === undefined) return name;
  const text = String(name); if (Buffer.byteLength(text) <= max) return typeof name === 'object' ? text : name;
  let head = ''; for (const ch of text.slice(0, max)) { if (Buffer.byteLength(head + ch) > max - 3) break; head += ch; }
  return head + '...';
}

export async function loadChecks(dir) {
  const checks = [];
  for (const name of readdirSync(dir).filter(n => n.endsWith('.mjs')).sort()) {
    const check = (await import(pathToFileURL(join(dir, name)).href)).default;
    if (check?.id !== name.slice(0, -4) || typeof check.run !== 'function') throw Error(`${join(dir, name)}: default export needs id "${name.slice(0, -4)}" and run()`);
    checks.push(check);
  }
  return checks;
}

// One row per check. A check that throws, or returns a malformed result, scores 0 with status "error".
export async function runCheck(check, input, ctx) {
  const cfg = ctx.thresholds.checks?.[check.id] ?? {};
  const row = { id: check.id, weight: ctx.profile?.weights?.[check.id] ?? cfg.weight ?? 0, ...(check.preliminary ? { preliminary: true } : {}) };
  const fail = note => ({ ...row, status: 'error', score: 0, evidence: { error: String(note).slice(0, 160) }, fix: 'repair the check or the input; a check that cannot report scores 0' });
  try {
    if (check.applies && !check.applies(input, ctx)) return { ...row, status: 'n/a', score: null };
    const out = await check.run(input, { ...ctx, params: cfg.params ?? {} });
    if (out === null) return { ...row, status: 'n/a', score: null };
    if (!out || !Number.isFinite(out.score) || out.score < 0 || out.score > 1) return fail(`score ${out?.score} is outside 0..1`);
    if (!out.evidence || typeof out.evidence !== 'object' || Buffer.byteLength(JSON.stringify(out.evidence)) > 600) return fail('evidence must be an object of at most 600 bytes');
    if (typeof out.fix !== 'string' || Buffer.byteLength(out.fix) > 240 || (out.score < 1 && !out.fix)) return fail('fix must be a string of at most 240 bytes, present when the score is below 1');
    return { ...row, status: 'ok', score: round(out.score), evidence: out.evidence, fix: out.fix };
  } catch (error) { return fail(error.message); }
}

// mean  = weighted mean over rows with weight > 0 that applied; `quarantined` ids (checks that failed their own fixtures) count as 0.
// total = mean x factor, where factor = min over the suite's critical checks of floor + (1 - floor) x score. A weighted mean
//         alone lets one decisive failure (a member that cannot be bent) hide among many good rows; the factor keeps it visible
//         without turning it into a gate: a critical check at 0 scales the total to `critical_floor`, at 0.9 to 0.96 (floor 0.6).
// bar   = min(max_bar, max(accept, best - slack)) when the ratchet is enabled and a best is recorded, else accept.
export function aggregate(rows, suite, best = null, quarantined = [], notCritical = []) {
  const value = r => (quarantined.includes(r.id) ? 0 : r.score), counted = rows.filter(r => r.weight > 0 && r.status !== 'n/a');
  const weight = counted.reduce((n, r) => n + r.weight, 0), mean = weight ? counted.reduce((n, r) => n + r.weight * value(r), 0) / weight : 0;
  const floor = suite.critical_floor ?? 1, critical = counted.filter(r => (suite.critical ?? []).includes(r.id) && !notCritical.includes(r.id));
  const worst = critical.reduce((a, r) => (a === null || value(r) < value(a) ? r : a), null), factor = worst ? floor + (1 - floor) * value(worst) : 1;
  const rt = suite.ratchet, bar = rt?.enabled && best != null ? Math.min(rt.max_bar, Math.max(suite.accept, best - rt.slack)) : suite.accept;
  return { total: round(mean * factor), mean: round(mean), factor: round(factor), limited_by: factor < 1 ? worst.id : null, bar: round(bar), accepted: round(mean * factor) >= round(bar), counted: counted.length, weight, best };
}

export const textRow = r => `${r.status === 'ok' ? r.score.toFixed(3) : r.status.padEnd(5)} w${r.weight} ${r.id}${r.preliminary ? ' [preliminary]' : ''}` +
  (r.status === 'ok' && r.score < 1 ? `  fix: ${r.fix}` : r.status === 'error' ? `  ${r.evidence.error}` : '');

// Data context. The product's data/ folder is used when present; the selftest always passes the fixture folder.
// A fabrication profile (data/profiles/<id>.json) is data: `limits` override limits.json path by path, `rules` say which
// member shapes and panel curvature classes the shop can make, `weights` override check weights for that profile.
export const DEFAULT_PROFILE = 'conventional-2026';
export const dataDirOf = (root = resolve(JUDGE, '..')) => (existsSync(join(root, 'data', 'limits.json')) ? join(root, 'data') : join(JUDGE, 'fixtures', 'data'));
export const profileIds = dir => readdirSync(join(dir, 'profiles')).filter(n => n.endsWith('.json')).map(n => n.slice(0, -5)).sort();
export function loadContext({ root = resolve(JUDGE, '..'), data, thresholds, profile = DEFAULT_PROFILE } = {}) {
  const dir = data ?? dataDirOf(root);
  const limits = readJson(join(dir, 'limits.json')), fab = readJson(join(dir, 'profiles', profile + '.json'));
  const pick = (tree, path) => path.split('.').reduce((o, k) => o?.[k], tree);
  const lim = (path, fallback) => { const node = pick(fab.limits, path) ?? pick(limits, path); if (node?.value === undefined) { if (fallback !== undefined) return fallback; throw Error(`no limit ${path} in profile ${profile} or limits.json`); } return node.value; };
  const files = sub => existsSync(join(dir, sub)) ? readdirSync(join(dir, sub)).filter(n => n.endsWith('.json')).sort().map(n => readJson(join(dir, sub, n))) : [];
  const catalog = new Map(), cladding = new Map();
  for (const file of files('catalog')) for (const s of file.sections) catalog.set(s.name, { ...s, family: file.family, fy_mpa: file.fy_mpa, props: sectionProps({ ...s, family: file.family }, lim('steel.density_kg_m3')) });
  for (const file of files('cladding')) for (const s of file.sheets) cladding.set(s.name, s);
  // A member's section: a catalogue entry, or its own `custom` dimensions (non-standard, so it needs an engineer's approval).
  const section = m => catalog.get(m.section) ?? (m.custom?.family ? { name: m.section, ...m.custom, custom: true, fy_mpa: m.custom.fy_mpa, props: sectionProps(m.custom, lim('steel.density_kg_m3')) } : undefined);
  return { root, judge: JUDGE, dataDir: dir, thresholds: thresholds ?? readJson(join(JUDGE, 'thresholds.json')), limits, lim, catalog, cladding, section, profile: fab, rules: fab.rules };
}
