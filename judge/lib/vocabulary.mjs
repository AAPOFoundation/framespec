// vocabulary.mjs: the advice in a check's `fix` may only name things an agent can act on. Two kinds of name are read out of a
// fix text: words in snake_case (frame_set, rib_spacing_m, area_m2) and pairs written key:value with no space (kind:"sheets",
// loads.preliminary:true). Each must be a tool name, a tool argument or a key of the design document; where the argument has
// a closed list of values, the value must be on it. Advice in plain words ("use a deeper section") is not read: whether such
// advice can be followed is for a reviewer, and the row says nothing about it.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { JUDGE, loadChecks, loadContext, readJson, runCheck } from './api.mjs';
import { applyOps } from './cases.mjs';
export function namedIn(text) {
  const pairs = [...text.matchAll(/(?<![\w.])([a-z][\w.]*):(?:"([\w.-]+)"|([\w.-]+))/g)].map(m => [m[1], m[2] ?? m[3]]);
  const words = [...new Set([...(text.match(/(?<![\w.-])[a-z][a-z0-9]*(?:_[a-z0-9]+)+(?![\w-])/g) ?? []), ...pairs.flatMap(([key]) => key.split('.'))])];
  return { words, pairs };
}
// Names a tool table offers (tool names, every property of every input schema, closed value lists) and the keys of documents.
export function vocabularyOf(definitions, docs = []) {
  const tools = new Set(definitions.map(d => d.name)), args = new Set(), values = new Map(), keys = new Set();
  const schema = s => { if (Array.isArray(s)) return s.forEach(schema); if (!s || typeof s !== 'object') return;
    for (const [name, sub] of Object.entries(s.properties ?? {})) { args.add(name); if (Array.isArray(sub?.enum)) values.set(name, new Set([...(values.get(name) ?? []), ...sub.enum.map(String)])); }
    for (const sub of Object.values(s)) schema(sub); };
  const walk = o => { if (Array.isArray(o)) return o.forEach(walk); if (!o || typeof o !== 'object') return; for (const [k, v] of Object.entries(o)) { keys.add(k); walk(v); } };
  definitions.forEach(d => schema(d.inputSchema)); docs.forEach(walk);
  return { tools, args, values, keys };
}
// texts: [{ check, fix }]. The score is the share of names that exist; a text with no name in it does not count either way.
export function vocabularyScore(texts, v) {
  let named = 0; const unknown = [];
  for (const { check, fix } of texts) { const n = namedIn(fix);
    for (const word of n.words) { named++; if (!v.tools.has(word) && !v.args.has(word) && !v.keys.has(word)) unknown.push({ check, name: word }); }
    for (const [key, value] of n.pairs) { const list = v.values.get(key.split('.').at(-1)); if (!list) continue; named++; if (!list.has(value)) unknown.push({ check, name: `${key}:${value}` }); } }
  return { score: named ? 1 - unknown.length / named : 1, named, unknown };
}
// Every distinct fix text the design checks give on the judge's own fixture cases, and the fixture documents themselves.
export async function fixtureFixes() {
  const dir = join(JUDGE, 'fixtures', 'design'), data = join(JUDGE, 'fixtures', 'data'), seen = new Set(), texts = [], docs = [];
  for (const name of readdirSync(join(dir, 'base')).filter(n => n.endsWith('.json')).sort()) docs.push(readJson(join(dir, 'base', name)));
  for (const check of await loadChecks(join(JUDGE, 'checks', 'design'))) { let cases = []; try { cases = readJson(join(dir, check.id + '.cases.json')); } catch { /* fixtures-complete reports a check with no cases */ }
    for (const c of cases) { let r; try { r = await runCheck(check, applyOps(readJson(join(dir, 'base', c.base + '.json')), c.ops), loadContext({ data, profile: c.profile })); } catch { continue; }
      if (r.fix && !seen.has(check.id + r.fix)) { seen.add(check.id + r.fix); texts.push({ check: check.id, fix: r.fix }); } } }
  return { texts, docs };
}
