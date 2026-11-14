// Cladding rationalisation (RATIONALISE-CONTRACT.md): the panels a design puts on moulds reuse them as well as the judge's own
// greedy weighted set cover does, and each such panel fits its claimed mould after its recorded pose.
//   count  the judge clusters the design's moulded double panels itself (lib/rationalise.mjs greedyMoulds at the profile's
//          mould_fit_m) into G moulds; the design may use G + floor(margin_share x G) distinct moulds, and every mould beyond
//          that costs 1 / bad_extra of the count score. A profile with no margin (robotic-forming) sets no count limit.
//   fit    each panel's outline grid, carried into the mould's frame by the inverse pose, lies on the mould shape within the
//          mould's own tolerance_m (capped at the profile's mould_fit_m); the worst distance against it on the usual ratio ramp.
// The score is the lower of the two, so a false fit cannot be paid for by few moulds, nor many moulds by good fits.
import { blend, label, ramp } from '../../lib/api.mjs';
import { allowedMoulds, fabricationOf, greedyMoulds, limitsOf, rationalised } from '../../lib/rationalise.mjs';
export default { id: 'mould-reuse', applies: rationalised, run(d, ctx) {
  const L = limitsOf(ctx), fab = fabricationOf(d), items = (d.panels?.items ?? []).filter(p => p && typeof p === 'object' && ((p.mould !== undefined && p.mould !== null) || p.process === 'moulded'));
  if (!items.length) return null;
  const rows = items.map(p => { const f = fab.get(p); if (f.error) return { id: p.id, score: 0, error: f.error };
    const tol = Math.min(f.tol, L.mould_fit_m); let dev = 0; for (const row of f.cut) for (const c of row) dev = Math.max(dev, c.d);
    return { id: p.id, dev, tol, score: ramp(dev / tol, ctx.params.bad_ratio, 1) }; });
  const used = new Set(items.filter(p => p.mould !== undefined && p.mould !== null).map(p => String(p.mould))).size, G = greedyMoulds(items.filter(p => p.kind === 'double'), L.mould_fit_m, L.greedy).length;
  const allowed = allowedMoulds(G, L.margin_share), count = allowed === null ? 1 : ramp(used - allowed, ctx.params.bad_extra, 0);
  const fit = blend(rows.map(r => r.score), ctx.thresholds.aggregation), worst = rows.reduce((a, b) => (b.score < a.score || (b.score === a.score && (b.dev ?? Infinity) > (a.dev ?? Infinity)) ? b : a)), broken = rows.find(r => r.error);
  return { score: Math.min(count, fit),
    evidence: { panels: rows.length, moulds: used, greedy: G, allowed, off: rows.filter(r => r.score < 1).length, worst: label(worst.id, 80), ...(worst.error ? { error: worst.error } : { deviation_mm: +(worst.dev * 1000).toFixed(2), tolerance_mm: +(worst.tol * 1000).toFixed(2) }) },
    fix: broken ? `${label(broken.id)}: ${broken.error}; record the mould in panels.moulds with its shape and tolerance_m, and a rigid pose` : fit < 1 ? `${label(worst.id)} sits ${(worst.dev * 1000).toFixed(1)} mm off its mould after its pose; tolerance is ${(worst.tol * 1000).toFixed(1)} mm: refit the pose or move the panel to a mould it fits`
      : count < 1 ? `${used} moulds where the judge's greedy cover needs ${G} (${allowed} allowed): put panels that fit an existing mould on it` : '' };
} };
