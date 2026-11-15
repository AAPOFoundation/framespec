// Contract section 8, `cage-convergence`, on each reference cage:
//   (a) the product's cage.point at the dyadic parameters (i/4, j/4) of every face against the judge's limit points there: the
//       masks applied to the vertices of the judge's level-2 refinement, which are exact limit points (`position_m_per_m`);
//   (b) the largest distance from the judge's raw level-k vertices at those parameters (the i/2 points at k = 1) to the product's
//       points falls by at most `error_ratio` per level, k = 1 to `levels` (`levels_above_100_faces` on a larger cage);
//       a level already within the tolerance of (a) passes.
// The cage scores the lower of the two shares, each through the ramp. n/a without cage probes.
import { blend, ramp } from '../../lib/api.mjs';
import { loadProbes } from '../../lib/probes.mjs';
import { adjacency, ask, hasCageProbes, isPoint, latticeOf, levelsOf, maskPoint, referenceSet, rowReport, rowScore } from '../../lib/cage.mjs';
import { dist } from '../../lib/geom.mjs';
export function convergence(probes, { cages, params, mix }) {
  const per = referenceSet(cages).map(ref => {
    const K = ref.mesh.F.length > 100 ? params.levels_above_100_faces : params.levels, levels = levelsOf(ref, K), lattice = latticeOf(ref), tol = params.position_m_per_m * ref.scale;
    ref.limits ??= (a2 => lattice.map(x => maskPoint(levels[2], x.v2, a2)))(adjacency(levels[2]));
    let okA = 0, first = null; const err = Array(K + 1).fill(0);
    lattice.forEach((x, q) => { const at = [x.i / 4, x.j / 4], face = ref.cage.faces[x.f].id, r = ask(probes, 'cage.point', { surface: ref.surface, face, at }), got = r.ok && isPoint(r.value) ? r.value : null;
      const d = got ? dist(got, ref.limits[q]) : Infinity; if (d <= tol) okA++; else first ??= `${face} at [${at}]: ${got ? `${d.toExponential(1)} m` : r.ok ? 'not a point' : r.note}`;
      let v = x.v2; for (let k = 1; k <= K; k++) { if (k > 2) v = levels[k].vp.get(v);
        if (k === 1 && x.v1 === null) continue; err[k] = Math.max(err[k], got ? dist(levels[k].P[k === 1 ? x.v1 : v], got) : Infinity); } });
    let okB = 0; for (let k = 1; k < K; k++) { if (err[k + 1] <= params.error_ratio * err[k] || err[k + 1] <= tol) okB++; else first ??= `raw error ${err[k].toExponential(2)} at level ${k} then ${err[k + 1].toExponential(2)}`; }
    return { name: ref.name, items: lattice.length + K - 1, shares: [okA / lattice.length, okB / (K - 1)], first }; });
  return rowScore(per, params, ramp, blend, mix);
}
export default { id: 'cage-convergence', async run(input, ctx) {
  const loaded = await loadProbes(input.root); if (!hasCageProbes(loaded)) return null;
  const r = convergence(loaded.probes, { cages: input.package?.checks?.['cage-convergence']?.cages, params: ctx.params, mix: ctx.thresholds.aggregation });
  return r && rowReport(r, 'cage.point must be the limit of the refinement rules at dyadic parameters');
} };
