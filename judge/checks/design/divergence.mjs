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
// fs-judge17: the row is critical (thresholds.json rationalise_critical_note), and a stretch scores 1 when its bound is within
// divergence_m and 0 when it is past it. The total is mean x (0.6 + 0.4 x row) and the row is 0.4 x the stretches' mean + 0.6 x
// the worst stretch, so with every other row at 1 the design falls below the 0.8 bar only when the worst stretch scores under
// 1/6. Under the 1.25 ramp with the row critical, the own-grid seam fixture bounded at 6.77 mm scored 0.69 and its design was
// still accepted at 0.848; no continuous ramp from 1 at the limit can score every stretch past it under 1/6, hence the step.
// A stretch within the limit scores 1 as before, so no seam that keeps its bounded gap within 6 mm moves any total.
// An own grid on the design surface is read there as the surface over its region (fs-judge17, lib/rationalise.mjs seamBound),
// each such panel adding the 0.5 mm record limit to the bound, so its chord facets at a staggered joint are not a seam.
// fs-judge20 (review s14 finding 1): only when the panel's own cells are within the surface tolerance by panel-surface-deviation's
// reading (cellLimit); otherwise its bilinear cells, so the two rows read one model of the panel.
// fs-judge22 (review s15 finding 2b): on a cage every panel is read (lib/rationalise.mjs seamDesign, seamPanel), its borders paired across
// faces by lib/cage.mjs cageEdges, and each own grid at the stretch's own parameter on its cells; a hole in the skin is an uncovered
// stretch and scores 0, whatever the number of panels.
// fs-judge22: on a cage a border the judge cannot read (a panel with an error, or with neither a square grid nor four corners) scores 0,
// since its seam is never measured (a P1 on 3 x 5 was skipped and accepted at 0.882); elsewhere it is left to the other rows as before.
// fs-judge26: across a declared sharp edge the gap is read exactly as elsewhere; only the kink is read against the skin's fold.
import { blend, label } from '../../lib/api.mjs';
import { fabricationOf, limitsOf, seamDesign, seamEdges, seamOf, seamPanel } from '../../lib/rationalise.mjs';
export default { id: 'divergence', applies: seamDesign, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), rows = [], tol = ctx.lim('cladding.surface_tolerance_m');
  const opts = { onLimit: L.grid_share * tol, cellLimit: tol, gapEps: L.bound_share * L.divergence_m, kinkEps: L.bound_share * L.kink_deg, gapLimit: L.divergence_m, kinkLimit: L.kink_deg, share: L.bound_share }; let unmeasured = 0, covered = 0;
  const E = seamEdges(d, (d.panels?.items ?? []).filter(p => p && typeof p === 'object')), unpaired = E.open.filter(e => seamPanel(d, e.panel));
  for (const [k, e] of E.pairs.entries()) {
    if (!seamPanel(d, e.a) && !seamPanel(d, e.b)) continue;
    covered += e.length_m ?? 0;
    const fa = fab.get(e.a), fb = fab.get(e.b); if (fa.error || fb.error || fa.nogrid || fb.nogrid) { unmeasured++; if (d.surface?.kind === 'cage') rows.push({ id: `${e.a.id}|${e.b.id}`, gap: Infinity, sampled: Infinity, score: 0, unread: true }); continue; }
    const s = seamOf(d, k, e, fa, fb, opts); rows.push({ id: `${e.a.id}|${e.b.id}`, gap: s.gapBound, sampled: s.gap, score: Number.isFinite(s.gapBound) && s.gapBound <= L.divergence_m ? 1 : 0 }); }
  if (!rows.length && !unpaired.length) return null;
  const scores = [...rows.map(r => r.score), ...unpaired.map(() => 0)], lone = unpaired[0] ? label(unpaired[0].panel.id, 80) : undefined;
  const lengths = E.onSurface ? { covered_m: +covered.toFixed(3), uncovered_m: +unpaired.reduce((t, e) => t + e.length_m, 0).toFixed(3) } : {};
  const open = `${lone} has a stretch of border that no neighbour covers and that is not on the skin edge (${lengths.uncovered_m} m in all): close the hole or gap so that every interior border faces a neighbour`;
  if (!rows.length) return { score: blend(scores, ctx.thresholds.aggregation), evidence: { borders: 0, unmeasured: unpaired.length, unpaired: unpaired.length, unpaired_panel: lone, ...lengths, limit_mm: L.divergence_m * 1000 }, fix: open };
  const worst = rows.reduce((a, b) => (b.gap > a.gap ? b : a));
  return { score: blend(scores, ctx.thresholds.aggregation),
    evidence: { borders: rows.length, over: rows.filter(r => r.gap > L.divergence_m).length, unmeasured: unmeasured + unpaired.length, unpaired: unpaired.length, ...(lone ? { unpaired_panel: lone } : {}), ...lengths, worst: label(worst.id, 80), gap_mm: +(worst.sampled * 1000).toFixed(2), bound_mm: +(worst.gap * 1000).toFixed(2), limit_mm: L.divergence_m * 1000 },
    fix: worst.unread ? `${label(worst.id)}: a panel there has no grid the judge can read at that border (a square grid, or four corners): rerun panels_set` : worst.gap > L.divergence_m ? `${label(worst.id)} open ${(worst.sampled * 1000).toFixed(1)} mm apart${d.surface?.kind === 'cage' ? '' : ' after re-posing'}; the limit is ${L.divergence_m * 1000} mm (${(worst.gap * 1000).toFixed(1)} mm bounded between samples): ${d.surface?.kind === 'cage' ? 'rerun panels_set so neighbours share their border nodes' : 'refit their poses or moulds'}`
      : lone ? open : '' };
} };
