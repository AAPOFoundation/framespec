// Cladding rationalisation: a panel on a mould is the mould shape cut to the panel's outline and placed by its pose, and that
// fabricated shape must lie on the design surface within the profile's surface tolerance (cladding.surface_tolerance_m). It is
// sampled at the 5 x 5 outline grid pulled back onto the mould and halfway between those points (9 x 9), and each sample's
// distance to the design surface is the judge's own (patch search on a patch, profile distance otherwise). A panel whose
// mould, pose or grid cannot be read scores 0. Panels not on a mould are their own grid, which panel-surface-deviation measures.
import { blend, label, ramp } from '../../lib/api.mjs';
import { fabricationOf, finerSamples, rationalised, surfaceDistance } from '../../lib/rationalise.mjs';
import { profileSegments } from '../../lib/geom.mjs';
export default { id: 'surface-deviation', applies: rationalised, run(d, ctx) {
  const fab = fabricationOf(d), rows = [], tol = ctx.lim('cladding.surface_tolerance_m');
  let segments; if (d.surface?.kind !== 'patch') { try { segments = profileSegments(d.surface); } catch { return { score: 0, evidence: { surface: 'missing or unreadable' }, fix: 'declare the surface so moulded panels can be measured against it' }; } }
  for (const [p, f] of fab) { if (f.own) continue;
    if (f.error) { rows.push({ id: p.id, score: 0, error: f.error }); continue; }
    let dev = 0; for (const x of finerSamples(f)) dev = Math.max(dev, surfaceDistance(d.surface, x, segments));
    rows.push({ id: p.id, dev, score: ramp(dev / tol, ctx.params.bad_ratio, 1) }); }
  if (!rows.length) return null;
  const worst = rows.reduce((a, b) => (b.score < a.score || (b.score === a.score && (b.dev ?? Infinity) > (a.dev ?? Infinity)) ? b : a));
  return { score: blend(rows.map(r => r.score), ctx.thresholds.aggregation),
    evidence: { panels: rows.length, over: rows.filter(r => r.score < 1).length, worst: label(worst.id, 80), ...(worst.error ? { error: worst.error } : { deviation_mm: +(worst.dev * 1000).toFixed(2) }), tolerance_mm: tol * 1000 },
    fix: worst.error ? `${label(worst.id)}: ${worst.error}, so what was made cannot be measured` : worst.score < 1 ? `${label(worst.id)}: its mould, placed by its pose, stands ${(worst.dev * 1000).toFixed(1)} mm off the surface; tolerance is ${tol * 1000} mm: use a closer mould or a bespoke panel` : '' };
} };
