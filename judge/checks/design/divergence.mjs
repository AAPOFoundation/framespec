// Cladding rationalisation: the gap between two neighbouring panels after re-posing. Each shared outline point is projected
// onto both fabricated panels (the mould cut and placed by the pose, or the panel's own grid); the gap is the distance between
// the two projections, held at its largest along the border against the profile's divergence_m (a 6 mm placeholder from glass
// practice, verified:false). The joint width is not added: both projections are of the same outline. The shared outline is
// the design surface along the border, paired by parameter (lib/rationalise.mjs surfaceEdges, fs-judge11), so a record that
// moves with its panel cannot hide the seam; a rationalised panel's border shared by no panel and off the skin edge scores 0.
import { blend, label, ramp } from '../../lib/api.mjs';
import { fabricationOf, isRationalisedPanel, limitsOf, rationalised, seam, surfaceEdges } from '../../lib/rationalise.mjs';
export default { id: 'divergence', applies: rationalised, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), rows = []; let unmeasured = 0;
  const E = surfaceEdges(d, (d.panels?.items ?? []).filter(p => p && typeof p === 'object')), unpaired = E.open.filter(e => isRationalisedPanel(e.panel));
  for (const e of E.pairs) {
    if (!isRationalisedPanel(e.a) && !isRationalisedPanel(e.b)) continue;
    const fa = fab.get(e.a), fb = fab.get(e.b); if (fa.error || fb.error || fa.nogrid || fb.nogrid) { unmeasured++; continue; }
    const s = seam(fa, fb, e.points); rows.push({ id: `${e.a.id}|${e.b.id}`, gap: s.gap, score: ramp(s.gap / L.divergence_m, ctx.params.bad_ratio, 1) }); }
  if (!rows.length && !unpaired.length) return null;
  const scores = [...rows.map(r => r.score), ...unpaired.map(() => 0)], lone = unpaired[0] ? label(unpaired[0].panel.id, 80) : undefined;
  if (!rows.length) return { score: blend(scores, ctx.thresholds.aggregation), evidence: { borders: 0, unmeasured: unpaired.length, unpaired: unpaired.length, unpaired_panel: lone, limit_mm: L.divergence_m * 1000 }, fix: `${lone} has a border no panel shares that is not on the skin edge: give its neighbour the same border, or split panels so borders meet whole` };
  const worst = rows.reduce((a, b) => (b.gap > a.gap ? b : a));
  return { score: blend(scores, ctx.thresholds.aggregation),
    evidence: { borders: rows.length, over: rows.filter(r => r.gap > L.divergence_m).length, unmeasured: unmeasured + unpaired.length, unpaired: unpaired.length, ...(lone ? { unpaired_panel: lone } : {}), worst: label(worst.id, 80), gap_mm: +(worst.gap * 1000).toFixed(2), limit_mm: L.divergence_m * 1000 },
    fix: worst.gap > L.divergence_m ? `${label(worst.id)} open ${(worst.gap * 1000).toFixed(1)} mm apart after re-posing; the limit is ${L.divergence_m * 1000} mm: refit their poses or moulds`
      : lone ? `${lone} has a border no panel shares that is not on the skin edge: give its neighbour the same border, or split panels so borders meet whole` : '' };
} };
