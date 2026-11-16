// Contract section 8, `cage-convergence`, on each reference cage:
//   (a) the product's cage.point at the dyadic parameters (i/4, j/4) of every face against the judge's limit points there: the
//       masks applied to the vertices of the judge's level-2 refinement, which are exact limit points (`position_m_per_m`);
//   (b) the largest distance from the judge's raw level-k vertices at those parameters (the i/2 points at k = 1) to the product's
//       points falls by at most `error_ratio` per level, k = 1 to `levels` (`levels_above_100_faces` on a larger cage);
//       a level already within the tolerance of (a) passes.
// fs-judge20 (review s14 finding 6):
//   (a') at every irregular vertex, the product's cage.point at 2^-m along the diagonal of each incident face, m in
//       `approach_exponents`, against the limit point there by local refinement and the position mask (lib/cage.mjs
//       approachLimit), which shares no evaluation with the stub; a product exact on a lattice and wrong between is read here
//   (b) the ratio bound is the larger of `error_ratio` and the subdominant eigenvalue at the cage's smooth vertex of most edges
//       (lib/cage.mjs subdominant): contract inputs make vertices of 12 and 16 edges (four extrusions about a vertex and their
//       side faces), where the right stub's raw ratio is 0.513 and 0.548, over the roadmap's 0.5, which is the four-edge value
// The cage scores the lowest of the three shares, each through the ramp. n/a without cage probes.
import { blend, ramp } from '../../lib/api.mjs';
import { loadProbes } from '../../lib/probes.mjs';
import { adjacency, approachLimit, ask, hasCageProbes, isPoint, latticeOf, levelsOf, maskPoint, referenceSet, rowReport, rowScore, subdominant, vertexInfo } from '../../lib/cage.mjs';
import { dist } from '../../lib/geom.mjs';
const C = [[0, 0], [1, 0], [1, 1], [0, 1]];
function approach(ref, exps) {
  const key = JSON.stringify(exps); if (ref.approach?.key === key) return ref.approach; const items = []; let nmax = 0;
  for (const v of [...ref.adj.vf.keys()].sort((a, b) => a - b)) { const info = vertexInfo(ref.mesh, ref.adj, v); if (info.k === 0) nmax = Math.max(nmax, info.n); if (info.cls !== 'irregular') continue;
    for (const { f, c } of info.around) for (const m of exps) { const h = 2 ** -m; items.push({ f, at: C[c].map(x => (x ? 1 - h : h)), p: approachLimit(ref.mesh, f, c, m).p, v }); } }
  return (ref.approach = { key, items, nmax });
}
export function convergence(probes, { cages, params, mix }) {
  const per = referenceSet(cages).map(ref => {
    const K = ref.mesh.F.length > 100 ? params.levels_above_100_faces : params.levels, levels = levelsOf(ref, K), lattice = latticeOf(ref), tol = params.position_m_per_m * ref.scale;
    ref.limits ??= (a2 => lattice.map(x => maskPoint(levels[2], x.v2, a2)))(adjacency(levels[2]));
    let first = null; const near = approach(ref, params.approach_exponents ?? []), bound = Math.max(params.error_ratio, near.nmax > 4 ? subdominant(near.nmax) : 0); let okC = 0;
    for (const it of near.items) { const face = ref.cage.faces[it.f].id, r = ask(probes, 'cage.point', { surface: ref.surface, face, at: it.at }), d = r.ok && isPoint(r.value) ? dist(r.value, it.p) : Infinity;
      if (d <= tol) okC++; else first ??= `${face} at [${it.at.map(x => +x.toPrecision(6))}] near vertex ${it.v}: ${Number.isFinite(d) ? `${d.toExponential(1)} m` : r.ok ? 'not a point' : r.note}`; }
    let okA = 0; const err = Array(K + 1).fill(0);
    lattice.forEach((x, q) => { const at = [x.i / 4, x.j / 4], face = ref.cage.faces[x.f].id, r = ask(probes, 'cage.point', { surface: ref.surface, face, at }), got = r.ok && isPoint(r.value) ? r.value : null;
      const d = got ? dist(got, ref.limits[q]) : Infinity; if (d <= tol) okA++; else first ??= `${face} at [${at}]: ${got ? `${d.toExponential(1)} m` : r.ok ? 'not a point' : r.note}`;
      let v = x.v2; for (let k = 1; k <= K; k++) { if (k > 2) v = levels[k].vp.get(v);
        if (k === 1 && x.v1 === null) continue; err[k] = Math.max(err[k], got ? dist(levels[k].P[k === 1 ? x.v1 : v], got) : Infinity); } });
    let okB = 0; for (let k = 1; k < K; k++) { if (err[k + 1] <= bound * err[k] || err[k + 1] <= tol) okB++; else first ??= `raw error ${err[k].toExponential(2)} at level ${k} then ${err[k + 1].toExponential(2)} (ratio bound ${bound.toFixed(3)})`; }
    return { name: ref.name, items: lattice.length + K - 1 + near.items.length, shares: [okA / lattice.length, okB / (K - 1), ...(near.items.length ? [okC / near.items.length] : [])], first }; });
  return rowScore(per, params, ramp, blend, mix);
}
export default { id: 'cage-convergence', async run(input, ctx) {
  const loaded = await loadProbes(input.root); if (!hasCageProbes(loaded)) return null;
  const r = convergence(loaded.probes, { cages: input.package?.checks?.['cage-convergence']?.cages, params: ctx.params, mix: ctx.thresholds.aggregation });
  return r && rowReport(r, 'cage.point must be the limit of the refinement rules at dyadic parameters');
} };
