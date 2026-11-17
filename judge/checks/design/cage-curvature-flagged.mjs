// Contract section 8, `cage-curvature-flagged`: the irregular vertices and radii a cage document reports against the judge's
// own (lib/cage.mjs cageMeasure). irregular.count and by_edges equal the judge's; the listed `tightest` entries are the judge's
// four tightest (fewer when there are fewer), each with the judge's edge count, class (IRREGULAR_KINDS), trend, a position
// within position_m_per_m x the scale of the limit mask, and approach radii within approach_rel; min_radius_m and
// max_radius_m within radius_rel. A radius is a positive finite number, or null exactly where the judge finds a flat sample
// (a reported radius of at least 1 / flat_per_m stands for null there); null where the judge has a figure, Infinity, NaN or a
// negative number scores 0, and so does a substituted limit value, since the judge's own figure then differs. Each figure
// ramps from its tolerance (1) to `bad_factor` times it (0); the row is the lowest. n/a on any other surface kind.
// fs-judge26 (review s16 "Curvature read-out"; fs-judge24's past-the-limit rule): a figure past its tolerance by more than
// params.margin of it (the radii 1.1 % on 1 %, approach radii 2.2 % on 2 %, positions 1.1e-12 m x the scale) scores 0, so the row,
// critical, holds the total under the bar; between the tolerance and that the ramp grades it as before. min_radius_m falsified by
// +4.5 % had been accepted at 0.819 and by -4 % at 0.842 (the ramp gave 0.61 and 0.67). The margin's basis: the judge's radius
// reading agrees with central differences of evaluated points to 1e-4 relative (CAGE-CONTRACT-NOTES, re-measured in
// .agent-work/fs-judge26), which is 0.01 of the 1 % tolerance, and honest product exports read at most 6.8e-7 (min and max) and
// 4.8e-6 (approach radii) from the judge; 0.1 of the tolerance (1e-3 relative on the radii) is ten times the judge's own
// uncertainty and two hundred times the largest honest error, and it is the margin fs-judge24 states for the deviation rows.
import { ramp } from '../../lib/api.mjs';
import { cageIrregular, cageMeasure, tightnessOf } from '../../lib/cage.mjs';
import { measurementsOf } from './cage-honest.mjs';
export function flagged(d, p) {
  let J; try { J = cageMeasure(d.surface); } catch (error) { return { score: 0, failed: ['inputs'], first: `the inputs are refused: ${String(error.message).slice(0, 120)}` }; }
  const m = measurementsOf(d), items = [], scale = Math.max(1, ...J.cage_bounds_m.flat().map(Math.abs));
  if (!m || typeof m !== 'object' || !m.irregular || typeof m.irregular !== 'object') return { score: 0, failed: ['irregular'], first: 'no irregular-vertex read-out recorded' };
  const exact = (name, a, b) => items.push({ name, score: Number(JSON.stringify(a) === JSON.stringify(b)), note: `${name} ${JSON.stringify(a)?.slice(0, 40)} against ${JSON.stringify(b)?.slice(0, 40)}` });
  // a radius against the judge's: null (flat) on both sides, or relative error ramped from rel to bad_factor x rel
  const radius = (name, got, want, rel) => {
    const flatOk = want === null && (got === null || (typeof got === 'number' && got >= 1 / p.flat_per_m));
    const err = flatOk ? 0 : typeof got === 'number' && Number.isFinite(got) && got > 0 && want !== null ? Math.abs(got / want - 1) : Infinity;
    items.push({ name, score: Number.isFinite(err) && err <= rel * (1 + p.margin) ? ramp(err, p.bad_factor * rel, rel) : 0, note: `${name} ${got === null ? 'null' : String(got).slice(0, 12)} against the judge's ${want === null ? 'null (flat)' : want.toPrecision(4)}` });
  };
  exact('irregular.count', m.irregular.count, J.irregular.count);
  exact('irregular.by_edges', Object.fromEntries(Object.entries(m.irregular.by_edges ?? {}).sort()), Object.fromEntries(Object.entries(J.irregular.by_edges).sort()));
  radius('min_radius_m', m.min_radius_m, J.min_radius_m, p.radius_rel); radius('max_radius_m', m.max_radius_m, J.max_radius_m, p.radius_rel);
  // the four tightest: equal readings tie, so any irregular vertex no looser than the judge's fourth (within approach_rel) may stand
  const listed = Array.isArray(m.irregular.tightest) ? m.irregular.tightest : [], all = new Map(cageIrregular(d.surface).map(e => [e.vertex, e]));
  const cut = J.irregular.tightest.length ? tightnessOf(J.irregular.tightest.at(-1)) * (1 + p.approach_rel) : Infinity;
  const fit = listed.filter(e => all.has(e?.vertex) && tightnessOf(all.get(e.vertex)) <= cut);
  exact('irregular.tightest entries', listed.length, J.irregular.tightest.length);
  exact('irregular.tightest vertices', new Set(fit.map(e => e.vertex)).size, listed.length);
  for (const e of fit) { const w = all.get(e.vertex), tag = `vertex ${w.vertex}`;
    exact(`${tag} edges`, e.edges, w.edges); exact(`${tag} class`, e.class, w.class); exact(`${tag} trend`, e.trend, w.trend);
    const at = Array.isArray(e.at_m) && e.at_m.length === 3 && e.at_m.every(Number.isFinite) ? Math.max(...e.at_m.map((x, k) => Math.abs(x - w.at_m[k]))) : Infinity, t = p.position_m_per_m * scale;
    items.push({ name: `${tag} at_m`, score: Number.isFinite(at) && at <= t * (1 + p.margin) ? ramp(at, p.bad_factor * t, t) : 0, note: `${tag} at_m off by ${at.toPrecision(3)} m` });
    const r = Array.isArray(e.radius_m) && e.radius_m.length === w.radius_m.length ? e.radius_m : [];
    if (!r.length) items.push({ name: `${tag} radius_m`, score: 0, note: `${tag} radius_m must list ${w.radius_m.length} radii` });
    r.forEach((x, k) => radius(`${tag} radius_m[${k}]`, x, w.radius_m[k], p.approach_rel)); }
  const low = items.filter(x => x.score < 1).sort((a, b) => a.score - b.score);
  return { score: Math.min(...items.map(x => x.score)), failed: low.map(x => x.name), first: low[0]?.note ?? null };
}
export default { id: 'cage-curvature-flagged', applies: d => d.surface?.kind === 'cage', run(d, ctx) {
  const r = flagged(d, ctx.params);
  return { score: r.score, evidence: { failed: r.failed.slice(0, 5).map(x => x.slice(0, 40)), first: r.first && String(r.first).slice(0, 160) },
    fix: r.score < 1 ? `report every irregular vertex and the radii the cage has, as measured on its limit surface; wrong: ${r.failed.slice(0, 3).join(', ')}`.slice(0, 240) : '' };
} };
