// Rationalisation: fewer distinct patterns cost less. Types are counted from measured pattern sizes rounded to the millimetre, not from labels.
import { panelGeom } from '../../lib/geom.mjs';
export default { id: 'panel-unique-types', run(d) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  const types = new Set(items.map(p => { const g = panelGeom(p); return `${p.kind}:${Math.round(g.box[0] * 1000)}x${Math.round(g.box[1] * 1000)}`; }));
  const n = items.length, u = types.size;
  return { score: n > 1 ? 1 - (u - 1) / (n - 1) : 1, evidence: { panels: n, unique_types: u },
    fix: u > 1 ? `${u} distinct patterns among ${n} panels; align panels to an even grid so more of them repeat` : '' };
} };
