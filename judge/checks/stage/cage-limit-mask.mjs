// Contract section 8, `cage-limit-mask`: the product's cage.vertex position against the limit masks of section 3 at every
// live vertex of each reference cage: (n^2 P + 4 sum e_i + sum f_i) / (n (n + 5)) at a smooth vertex, (A + 4 P + B) / 6 with
// two sharp edges, P with three or more. Tolerance `position_m_per_m` times the cage's scale. n/a without cage probes.
import { blend, ramp } from '../../lib/api.mjs';
import { loadProbes } from '../../lib/probes.mjs';
import { ask, hasCageProbes, maskPoint, pointDiff, referenceSet, rowReport, rowScore } from '../../lib/cage.mjs';
export function limitMask(probes, { cages, params, mix }) {
  const per = referenceSet(cages).map(ref => { let ok = 0, n = 0, first = null;
    for (const v of [...ref.adj.vf.keys()].sort((a, b) => a - b)) { const r = ask(probes, 'cage.vertex', { surface: ref.surface, vertex: v }), d = r.ok ? pointDiff(r.value?.p, maskPoint(ref.mesh, v, ref.adj)) : Infinity; n++;
      if (d <= params.position_m_per_m * ref.scale) ok++; else first ??= `vertex ${v}: ${r.ok ? `${d.toExponential(1)} m` : r.note}`; }
    return { name: ref.name, items: n, shares: [ok / n], first }; });
  return rowScore(per, params, ramp, blend, mix);
}
export default { id: 'cage-limit-mask', async run(input, ctx) {
  const loaded = await loadProbes(input.root); if (!hasCageProbes(loaded)) return null;
  const r = limitMask(loaded.probes, { cages: input.package?.checks?.['cage-limit-mask']?.cages, params: ctx.params, mix: ctx.thresholds.aggregation });
  return r && rowReport(r, 'cage.vertex p must be the limit mask of the contract');
} };
