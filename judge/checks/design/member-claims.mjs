// The schedule figures a fabricator would read (length_m, mass_kg) agree with the member's own points and the catalogue.
import { blend, ramp } from '../../lib/api.mjs';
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
    evidence: { members: rows.length, wrong: rows.filter(r => r.error > ctx.params.good_error).length, worst: worst.id, claimed_m: worst.claimed ?? null, measured_m: +worst.length.toFixed(4) },
    fix: worst.error > ctx.params.good_error ? `${worst.id} claims ${worst.claimed} m but measures ${worst.length.toFixed(3)} m along its curve; recompute length_m and mass_kg from the geometry` : '' };
} };
