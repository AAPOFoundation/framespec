// Product probes against the oracle literals. A package profile may limit the oracles to its own probe prefixes.
import { loadProbes } from '../../lib/probes.mjs';
import { oracleAgreement } from '../../lib/oracles.mjs';
export default { id: 'oracle-agreement', async run(input) {
  const loaded = await loadProbes(input.root), prefixes = input.package?.checks?.['oracle-agreement']?.probes, r = oracleAgreement(loaded.probes, { prefixes });
  if (r.score === null) return null;
  const off = r.rows.filter(x => x.status !== 'ok');
  return { score: loaded.source === 'stub' ? 0 : r.score, evidence: { source: loaded.source, oracles: r.rows.length, agree: r.rows.length - off.length, first: off.slice(0, 4).map(x => `${x.id}:${x.status}`), faults: loaded.faults.slice(0, 2) },
    fix: loaded.source === 'stub' ? 'no product module exports probes yet; add probes to packages/core/src/modules/<id>/module.ts' : off.length ? `make these probes return the oracle value: ${off.slice(0, 4).map(x => x.probe).join(', ')} (see judge/oracles.json for inputs and derivations)` : '' };
} };
