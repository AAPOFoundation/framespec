// Rationalisation: the share of panel area that is flat or single-curved. A free form is not refused; it earns less here.
import { curvatureClass, panelGeom } from '../../lib/geom.mjs';
export default { id: 'developable-share', run(d) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  const by = { flat: 0, single: 0, double: 0 }; for (const p of items) by[curvatureClass(p)] += panelGeom(p).area;
  const total = by.flat + by.single + by.double, share = (by.flat + by.single) / total;
  return { score: share, evidence: { flat_m2: +by.flat.toFixed(2), single_m2: +by.single.toFixed(2), double_m2: +by.double.toFixed(2) },
    fix: share < 1 ? `${((1 - share) * 100).toFixed(0)} % of the skin needs double-curved forming; developable strips over the same surface would cut that cost` : '' };
} };
