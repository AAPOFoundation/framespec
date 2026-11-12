// Every panel has a curvature class the fabrication profile can form: flat, single (rolled cylinder or cone piece) or double.
// The score is the share of panel area in an allowed class, so a mostly developable skin with a few formed panels keeps most credit.
import { label } from '../../lib/api.mjs';
import { curvatureClass, panelGeom } from '../../lib/geom.mjs';
export default { id: 'panel-class-allowed', run(d, ctx) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  let total = 0, out = 0, first = null;
  for (const p of items) { const area = panelGeom(p).area; total += area; if (!ctx.rules.panel_classes.includes(curvatureClass(p))) { out += area; first ??= p.id; } }
  return { score: 1 - out / total, evidence: { panels_m2: +total.toFixed(2), not_formable_m2: +out.toFixed(2), first: label(first, 80), profile: ctx.profile.id },
    fix: out ? `${(out / total * 100).toFixed(0)} % of the skin is double-curved, which ${ctx.profile.id} cannot form; use flat or single-curved strips, or score against a profile that forms double curvature` : '' };
} };
