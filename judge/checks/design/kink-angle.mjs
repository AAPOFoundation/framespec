// Cladding rationalisation: across every border two panels share, the angle between their fabricated surfaces' normals at the
// outline's grid points, after each panel is re-posed on its mould (a panel not on a mould is its own grid: its bilinear cells,
// with the corner nodes' normals blended across each cell, fs-judge13). Each border is
// held at its largest angle against the profile's kink_deg (a placeholder from glass practice, verified:false). Borders
// where either panel cannot be built are left to mould-reuse and counted in the evidence as unmeasured. Borders are paired on
// the design surface (lib/rationalise.mjs surfaceEdges) piecewise (fs-judge12): each stretch of border a neighbour covers is
// measured against that neighbour, so a T-junction is two measured stretches. A rationalised panel's interior border length
// that no neighbour covers (a hole or a gap) is unmeasured and scores 0, one row per stretch (fs-judge11), since the seam
// there is never measured; the evidence gives the covered and uncovered length.
import { blend, label, ramp } from '../../lib/api.mjs';
import { fabricationOf, isRationalisedPanel, limitsOf, rationalised, seam, surfaceEdges } from '../../lib/rationalise.mjs';
export default { id: 'kink-angle', applies: rationalised, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), rows = []; let unmeasured = 0, covered = 0;
  const E = surfaceEdges(d, (d.panels?.items ?? []).filter(p => p && typeof p === 'object')), unpaired = E.open.filter(e => isRationalisedPanel(e.panel));
  for (const e of E.pairs) {
    if (!isRationalisedPanel(e.a) && !isRationalisedPanel(e.b)) continue;
    covered += e.length_m ?? 0;
    const fa = fab.get(e.a), fb = fab.get(e.b); if (fa.error || fb.error || fa.nogrid || fb.nogrid) { unmeasured++; continue; }
    const s = seam(fa, fb, e.points); rows.push({ id: `${e.a.id}|${e.b.id}`, kink: s.kink, score: ramp(s.kink / L.kink_deg, ctx.params.bad_ratio, 1) }); }
  if (!rows.length && !unpaired.length) return null;
  const scores = [...rows.map(r => r.score), ...unpaired.map(() => 0)], lone = unpaired[0] ? label(unpaired[0].panel.id, 80) : undefined;
  const lengths = E.onSurface ? { covered_m: +covered.toFixed(3), uncovered_m: +unpaired.reduce((t, e) => t + e.length_m, 0).toFixed(3) } : {};
  const open = `${lone} has a stretch of border that no neighbour covers and that is not on the skin edge (${lengths.uncovered_m} m in all): close the hole or gap so that every interior border faces a neighbour`;
  if (!rows.length) return { score: blend(scores, ctx.thresholds.aggregation), evidence: { borders: 0, unmeasured: unpaired.length, unpaired: unpaired.length, unpaired_panel: lone, ...lengths, limit_deg: L.kink_deg }, fix: open };
  const sorted = rows.map(r => r.kink).sort((a, b) => a - b), p95 = sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)], worst = rows.reduce((a, b) => (b.kink > a.kink ? b : a));
  return { score: blend(scores, ctx.thresholds.aggregation),
    evidence: { borders: rows.length, over: rows.filter(r => r.kink > L.kink_deg).length, unmeasured: unmeasured + unpaired.length, unpaired: unpaired.length, ...(lone ? { unpaired_panel: lone } : {}), ...lengths, worst: label(worst.id, 80), kink_deg: +worst.kink.toFixed(3), p95_deg: +p95.toFixed(3), limit_deg: L.kink_deg },
    fix: worst.kink > L.kink_deg ? `${label(worst.id)} meet at a ${worst.kink.toFixed(1)} degree kink; the limit is ${L.kink_deg} degrees: re-pose the panels or give them closer moulds`
      : lone ? open : '' };
} };
