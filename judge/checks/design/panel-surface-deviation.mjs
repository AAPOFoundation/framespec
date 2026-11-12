// Every panel lies on the design surface within the cladding tolerance. A crown cap is the exception: it is a flat disc on the
// crown ring, below the surface by the sagitta of the opening, which thresholds frame.crown_opening_max_radius_m bounds. Flat and cone pieces that stand in for a curved
// surface are measured at their corners, ruling midpoints and (flat) centre; a cylinder piece also has its claimed radius
// compared with the profile arc it sits on (the segment nearest to all four corners), as the difference in sagitta over its chord.
import { blend, label, ramp } from '../../lib/api.mjs';
import { deviationOf, readSurface } from '../../lib/surface.mjs';
import { crownOf } from '../../lib/skin.mjs';
export default { id: 'panel-surface-deviation', run(d, ctx) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  let segments; try { segments = readSurface(d.surface); } catch { return { score: 0, evidence: { surface: 'missing or unreadable' }, fix: 'declare the surface (kind with profile or control) so panels can be measured against it' }; }
  const tol = ctx.lim('cladding.surface_tolerance_m');
  const rows = crownOf(d, ctx.thresholds.frame).items.map(p => ({ id: p.id, dev: deviationOf(d.surface, p, segments) })); if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.dev > a.dev ? b : a));
  return { score: blend(rows.map(r => ramp(r.dev / tol, ctx.params.bad_ratio, 1)), ctx.thresholds.aggregation),
    evidence: { panels: rows.length, over: rows.filter(r => r.dev > tol).length, worst: label(worst.id, 80), deviation_mm: +(worst.dev * 1000).toFixed(1), tolerance_mm: tol * 1000 },
    fix: worst.dev > tol ? `${label(worst.id)} stands ${(worst.dev * 1000).toFixed(0)} mm off the surface; tolerance is ${tol * 1000} mm: use narrower panels across the curve or a curved panel kind` : '' };
} };
