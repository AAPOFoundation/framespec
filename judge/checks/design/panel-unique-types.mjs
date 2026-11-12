// Rationalisation: fewer distinct patterns cost less. Types are counted from what is measured, to the millimetre, not from labels:
// the pattern's size and, for rolled pieces, the roll radius (a cylinder) or the sector's radii and angle (a cone).
import { patternKey } from '../../lib/skin.mjs';
export default { id: 'panel-unique-types', run(d) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  const types = new Set(items.map(patternKey));
  const n = items.length, u = types.size;
  return { score: n > 1 ? 1 - (u - 1) / (n - 1) : 1, evidence: { panels: n, unique_types: u },
    fix: u > 1 ? `${u} distinct patterns among ${n} panels; align panels to an even grid so more of them repeat` : '' };
} };
