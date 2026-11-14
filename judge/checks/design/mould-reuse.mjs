// Cladding rationalisation (RATIONALISE-CONTRACT.md): the panels a design puts on moulds reuse them as well as the judge's own
// greedy weighted set cover does, and each such panel fits its claimed mould after its recorded pose.
//   count  the judge clusters the design's moulded double panels itself (lib/rationalise.mjs greedyMoulds at the profile's
//          mould_fit_m) into G moulds, comparing the design surface resampled 5 x 5 over each panel's uv rectangle (designGrid;
//          the recorded grid only on a surface that is not a patch), never the recorded grids (fs-judge11: grids nudged 2 mm
//          made the cover need 18 moulds where 9 suffice); the design may use G + max(1, floor(margin_share x G)) distinct
//          moulds, and every mould beyond that costs 1 / bad_extra of the count score. A profile with no margin
//          (robotic-forming) sets no count limit.
//   fit    each panel's outline grid, carried into the mould's frame by the inverse pose, lies on the mould shape within the
//          mould's own tolerance_m (capped at the profile's mould_fit_m); the worst distance against it on the usual ratio ramp.
//   record each moulded panel's recorded grid lies on the design surface within grid_share x t (0.1 x 5 mm) and, with a uv,
//          its corners at the uv corners (gridOffSurface): the grid is the outline that cuts the mould, so a grid off the
//          surface is a false record; the ratio goes on the same ramp and the panel's score is the lower of fit and record.
// The score is the lower of count and fit, so a false fit cannot be paid for by few moulds, nor many moulds by good fits.
import { blend, label, ramp } from '../../lib/api.mjs';
import { profileSegments } from '../../lib/geom.mjs';
import { allowedMoulds, designGrid, fabricationOf, greedyMoulds, gridOffSurface, limitsOf, panelRegion, rationalised } from '../../lib/rationalise.mjs';
export default { id: 'mould-reuse', applies: rationalised, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), items = (d.panels?.items ?? []).filter(p => p && typeof p === 'object' && ((p.mould !== undefined && p.mould !== null) || p.process === 'moulded'));
  if (!items.length) return null;
  let segments; if (d.surface?.kind !== 'patch') { try { segments = profileSegments(d.surface); } catch { return { score: 0, evidence: { surface: 'missing or unreadable' }, fix: 'declare the surface so moulded panels can be measured against it' }; } }
  const recTol = L.grid_share * ctx.lim('cladding.surface_tolerance_m');
  const rows = items.map(p => { const f = fab.get(p); if (f.error) return { id: p.id, score: 0, error: f.error };
    const tol = Math.min(f.tol, L.mould_fit_m); let dev = 0; for (const row of f.cut) for (const c of row) dev = Math.max(dev, c.d);
    const off = gridOffSurface(d, p, segments), fit = ramp(dev / tol, ctx.params.bad_ratio, 1), rec = ramp(off / recTol, ctx.params.bad_ratio, 1);
    return { id: p.id, dev, tol, off, record: rec < fit, score: Math.min(fit, rec) }; });
  const used = new Set(items.filter(p => p.mould !== undefined && p.mould !== null).map(p => String(p.mould))).size;
  const G = greedyMoulds(items.filter(p => p.kind === 'double').map(p => { const r = panelRegion(d, p); return { id: p.id, grid: r ? designGrid(d.surface, r) : p.grid }; }), L.mould_fit_m, L.greedy).length;
  const allowed = allowedMoulds(G, L.margin_share), count = allowed === null ? 1 : ramp(used - allowed, ctx.params.bad_extra, 0);
  const fit = blend(rows.map(r => r.score), ctx.thresholds.aggregation), worst = rows.reduce((a, b) => (b.score < a.score || (b.score === a.score && (b.dev ?? Infinity) > (a.dev ?? Infinity)) ? b : a)), broken = rows.find(r => r.error);
  const offWorst = Math.max(0, ...rows.map(r => r.off ?? 0));
  return { score: Math.min(count, fit),
    evidence: { panels: rows.length, moulds: used, greedy: G, allowed, off: rows.filter(r => r.score < 1).length, worst: label(worst.id, 80), ...(worst.error ? { error: worst.error } : { deviation_mm: +(worst.dev * 1000).toFixed(2), tolerance_mm: +(worst.tol * 1000).toFixed(2) }), grid_off_mm: +(offWorst * 1000).toFixed(2), grid_limit_mm: +(recTol * 1000).toFixed(2) },
    fix: broken ? `${label(broken.id)}: ${broken.error}; record the mould in panels.moulds with its shape and tolerance_m, and a rigid pose`
      : fit < 1 && worst.record ? `${label(worst.id)}: its recorded grid stands ${(worst.off * 1000).toFixed(1)} mm off the design surface or its uv; the limit is ${(recTol * 1000).toFixed(1)} mm: record the outline on the surface`
      : fit < 1 ? `${label(worst.id)} sits ${(worst.dev * 1000).toFixed(1)} mm off its mould after its pose; tolerance is ${(worst.tol * 1000).toFixed(1)} mm: refit the pose or move the panel to a mould it fits`
      : count < 1 ? `${used} moulds where the judge's greedy cover needs ${G} (${allowed} allowed): put panels that fit an existing mould on it` : '' };
} };
