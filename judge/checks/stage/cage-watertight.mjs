// Contract section 8, `cage-watertight`, the stage half, on the cage the product's cage.build returns for each reference input:
//   every edge on at most two faces that traverse it in opposite senses, in the cage and in its level-2 refinement (the judge's);
//   a cage the judge's replay finds closed is closed in both, its signed volume over levels 1 to `levels` (`levels_above_100_faces`
//   above 100 faces) is positive and its successive differences fall by at most `difference_ratio` each, and cage.measure's
//   volume_m3 lies within `volume_rel` of the value extrapolated from the last two levels at the ratio 1/4 (lib/cage.mjs volumeOf);
//   a cage the replay finds open is open, and its volume_m3 is null. n/a without cage probes.
import { blend, ramp } from '../../lib/api.mjs';
import { loadProbes } from '../../lib/probes.mjs';
import { ask, edgeCensus, hasCageProbes, meshOf, referenceSet, refineTo, rowReport, rowScore, signedVolume } from '../../lib/cage.mjs';
const wellFormed = c => c && Array.isArray(c.vertices) && c.vertices.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)) && Array.isArray(c.faces) && c.faces.length > 0
  && c.faces.every(f => Array.isArray(f?.v) && f.v.length === 4 && f.v.every(i => Number.isInteger(i) && i >= 0 && i < c.vertices.length)) && (c.sharp === undefined || (Array.isArray(c.sharp) && c.sharp.every(e => Array.isArray(e) && e.length === 2 && e.every(i => Number.isInteger(i) && i >= 0 && i < c.vertices.length))));
export function watertight(probes, { cages, params, mix }) {
  const per = referenceSet(cages).map(ref => {
    const closed = ref.topo.closed, items = [], note = (ok, what) => { items.push({ ok, what }); }, built = ask(probes, 'cage.build', { surface: ref.surface });
    if (!built.ok || !wellFormed(built.value)) return { name: ref.name, items: 1, shares: [0], first: built.ok ? 'cage.build returned no well-formed cage' : built.note };
    try {   // a cage the judge cannot refine (faces that are not a manifold, say) scores 0 rather than breaking the row
    const K = built.value.faces.length > 100 ? params.levels_above_100_faces : params.levels, meshes = refineTo(meshOf(built.value), K), c0 = edgeCensus(meshes[0]), c2 = edgeCensus(meshes[2]);
    note(c0.bad === 0 && c2.bad === 0, `${c0.bad} edge(s) of the cage and ${c2.bad} of its level-2 refinement on two faces the same way or on more than two`);
    const m = ask(probes, 'cage.measure', { surface: ref.surface }), vol = m.ok ? m.value?.volume_m3 : undefined;
    if (closed) {
      note(c0.closed && c2.closed, `a closed input refines to ${c2.boundary} boundary edge(s) at level 2`);
      const V = meshes.slice(1).map(signedVolume), d = V.slice(1).map((x, i) => x - V[i]), ratios = d.slice(1).map((x, i) => Math.abs(x / d[i])), X = (4 * V.at(-1) - V.at(-2)) / 3;
      note(V.every(x => x > 0) && ratios.every(r => r <= params.difference_ratio), `volumes ${V.map(x => x.toPrecision(5)).join(', ')} do not converge from outside`);
      note(typeof vol === 'number' && Math.abs(vol - X) <= params.volume_rel * Math.abs(X), `volume_m3 ${typeof vol === 'number' ? vol.toPrecision(7) : String(vol)} against ${X.toPrecision(7)} extrapolated`);
    } else { note(c0.boundary > 0, 'an open input built as a closed cage'); note(m.ok && vol === null, `volume_m3 on an open cage is ${String(vol)}, not null`); }
    } catch (error) { return { name: ref.name, items: 1, shares: [0], first: `the judge could not refine the built cage: ${String(error?.message).slice(0, 80)}` }; }
    const bad = items.filter(x => !x.ok);
    return { name: ref.name, items: items.length, shares: [1 - bad.length / items.length], first: bad[0]?.what ?? null }; });
  return rowScore(per, params, ramp, blend, mix);
}
export default { id: 'cage-watertight', async run(input, ctx) {
  const loaded = await loadProbes(input.root); if (!hasCageProbes(loaded)) return null;
  const r = watertight(loaded.probes, { cages: input.package?.checks?.['cage-watertight']?.cages, params: ctx.params, mix: ctx.thresholds.aggregation });
  return r && rowReport(r, 'cage.build must give a closed, consistently oriented cage where the input is closed, and volume_m3 its limit volume');
} };
