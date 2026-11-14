// Cladding rationalisation: across every border two panels share, the angle between their fabricated surfaces' normals at the
// outline's grid points, after each panel is re-posed on its mould (a panel not on a mould is its own grid). Each border is
// held at its largest angle against the profile's kink_deg (a placeholder from glass practice, verified:false). Borders
// where either panel cannot be built are left to mould-reuse and counted in the evidence as unmeasured.
import { blend, label, ramp } from '../../lib/api.mjs';
import { fabricationOf, isRationalisedPanel, limitsOf, rationalised, seam, sharedEdges } from '../../lib/rationalise.mjs';
export default { id: 'kink-angle', applies: rationalised, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), rows = []; let unmeasured = 0;
  for (const e of sharedEdges((d.panels?.items ?? []).filter(p => p && typeof p === 'object'))) {
    if (!isRationalisedPanel(e.a) && !isRationalisedPanel(e.b)) continue;
    const fa = fab.get(e.a), fb = fab.get(e.b); if (fa.error || fb.error) { unmeasured++; continue; }
    const s = seam(fa, fb, e.points); rows.push({ id: `${e.a.id}|${e.b.id}`, kink: s.kink, score: ramp(s.kink / L.kink_deg, ctx.params.bad_ratio, 1) }); }
  if (!rows.length) return null;
  const sorted = rows.map(r => r.kink).sort((a, b) => a - b), p95 = sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)], worst = rows.reduce((a, b) => (b.kink > a.kink ? b : a));
  return { score: blend(rows.map(r => r.score), ctx.thresholds.aggregation),
    evidence: { borders: rows.length, over: rows.filter(r => r.kink > L.kink_deg).length, unmeasured, worst: label(worst.id, 80), kink_deg: +worst.kink.toFixed(3), p95_deg: +p95.toFixed(3), limit_deg: L.kink_deg },
    fix: worst.kink > L.kink_deg ? `${label(worst.id)} meet at a ${worst.kink.toFixed(1)} degree kink; the limit is ${L.kink_deg} degrees: re-pose the panels or give them closer moulds` : '' };
} };
