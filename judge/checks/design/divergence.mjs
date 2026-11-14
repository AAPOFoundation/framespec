// Cladding rationalisation: the gap between two neighbouring panels after re-posing. Each shared outline point is projected
// onto both fabricated panels (the mould cut and placed by the pose, or the panel's own grid); the gap is the distance between
// the two projections, held at its largest along the border against the profile's divergence_m (a 6 mm placeholder from glass
// practice, verified:false). The joint width is not added: both projections are of the same outline.
import { blend, label, ramp } from '../../lib/api.mjs';
import { fabricationOf, isRationalisedPanel, limitsOf, rationalised, seam, sharedEdges } from '../../lib/rationalise.mjs';
export default { id: 'divergence', applies: rationalised, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), rows = []; let unmeasured = 0;
  for (const e of sharedEdges((d.panels?.items ?? []).filter(p => p && typeof p === 'object'))) {
    if (!isRationalisedPanel(e.a) && !isRationalisedPanel(e.b)) continue;
    const fa = fab.get(e.a), fb = fab.get(e.b); if (fa.error || fb.error) { unmeasured++; continue; }
    const s = seam(fa, fb, e.points); rows.push({ id: `${e.a.id}|${e.b.id}`, gap: s.gap, score: ramp(s.gap / L.divergence_m, ctx.params.bad_ratio, 1) }); }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.gap > a.gap ? b : a));
  return { score: blend(rows.map(r => r.score), ctx.thresholds.aggregation),
    evidence: { borders: rows.length, over: rows.filter(r => r.gap > L.divergence_m).length, unmeasured, worst: label(worst.id, 80), gap_mm: +(worst.gap * 1000).toFixed(2), limit_mm: L.divergence_m * 1000 },
    fix: worst.gap > L.divergence_m ? `${label(worst.id)} open ${(worst.gap * 1000).toFixed(1)} mm apart after re-posing; the limit is ${L.divergence_m * 1000} mm: refit their poses or moulds` : '' };
} };
