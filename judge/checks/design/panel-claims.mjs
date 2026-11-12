// The panel schedule figures (developed width_m and length_m, area_m2) agree with the panel's own corners, and panels that
// share a type label are one pattern (same size and roll radius): a label that covers two patterns scores 0 for its panels.
import { blend, label, ramp } from '../../lib/api.mjs';
import { panelGeom } from '../../lib/geom.mjs';
import { developedBox } from '../../lib/developed.mjs';
import { samePattern } from '../../lib/skin.mjs';
const rel = (claim, real) => Number.isFinite(claim) && real > 0 ? Math.abs(claim - real) / real : Infinity;
export default { id: 'panel-claims', run(d, ctx) {
  const joint = d.panels?.joint_m ?? 0, rows = (d.panels?.items ?? []).map(p => {
    const g = panelGeom(p), box = developedBox(g, joint), claim = [p.developed?.width_m, p.developed?.length_m].sort((a, b) => a - b);
    return { id: p.id, error: Math.max(rel(claim[0], box[0]), rel(claim[1], box[1]), rel(p.area_m2, g.area)), claim, real: box.map(x => +x.toFixed(4)) };
  });
  if (!rows.length) return null;
  const first = new Map(), mixed = [];   // a type label stands for the pattern of its first panel; any other panel under it must match
  for (const p of d.panels.items) { if (typeof p.type !== 'string') continue; if (!first.has(p.type)) { first.set(p.type, p); continue; } let same = false; try { same = samePattern(first.get(p.type), p); } catch { /* counted above */ } if (!same && !mixed.includes(p.type)) mixed.push(p.type); }
  d.panels.items.forEach((p, k) => { if (mixed.includes(p.type)) rows[k].error = Infinity; });
  const worst = rows.reduce((a, b) => (b.error > a.error ? b : a));
  return { score: blend(rows.map(r => ramp(r.error, ctx.params.bad_error, ctx.params.good_error)), ctx.thresholds.aggregation),
    evidence: { panels: rows.length, wrong: rows.filter(r => r.error > ctx.params.good_error).length, worst: label(worst.id, 80), claimed_m: worst.claim.map(x => label(x, 40)), measured_m: worst.real, mixed_types: mixed.slice(0, 4).map(t => label(t, 60)) },
    fix: mixed.length ? `type ${label(mixed[0])} covers panels of different size or roll radius; give each pattern its own type` : worst.error > ctx.params.good_error ? `${label(worst.id)}: developed size and area_m2 disagree with its corners; recompute the flat pattern from the geometry` : '' };
} };
