// The schedule figures a fabricator would read (length_m, mass_kg) agree with the member's own points and the catalogue.
import { blend, label, ramp } from '../../lib/api.mjs';
import { memberGeom } from '../../lib/geom.mjs';
const rel = (claim, real) => Number.isFinite(claim) && real > 0 ? Math.abs(claim - real) / real : Infinity;
export default { id: 'member-claims', run(d, ctx) {
  const rows = [];
  for (const m of d.frame?.members ?? []) {
    const length = memberGeom(m).length, s = ctx.section(m);
    rows.push({ id: m.id, error: Math.max(rel(m.length_m, length), s ? rel(m.mass_kg, length * s.props.mass_kg_m) : 0), claimed: m.length_m, length });
  }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.error > a.error ? b : a));
  return { score: blend(rows.map(r => ramp(r.error, ctx.params.bad_error, ctx.params.good_error)), ctx.thresholds.aggregation),
    evidence: { members: rows.length, wrong: rows.filter(r => r.error > ctx.params.good_error).length, worst: label(worst.id, 80), claimed_m: label(worst.claimed ?? null, 80), measured_m: +worst.length.toFixed(4) },
    fix: worst.error > ctx.params.good_error ? `${label(worst.id)} claims ${label(worst.claimed, 24)} m but measures ${worst.length.toFixed(3)} m along its curve; recompute length_m and mass_kg from the geometry` : '' };
} };
