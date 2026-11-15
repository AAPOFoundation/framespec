// Cladding rationalisation: a panel on a mould is the mould shape cut to the panel's outline and placed by its pose, and that
// fabricated shape must lie on the design surface within the profile's surface tolerance (cladding.surface_tolerance_m). The
// largest distance is bounded between samples (lib/rationalise.mjs deviationBound, fs-judge11): the mould over the cut's
// parameter box on a lattice fine enough that the mould's and the surface's interpolation terms are each within
// bound_share x t / 2, plus those terms; the row scores that bound, and the evidence gives the largest sampled distance too.
// On a rational patch the surface term comes from the quotient rule (fs-judge14, lib/rationalise.mjs derivBounds).
// A panel whose mould, pose or grid cannot be read scores 0. Panels not on a mould are their own panel, with or without a grid,
// which panel-surface-deviation measures.
import { blend, label, ramp } from '../../lib/api.mjs';
import { deviationBound, fabricationOf, limitsOf, rationalised } from '../../lib/rationalise.mjs';
import { profileSegments } from '../../lib/geom.mjs';
export default { id: 'surface-deviation', applies: rationalised, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), rows = [], tol = ctx.lim('cladding.surface_tolerance_m');
  let segments; if (d.surface?.kind !== 'patch') { try { segments = profileSegments(d.surface); } catch { return { score: 0, evidence: { surface: 'missing or unreadable' }, fix: 'declare the surface so moulded panels can be measured against it' }; } }
  for (const [p, f] of fab) { if (f.own) continue;
    if (f.error) { rows.push({ id: p.id, score: 0, error: f.error }); continue; }
    const b = deviationBound(f, d.surface, segments, tol, L.bound_share), dev = b.bounded ? b.bound : b.sampled + b.mould_term;
    rows.push({ id: p.id, dev, sampled: b.sampled, bounded: b.bounded, score: ramp(dev / tol, ctx.params.bad_ratio, 1) }); }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.score < a.score || (b.score === a.score && (b.dev ?? Infinity) > (a.dev ?? Infinity)) ? b : a));
  return { score: blend(rows.map(r => r.score), ctx.thresholds.aggregation),
    evidence: { panels: rows.length, over: rows.filter(r => r.score < 1).length, worst: label(worst.id, 80), ...(worst.error ? { error: worst.error } : { deviation_mm: +(worst.sampled * 1000).toFixed(2), bound_mm: +(worst.dev * 1000).toFixed(2), ...(worst.bounded ? {} : { bounded: false }) }), tolerance_mm: tol * 1000 },
    fix: worst.error ? `${label(worst.id)}: ${worst.error}, so what was made cannot be measured` : worst.score < 1 ? `${label(worst.id)}: its mould, placed by its pose, stands ${(worst.sampled * 1000).toFixed(1)} mm off the surface; tolerance is ${tol * 1000} mm (${(worst.dev * 1000).toFixed(1)} mm bounded between samples): use a closer mould or a bespoke panel` : '' };
} };
