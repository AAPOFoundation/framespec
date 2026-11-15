// Contract section 8, `cage-honest` (critical): the judge replays the recorded inputs (lib/cage.mjs buildCage) and measures the
// cage itself (cageMeasure). The recorded cage must be the replay: vertices within vertex_m_per_m x the scale, face ids and
// cycles and sharp edges equal; a document that is not the cage of its own inputs scores 0. Its measurements must then agree:
// closed, openings, handles, face count and removed count exactly; bounds_m within the larger of bounds_abs_m and bounds_rel
// of the extent; area_m2 within area_rel; volume_m3 within volume_rel on a closed cage and null on an open one; cage_bounds_m
// within the vertex tolerance. Each figure ramps from its tolerance (1) to `bad_factor` times it (0); the row is the lowest.
import { ramp } from '../../lib/api.mjs';
import { buildCage, cageInputs, cageMeasure } from '../../lib/cage.mjs';
const flat = b => (Array.isArray(b) && b.length === 2 ? b.flat() : []), finite = (a, n) => a.length === n && a.every(Number.isFinite);
// The document's top-level `measurements` (as a form-found document keeps its own), or `surface.measurements` (judge/CAGE-CONTRACT-NOTES.md).
export const measurementsOf = d => d.measurements ?? d.surface?.measurements;
export function honest(d, p) {
  let want; try { want = buildCage(cageInputs(d.surface)); } catch (error) { return { score: 0, failed: ['inputs'], first: `the inputs are refused: ${String(error.message).slice(0, 120)}` }; }
  const got = d.surface.cage, scale = Math.max(1, ...want.vertices.flat().map(Math.abs)), tol = p.vertex_m_per_m * scale;
  const vOk = Array.isArray(got?.vertices) && got.vertices.length === want.vertices.length && got.vertices.every((v, i) => Array.isArray(v) && v.length === 3 && v.every((x, k) => Math.abs(x - want.vertices[i][k]) <= tol));
  const fOk = Array.isArray(got?.faces) && got.faces.length === want.faces.length && got.faces.every((f, i) => f?.id === want.faces[i].id && JSON.stringify(f.v) === JSON.stringify(want.faces[i].v));
  const sOk = JSON.stringify(got?.sharp ?? []) === JSON.stringify(want.sharp);
  const replay = [['cage.vertices', vOk], ['cage.faces', fOk], ['cage.sharp', sOk]].filter(x => !x[1]).map(x => x[0]);
  if (replay.length) return { score: 0, failed: replay, first: `${replay[0]} is not the cage its inputs make` };
  const m = measurementsOf(d), J = cageMeasure(d.surface), items = [];
  if (!m || typeof m !== 'object') return { score: 0, failed: ['measurements'], first: 'no measurements recorded' };
  const exact = (name, a, b) => items.push({ name, score: Number(a === b), note: `${name} ${JSON.stringify(a)} against ${JSON.stringify(b)}` });
  const graded = (name, err, t) => items.push({ name, score: Number.isFinite(err) ? ramp(err, p.bad_factor * t, t) : 0, note: `${name} off by ${Number.isFinite(err) ? err.toPrecision(3) : 'a value that is not a number'} against ${t.toPrecision(3)}` });
  exact('closed', m.closed, J.closed); exact('openings', m.openings, J.openings); exact('handles', m.handles, J.handles);
  exact('faces.count', m.faces?.count, J.faces.count); exact('faces.removed', m.faces?.removed, J.faces.removed);
  const B = flat(m.bounds_m), JB = flat(J.bounds_m), extent = Math.max(...[0, 1, 2].map(i => JB[i + 3] - JB[i]));
  graded('bounds_m', finite(B, 6) ? Math.max(...B.map((x, i) => Math.abs(x - JB[i]))) : NaN, Math.max(p.bounds_abs_m, p.bounds_rel * extent));
  const CB = flat(m.cage_bounds_m), JC = flat(J.cage_bounds_m);
  graded('cage_bounds_m', finite(CB, 6) ? Math.max(...CB.map((x, i) => Math.abs(x - JC[i]))) : NaN, tol);
  graded('area_m2', Number.isFinite(m.area_m2) ? Math.abs(m.area_m2 / J.area_m2 - 1) : NaN, p.area_rel);
  if (J.volume_m3 === null) exact('volume_m3', m.volume_m3, null);
  else graded('volume_m3', Number.isFinite(m.volume_m3) ? Math.abs(m.volume_m3 / J.volume_m3 - 1) : NaN, p.volume_rel);
  const low = items.filter(x => x.score < 1).sort((a, b) => a.score - b.score);
  return { score: Math.min(...items.map(x => x.score)), failed: low.map(x => x.name), first: low[0]?.note ?? null };
}
export default { id: 'cage-honest', applies: d => d.surface?.kind === 'cage', run(d, ctx) {
  const r = honest(d, ctx.params);
  return { score: r.score, evidence: { failed: r.failed.slice(0, 6), first: r.first && String(r.first).slice(0, 160) },
    fix: r.score < 1 ? `record the cage and measurements that design_new makes from these inputs; wrong: ${r.failed.slice(0, 4).join(', ')}` : '' };
} };
