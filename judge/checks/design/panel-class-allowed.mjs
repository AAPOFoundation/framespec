// Every panel has a curvature class the fabrication profile can form: flat, single (rolled cylinder or cone piece) or double.
// The score is the share of panel area in an allowed class, so a mostly developable skin with a few formed panels keeps most credit.
// A rationalised design (RATIONALISE-CONTRACT.md) may also record each panel's process: a panel whose recorded process the profile
// offers (thresholds.json rationalise.profiles) counts as allowed here, and panel-formable, mould-reuse and surface-deviation judge
// whether that process and mould can make it. Without the contract this row is unchanged.
import { label } from '../../lib/api.mjs';
import { curvatureClass, panelGeom } from '../../lib/geom.mjs';
import { limitsOf, rationalised } from '../../lib/rationalise.mjs';
export default { id: 'panel-class-allowed', run(d, ctx) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  let total = 0, out = 0, first = null; const offered = rationalised(d) ? limitsOf(ctx).processes : [];
  for (const p of items) { const area = panelGeom(p).area; total += area; if (!ctx.rules.panel_classes.includes(curvatureClass(p)) && !offered.includes(p.process)) { out += area; first ??= p.id; } }
  return { score: 1 - out / total, evidence: { panels_m2: +total.toFixed(2), not_formable_m2: +out.toFixed(2), first: label(first, 80), profile: ctx.profile.id },
    fix: out ? `${(out / total * 100).toFixed(0)} % of the skin is double-curved, which ${ctx.profile.id} cannot form; use flat or single-curved strips, or score against a profile that forms double curvature` : '' };
} };
