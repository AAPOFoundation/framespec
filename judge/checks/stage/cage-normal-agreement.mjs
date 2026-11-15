// Contract section 8, `cage-normal-agreement`. At every smooth irregular vertex of each reference cage: the product's
// cage.normal at the vertex's corner of each incident face against the mask normal t1 x t2 (within `corner_rad`), and at
// 2^-near_exponent along that face's diagonal (within `near_rad`). At every sharp irregular vertex, the one-sided normals of
// two faces that share a smooth edge there, each at 2^-near_exponent along its diagonal, agree within `one_sided_rad`.
// Angles by atan2(|a x b|, a . b). n/a without cage probes.
import { blend, ramp } from '../../lib/api.mjs';
import { loadProbes } from '../../lib/probes.mjs';
import { angle, ask, hasCageProbes, isPoint, maskNormal, referenceSet, rowReport, rowScore, vertexInfo } from '../../lib/cage.mjs';
const C = [[0, 0], [1, 0], [1, 1], [0, 1]];
export function normalAgreement(probes, { cages, params, mix }) {
  const h = 2 ** -params.near_exponent, near = c => C[c].map(x => (x ? 1 - h : h));
  const per = referenceSet(cages).map(ref => { let ok = 0, n = 0, first = null;
    const normal = (f, at) => { const r = ask(probes, 'cage.normal', { surface: ref.surface, face: ref.cage.faces[f].id, at }); return r.ok && isPoint(r.value) ? r.value : null; };
    const item = (a, b, bound, what) => { n++; const d = a && b ? angle(a, b) : Infinity; if (d <= bound) ok++; else first ??= `${what}: ${Number.isFinite(d) ? `${d.toExponential(1)} rad` : 'no normal'}`; };
    for (const v of [...ref.adj.vf.keys()].sort((a, b) => a - b)) { const info = vertexInfo(ref.mesh, ref.adj, v); if (info.cls !== 'irregular') continue;
      if (info.k === 0) { const N = maskNormal(ref.mesh, v, ref.adj);
        for (const { f, c } of info.around) { item(normal(f, C[c]), N, params.corner_rad, `vertex ${v} corner of ${ref.cage.faces[f].id}`); item(normal(f, near(c)), N, params.near_rad, `vertex ${v} near corner of ${ref.cage.faces[f].id}`); } }
      else for (const x of info.around) for (const y of info.around) { if (x.f >= y.f) continue;
        const fx = ref.mesh.F[x.f], fy = ref.mesh.F[y.f], w = [fx[(x.c + 1) % 4], fx[(x.c + 3) % 4]].find(q => [fy[(y.c + 1) % 4], fy[(y.c + 3) % 4]].includes(q));
        if (w === undefined || info.sharp.includes(w)) continue;
        item(normal(x.f, near(x.c)), normal(y.f, near(y.c)), params.one_sided_rad, `vertex ${v} one-sided ${ref.cage.faces[x.f].id}|${ref.cage.faces[y.f].id}`); } }
    return { name: ref.name, items: n, shares: [n ? ok / n : 1], first }; });
  return rowScore(per, params, ramp, blend, mix);
}
export default { id: 'cage-normal-agreement', async run(input, ctx) {
  const loaded = await loadProbes(input.root); if (!hasCageProbes(loaded)) return null;
  const r = normalAgreement(loaded.probes, { cages: input.package?.checks?.['cage-normal-agreement']?.cages, params: ctx.params, mix: ctx.thresholds.aggregation });
  return r && rowReport(r, 'cage.normal must be exterior and agree with the mask normal at irregular corners');
} };
