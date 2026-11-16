// Contract section 8, `cage-regular-bicubic`: on every regular face of each reference cage, at the 9 x 9 lattice (i/8, j/8),
// the product's cage.point against the 10 x 10 comparator of section 3 (the face's window at rows and columns 3 to 6 of a
// clamped net, read by lib/patch.mjs). Tolerance `position_m_per_m` times the cage's largest coordinate magnitude (at least 1).
// fs-judge20 (review s14 finding 6): also at the off-lattice points `off_lattice`, so that a product exact on the 1/8 lattice and
// wrong between it is read.
// A package may name the cages it is held to (`cages` in its profile); n/a while the product exports no cage probe.
import { blend, ramp } from '../../lib/api.mjs';
import { loadProbes } from '../../lib/probes.mjs';
import { ask, comparator, faceRegular, hasCageProbes, pointDiff, referenceSet, rowReport, rowScore, windowOf } from '../../lib/cage.mjs';
export function regularBicubic(probes, { cages, params, mix }) {
  const per = referenceSet(cages).map(ref => { let ok = 0, n = 0, first = null;
    ref.mesh.F.forEach((_, f) => { const reg = faceRegular(ref.mesh, ref.adj, f); if (!reg) return; const W = windowOf(ref.mesh, ref.adj, f, reg), face = ref.cage.faces[f].id;
      const params9 = [...Array.from({ length: 81 }, (_, q) => [Math.floor(q / 9) / 8, (q % 9) / 8]), ...(params.off_lattice ?? [])];
      for (const at of params9) { const r = ask(probes, 'cage.point', { surface: ref.surface, face, at }), d = r.ok ? pointDiff(r.value, comparator(W, ...at)) : Infinity; n++;
        if (d <= params.position_m_per_m * ref.scale) ok++; else first ??= `${face} at [${at}]: ${r.ok ? `${d.toExponential(1)} m` : r.note}`; } });
    return { name: ref.name, items: n, shares: [n ? ok / n : 1], first }; });
  return rowScore(per, params, ramp, blend, mix);
}
export default { id: 'cage-regular-bicubic', async run(input, ctx) {
  const loaded = await loadProbes(input.root); if (!hasCageProbes(loaded)) return null;
  const r = regularBicubic(loaded.probes, { cages: input.package?.checks?.['cage-regular-bicubic']?.cages, params: ctx.params, mix: ctx.thresholds.aggregation });
  return r && rowReport(r, 'cage.point must equal the uniform bicubic of the face window (reflected row on a sharp side)');
} };
