// Every panel lies on the design surface within the cladding tolerance. A crown cap is the exception: it is a flat disc on the
// crown ring, below the surface by the sagitta of the opening, which thresholds frame.crown_opening_max_radius_m bounds. Flat and cone pieces that stand in for a curved
// surface are measured at their corners, ruling midpoints and (flat) centre; a cylinder piece also has its claimed radius
// compared with the profile arc it sits on (the segment nearest to all four corners), as the difference in sagitta over its chord.
// fs-judge22 (review s15 finding 3): on a cage a point read over the tolerance on the edge of its own uv rectangle is read against its
// face and the face's one-ring (lib/cage.mjs cageClosestNear): a correct panel at a concave opening corner chords the next face.
// fs-judge24 (review s16 finding 1): the tolerance is a hard fabrication limit. A panel within it scores 1; one over it by up to
// the measuring margin (params.margin, a share of the tolerance) is graded on the usual ramp to bad_ratio; one past the
// tolerance plus the margin scores 0, which holds the row at or under 0.4 (aggregation.mean) and, the row being critical, the
// total at or under 0.76 of the mean, under the 0.8 bar at any panel count. Until then a skin with every panel 10 mm off (twice
// the tolerance) between untouched seams was accepted at 0.825 to 0.837.
import { blend, label, ramp } from '../../lib/api.mjs';
import { deviationOf, readSurface, patchCylinder } from '../../lib/surface.mjs';
import { crownOf } from '../../lib/skin.mjs';
export default { id: 'panel-surface-deviation', run(d, ctx) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  let segments; try { segments = readSurface(d.surface); } catch { return { score: 0, evidence: { surface: 'missing or unreadable' }, fix: 'declare the surface (kind with profile or control) so panels can be measured against it' }; }
  const tol = ctx.lim('cladding.surface_tolerance_m');
  const rows = crownOf(d, ctx.thresholds.frame).items.map(p => ({ id: p.id, dev: deviationOf(d.surface, p, segments, tol), claim_error: d.surface.kind==='patch'&&p.kind==='cylinder'&&p.arc_mid?patchCylinder(p).error:0 })); if (!rows.length) return null;
  const missing = d.surface.kind === 'patch' && items.some(p => p.kind === 'cylinder' && !p.arc_mid);
  const worst = rows.reduce((a, b) => (b.dev > a.dev ? b : a)), past = r => r.dev / tol > 1 + ctx.params.margin, beyond = rows.filter(past).length;
  return { score: blend(rows.map(r => (past(r) ? 0 : ramp(r.dev / tol, ctx.params.bad_ratio, 1))), ctx.thresholds.aggregation),
    evidence: { panels: rows.length, over: rows.filter(r => r.dev > tol).length, past_margin: beyond, worst: label(worst.id, 80), deviation_mm: +(worst.dev * 1000).toFixed(1), tolerance_mm: tol * 1000, margin_mm: +(tol * ctx.params.margin * 1000).toFixed(2) },
    fix: missing ? 'record arc_mid for each patch cylinder; without it the judge measures the flat chord' : worst.claim_error > tol ? `${label(worst.id)}: arc_mid, radius_m and translated rulings disagree by ${(worst.claim_error*1000).toFixed(0)} mm; recompute the cylinder geometry` : worst.dev > tol ? `${label(worst.id)} stands ${(worst.dev * 1000).toFixed(0)} mm off the surface; tolerance is ${tol * 1000} mm: use narrower panels across the curve or a curved panel kind${beyond ? `; ${beyond} past ${+(tol * (1 + ctx.params.margin) * 1000).toFixed(2)} mm (the margin) fail the design` : ''}` : '' };
} };
