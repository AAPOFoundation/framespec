// Contract section 8, `cage-normal-agreement`, rebuilt by fs-judge20 (review s14 finding 6): the product's cage.normal against
// the judge's own exterior normal at the same parameter, on each reference cage, in shares per kind and per approach exponent
// (the cage scores the lowest, so a product wrong only at the deepest exponents is not averaged with the shallow ones):
//   corner     at every smooth irregular vertex, the normal at the vertex's corner of each incident face against the mask
//              normal t1 x t2 (`corner_rad`); this one point is the contract's own definition there
//   approach   at every irregular vertex of any kind, at 2^-m along the diagonal of each incident face, m in
//              `approach_exponents`, against the tangent masks of the face point that m local refinement steps make there
//              (lib/cage.mjs approachNormal), which is that parameter's limit point (`same_rad`)
//   interior   on every face, at the nine interior points (i/4, j/4) against the masks of the judge's whole-cage level-2
//              refinement, whose vertices there are smooth four-edge limit points; and on every regular face at the
//              off-lattice points `off_lattice`, against its window's normal S_s x S_t (`same_rad`)
// Until fs-judge20 the row compared normals near a corner with the mask normal at the corner (1e-3 rad at 2^-20, which the exact
// surface exceeds at valence 6 and 7) and the one-sided normals of two faces across a smooth edge (1e-5 rad, which assumes a
// tangent plane that concave crease and boundary corners do not have), so the judge's right stub scored 0 on cages built from
// contract inputs, while normals were read nowhere away from irregular vertices. Angles by atan2(|a x b|, a . b). n/a without
// cage probes.
import { blend, ramp } from '../../lib/api.mjs';
import { loadProbes } from '../../lib/probes.mjs';
import { adjacency, angle, approachNormal, ask, bspline, faceRegular, hasCageProbes, isPoint, latticeOf, levelsOf, maskNormal, referenceSet, rowReport, rowScore, vertexInfo, windowOf } from '../../lib/cage.mjs';
import { cross, len, mul } from '../../lib/geom.mjs';
const C = [[0, 0], [1, 0], [1, 1], [0, 1]], unit = a => mul(a, 1 / len(a));
// The judge's normals of one reference cage, kept with it: interior lattice and off-lattice points per face, approach points per
// irregular corner (they depend on the parameters only, so every product read against this cage reuses them).
export function reference(ref, params) {
  const key = JSON.stringify([params.approach_exponents, params.off_lattice]); if (ref.normals?.key === key) return ref.normals;
  const m2 = levelsOf(ref, 2)[2], a2 = adjacency(m2), items = [];
  for (const x of latticeOf(ref)) if (x.i > 0 && x.i < 4 && x.j > 0 && x.j < 4) items.push({ kind: 'interior', f: x.f, at: [x.i / 4, x.j / 4], n: maskNormal(m2, x.v2, a2) });
  ref.mesh.F.forEach((_, f) => { const reg = faceRegular(ref.mesh, ref.adj, f), W = reg && windowOf(ref.mesh, ref.adj, f, reg); if (!W) return;
    for (const at of params.off_lattice) { const d = bspline(W, ...at); items.push({ kind: 'interior', f, at, n: unit(cross(d.su, d.sv)) }); } });
  for (const v of [...ref.adj.vf.keys()].sort((a, b) => a - b)) { const info = vertexInfo(ref.mesh, ref.adj, v); if (info.cls !== 'irregular') continue;
    for (const { f, c } of info.around) {
      if (info.k === 0) items.push({ kind: 'corner', f, at: C[c], n: maskNormal(ref.mesh, v, ref.adj), v });
      for (const m of params.approach_exponents) { const h = 2 ** -m; items.push({ kind: 'approach', m, f, at: C[c].map(x => (x ? 1 - h : h)), n: approachNormal(ref.mesh, f, c, m), v }); } } }
  return (ref.normals = { key, items });
}
export function normalAgreement(probes, { cages, params, mix }) {
  const per = referenceSet(cages).map(ref => { const kinds = {}; let first = null;
    for (const it of reference(ref, params).items) { const face = ref.cage.faces[it.f].id, r = ask(probes, 'cage.normal', { surface: ref.surface, face, at: it.at }), got = r.ok && isPoint(r.value) ? r.value : null;
      const d = got ? angle(got, it.n) : Infinity, k = (kinds[it.kind === 'approach' ? `approach ${it.m}` : it.kind] ??= [0, 0]); k[1]++;
      if (d <= (it.kind === 'corner' ? params.corner_rad : params.same_rad)) k[0]++;
      else first ??= `${it.kind} ${it.v !== undefined ? `vertex ${it.v} ` : ''}${face} at [${it.at.map(x => +x.toPrecision(6))}]: ${Number.isFinite(d) ? `${d.toExponential(1)} rad` : r.ok ? 'not a normal' : r.note}`; }
    const counted = Object.values(kinds).filter(k => k[1] > 0);
    return { name: ref.name, items: counted.reduce((n, k) => n + k[1], 0), shares: counted.map(k => k[0] / k[1]), first }; });
  return rowScore(per, params, ramp, blend, mix);
}
export default { id: 'cage-normal-agreement', async run(input, ctx) {
  const loaded = await loadProbes(input.root); if (!hasCageProbes(loaded)) return null;
  const r = normalAgreement(loaded.probes, { cages: input.package?.checks?.['cage-normal-agreement']?.cages, params: ctx.params, mix: ctx.thresholds.aggregation });
  return r && rowReport(r, 'cage.normal must be the exterior normal of the limit surface at the parameter asked');
} };
