// Cladding rationalisation: the gap between two neighbouring panels after re-posing. Each shared outline point is projected
// onto both fabricated panels (the mould cut and placed by the pose, or the bilinear cells of the panel's own grid, fs-judge13); the gap is the distance between
// the two projections, held at its largest along the border against the profile's divergence_m (a 6 mm placeholder from glass
// practice, verified:false). The joint width is not added: both projections are of the same outline. The shared outline is
// the design surface along the border, paired by parameter (lib/rationalise.mjs surfaceEdges, fs-judge11), so a record that
// moves with its panel cannot hide the seam. Borders are paired piecewise (fs-judge12): each stretch a neighbour covers is
// measured against that neighbour, so a T-junction is two measured stretches; interior border length that no neighbour
// covers (a hole or a gap) scores 0, one row per stretch, and the evidence gives the covered and uncovered length.
// Between the stretch samples the gap is bounded (fs-judge14, lib/rationalise.mjs seamBound): each row scores the bound; the
// evidence gives the worst stretch's sampled gap (gap_mm, over every sample taken) and its bound (bound_mm).
import { blend, label, ramp } from '../../lib/api.mjs';
import { fabricationOf, isRationalisedPanel, limitsOf, rationalised, seamOf, surfaceEdges } from '../../lib/rationalise.mjs';
export default { id: 'divergence', applies: rationalised, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), rows = [], tol = ctx.lim('cladding.surface_tolerance_m');
  const opts = { onLimit: L.grid_share * tol, gapEps: L.bound_share * L.divergence_m, kinkEps: L.bound_share * L.kink_deg, gapLimit: L.divergence_m, kinkLimit: L.kink_deg, share: L.bound_share }; let unmeasured = 0, covered = 0;
  const E = surfaceEdges(d, (d.panels?.items ?? []).filter(p => p && typeof p === 'object')), unpaired = E.open.filter(e => isRationalisedPanel(e.panel));
  for (const [k, e] of E.pairs.entries()) {
    if (!isRationalisedPanel(e.a) && !isRationalisedPanel(e.b)) continue;
    covered += e.length_m ?? 0;
    const fa = fab.get(e.a), fb = fab.get(e.b); if (fa.error || fb.error || fa.nogrid || fb.nogrid) { unmeasured++; continue; }
    const s = seamOf(d, k, e, fa, fb, opts); rows.push({ id: `${e.a.id}|${e.b.id}`, gap: s.gapBound, sampled: s.gap, score: ramp(s.gapBound / L.divergence_m, ctx.params.bad_ratio, 1) }); }
  if (!rows.length && !unpaired.length) return null;
  const scores = [...rows.map(r => r.score), ...unpaired.map(() => 0)], lone = unpaired[0] ? label(unpaired[0].panel.id, 80) : undefined;
  const lengths = E.onSurface ? { covered_m: +covered.toFixed(3), uncovered_m: +unpaired.reduce((t, e) => t + e.length_m, 0).toFixed(3) } : {};
  const open = `${lone} has a stretch of border that no neighbour covers and that is not on the skin edge (${lengths.uncovered_m} m in all): close the hole or gap so that every interior border faces a neighbour`;
  if (!rows.length) return { score: blend(scores, ctx.thresholds.aggregation), evidence: { borders: 0, unmeasured: unpaired.length, unpaired: unpaired.length, unpaired_panel: lone, ...lengths, limit_mm: L.divergence_m * 1000 }, fix: open };
  const worst = rows.reduce((a, b) => (b.gap > a.gap ? b : a));
  return { score: blend(scores, ctx.thresholds.aggregation),
    evidence: { borders: rows.length, over: rows.filter(r => r.gap > L.divergence_m).length, unmeasured: unmeasured + unpaired.length, unpaired: unpaired.length, ...(lone ? { unpaired_panel: lone } : {}), ...lengths, worst: label(worst.id, 80), gap_mm: +(worst.sampled * 1000).toFixed(2), bound_mm: +(worst.gap * 1000).toFixed(2), limit_mm: L.divergence_m * 1000 },
    fix: worst.gap > L.divergence_m ? `${label(worst.id)} open ${(worst.sampled * 1000).toFixed(1)} mm apart after re-posing; the limit is ${L.divergence_m * 1000} mm (${(worst.gap * 1000).toFixed(1)} mm bounded between samples): refit their poses or moulds`
      : lone ? open : '' };
} };
