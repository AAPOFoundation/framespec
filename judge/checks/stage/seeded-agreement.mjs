// Product probes against the judge's closed forms at inputs drawn from a seed (lib/seeded.mjs). The seed comes from the
// orchestrator (check-run.mjs --seed) or, by default, from the lock seal, so the questions are in no file of the tree.
import { loadProbes } from '../../lib/probes.mjs';
import { seededAgreement } from '../../lib/seeded.mjs';
export default { id: 'seeded-agreement', async run(input, ctx) {
  const loaded = await loadProbes(input.root), prefixes = input.package?.checks?.['seeded-agreement']?.probes ?? input.package?.checks?.['oracle-agreement']?.probes;
  const r = seededAgreement(loaded.probes, { seed: input.seed ?? 'unseeded', prefixes, samples: ctx.params.samples, bad_share: ctx.params.bad_share, mix: ctx.thresholds.aggregation });
  if (r.score === null) return null;
  const low = r.rows.filter(x => x.share < 1).sort((a, b) => a.share - b.share);
  return { score: loaded.source === 'stub' ? 0 : r.score, evidence: { source: loaded.source, seed_id: r.seed_id, probes: r.rows.length, asked_each: ctx.params.samples, below_1: low.slice(0, 5).map(x => `${x.probe}=${x.missing ? 'missing' : x.share.toFixed(2)}`) },
    fix: loaded.source === 'stub' ? 'no product module exports probes yet' : low.length ? `these probes disagree with the closed form on seeded inputs: ${low.slice(0, 4).map(x => x.probe).join(', ')}; node judge/check-run.mjs --suite stage --package <id> --json shows one failing input each` : '' };
} };
