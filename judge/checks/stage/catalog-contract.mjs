// Catalogue and model behaviour the probes do not carry (lib/contract.mjs): provenance flags, profile limits, the spec hash.
import { dataDirOf } from '../../lib/api.mjs';
import { contractScore } from '../../lib/contract.mjs';
import { loadProduct } from '../../lib/probes.mjs';
export default { id: 'catalog-contract', async run(input, ctx) {
  const p = await loadProduct(input.root), catalog = p.api('catalog');
  if (!catalog || typeof p.model?.specHash !== 'function') return { score: 0, evidence: { catalog: !!catalog, spec_hash: typeof p.model?.specHash, faults: p.faults.slice(0, 2) }, fix: 'the catalog module and specHash in packages/core/src/model.ts must both load' };
  const r = contractScore({ catalog, specHash: p.model.specHash, dataDir: dataDirOf(input.root) }, ctx.thresholds.aggregation), off = r.rows.filter(x => !x.ok);
  return { score: r.score, evidence: { rows: r.rows.length, failed: off.map(x => `${x.id}: ${x.note}`.slice(0, 120)).slice(0, 3) }, fix: off.length ? `repair: ${off.map(x => x.id).join(', ')}` : '' };
} };
