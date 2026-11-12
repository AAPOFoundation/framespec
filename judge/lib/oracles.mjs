// oracles.mjs: (1) verify the oracle table against itself three ways; (2) score a set of probes against the literals.
import { join } from 'node:path';
import { JUDGE, readJson } from './api.mjs';
import { closed, numeric, difference } from './oracle-methods.mjs';
export const oracleTable = () => readJson(join(JUDGE, 'oracles.json'));
// literal = closed form (tight) and closed form = numeric method (loose). An oracle with numeric: null is two-way and says so.
export function verifyOracles({ withNumeric = true } = {}, table = oracleTable()) {
  return table.oracles.map(o => {
    const row = { id: o.id, probe: o.probe, ways: 1, ok: false, note: '' };
    if (!o.derivation || o.derivation.length < 20) return { ...row, note: 'no derivation written beside the value' };
    if (o.refuses !== undefined) { try { new RegExp(o.refuses); } catch { return { ...row, note: 'the refusal pattern is not a regular expression' }; } return { ...row, ways: 0, ok: o.value === undefined, note: 'a refusal: the probe must throw a matching message' }; }
    if (!closed[o.probe]) return { ...row, note: 'no closed form in oracle-methods.mjs' };
    const c = closed[o.probe](o.inputs), d1 = difference(c, o.value, o.scale);
    if (!(d1 <= table.tolerance.literal_rel)) return { ...row, note: `literal and closed form differ by ${d1.toExponential(2)}` };
    row.ways = 2;
    if (numeric[o.probe] === null || o.numeric === null) return { ...row, ok: numeric[o.probe] === null && o.numeric === null, note: 'two-way: no numeric method' };
    if (!withNumeric) return { ...row, ok: true, note: 'numeric method skipped' };
    const d2 = difference(numeric[o.probe](o.inputs), c, o.scale ?? 1e-9);
    if (!(d2 <= table.tolerance.numeric_rel)) return { ...row, note: `closed form and numeric method differ by ${d2.toExponential(2)}` };
    return { ...row, ways: 3, ok: true };
  });
}
// Share of oracles (optionally those whose probe starts with one of `prefixes`) that a probe set answers within tolerance.
export function oracleAgreement(probes, { prefixes } = {}, table = oracleTable()) {
  const rows = table.oracles.filter(o => !prefixes || prefixes.some(p => o.probe.startsWith(p))).map(o => {
    const f = probes[o.probe]; if (typeof f !== 'function') return { id: o.id, probe: o.probe, status: 'missing', diff: null };
    if (o.refuses !== undefined) { try { f(structuredClone(o.inputs)); return { id: o.id, probe: o.probe, status: 'accepted', diff: null }; }
      catch (error) { return { id: o.id, probe: o.probe, status: new RegExp(o.refuses, 'i').test(String(error?.message)) ? 'ok' : 'unclear', diff: null, note: String(error?.message).slice(0, 100) }; } }
    try { const diff = difference(f(structuredClone(o.inputs)), o.value, o.scale); return { id: o.id, probe: o.probe, status: diff <= (o.tol_rel ?? table.tolerance.product_rel) ? 'ok' : 'off', diff }; }
    catch (error) { return { id: o.id, probe: o.probe, status: 'threw', diff: null, note: String(error?.message).slice(0, 100) }; }
  });
  return { rows, score: rows.length ? rows.filter(r => r.status === 'ok').length / rows.length : null };
}
