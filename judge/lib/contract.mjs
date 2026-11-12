// contract.mjs: behaviour of the product's catalogue and model that no probe carries, measured by the judge itself:
// provenance flags pass through unchanged, a fabrication profile's limit wins over limits.json, and the spec hash ignores the
// design's name and the order of keys while seeing every other change. Each row is { id, ok, note }.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { blend, readJson } from './api.mjs';
const firstLimit = (tree, path = []) => { for (const [k, v] of Object.entries(tree ?? {})) { if (v && typeof v === 'object' && typeof v.value === 'number') return { path: [...path, k].join('.'), value: v.value };
  if (v && typeof v === 'object' && !Array.isArray(v)) { const hit = firstLimit(v, [...path, k]); if (hit) return hit; } } return null; };
const nest = (path, leaf) => path.split('.').reduceRight((inner, key) => ({ [key]: inner }), leaf);
export function contractRows({ catalog, specHash, dataDir }) {
  const rows = [], row = (id, run) => { try { const note = run(); rows.push({ id, ok: !note, note: note || '' }); } catch (error) { rows.push({ id, ok: false, note: `threw: ${String(error?.message).slice(0, 100)}` }); } };
  const files = sub => (existsSync(join(dataDir, sub)) ? readdirSync(join(dataDir, sub)).filter(n => n.endsWith('.json')).sort().map(n => readJson(join(dataDir, sub, n))) : []);
  const stamps = (list, key) => list.flatMap(file => file[key].map(r => ({ name: r.name, ...(r.source !== undefined || r.verified !== undefined ? { source: r.source, verified: r.verified } : { source: file.source, verified: file.verified }) })));
  const flags = (id, want, got) => row(id, () => { if (!want.length) return 'no data rows to compare'; const have = new Map((got() ?? []).map(r => [r.name, r]));
    const off = want.find(w => have.get(w.name)?.verified !== w.verified || have.get(w.name)?.source !== w.source); return off ? `${off.name}: data says verified ${off.verified}, the product reports ${have.get(off.name)?.verified}` : ''; });
  flags('section-flags', stamps(files('catalog'), 'sections'), () => catalog.sections());
  flags('sheet-flags', stamps(files('cladding'), 'sheets'), () => catalog.sheets());
  const lim = firstLimit(readJson(join(dataDir, 'limits.json')));
  row('limit-falls-back', () => (lim && catalog.limit(lim.path) === lim.value && catalog.limit(lim.path, { id: 'judge', limits: {} }) === lim.value ? '' : `limit(${lim?.path}) without a profile value must be ${lim?.value}`));
  row('limit-profile-wins', () => { const want = lim.value * 2 + 1, got = catalog.limit(lim.path, { id: 'judge', limits: nest(lim.path, { value: want, source: 'judge probe', verified: false }) });
    return got === want ? '' : `limit(${lim.path}, profile) returned ${got} where the profile says ${want}`; });
  const spec = { id: 'a', profile: 'conventional-2026', surface: { kind: 'extrude', arch: { span_m: 6, rise_m: 2.4 }, length_m: 9 } };
  const shuffled = { surface: { length_m: 9, arch: { rise_m: 2.4, span_m: 6 }, kind: 'extrude' }, profile: 'conventional-2026', id: 'a' };
  row('hash-ignores-id', () => (typeof specHash(spec) === 'string' && specHash(spec).length >= 16 && specHash(spec) === specHash({ ...spec, id: 'b' }) ? '' : 'two specs that differ only in id must hash alike'));
  row('hash-ignores-key-order', () => (specHash(spec) === specHash(shuffled) ? '' : 'the same spec with its keys in another order must hash alike'));
  row('hash-sees-content', () => (specHash(spec) !== specHash({ ...spec, surface: { ...spec.surface, length_m: 9.001 } }) && specHash(spec) !== specHash({ ...spec, profile: 'robotic-forming' }) ? '' : 'a changed length or profile must change the hash'));
  return rows;
}
// Each row is one behaviour, so the score weighs the lowest row (thresholds `aggregation`): one behaviour wrong is not carried by six right.
export const contractScore = (input, mix) => { const rows = contractRows(input); return { rows, score: blend(rows.map(r => +r.ok), mix) }; };
