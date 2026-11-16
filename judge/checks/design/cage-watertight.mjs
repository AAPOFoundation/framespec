// Contract section 8, `cage-watertight`, the design half (fs-judge20; the stage half is checks/stage/cage-watertight.mjs and
// shares its weight). On a panelled cage, every panel edge (the chord between two of its corners, which lie on the skin at their
// own uv corners: panel-surface-deviation holds them there) must be matched by an edge of another panel with the same two ends
// (within `node_m`), or lie on a boundary of the cage: the panel's side is at its face's own edge (uv 0 or 1 there) and that edge
// of the face has no other face (lib/cage.mjs onBoundarySide). A test by distance to the boundary's limit polylines failed at size:
// on a 60 x 40 x 20 m open box the chords of one ninth of an edge stand more than 5 mm off an 8-chord polyline. The unmatched length that lies on no boundary, as a share of all panel edge length, ramps from
// `edge_good_share` (1) to `edge_bad_share` (0): on a closed body that is every unmatched edge, and one panel dropped from the
// judge's 4 x 4 torus (384 panels) leaves 0.26 % unmatched. n/a off a cage or without panels.
import { label, ramp } from '../../lib/api.mjs';
import { add, dist, mul, panelCorners } from '../../lib/geom.mjs';
import { cageEdgeLoops, onBoundarySide } from '../../lib/cage.mjs';
export default { id: 'cage-watertight', applies: d => d.surface?.kind === 'cage' && (d.panels?.items ?? []).length > 0, run(d, ctx) {
  const p = ctx.params, edges = [];
  for (const panel of d.panels.items) { let c; try { c = panelCorners(panel); } catch { continue; } for (let k = 0; k < 4; k++) edges.push({ id: panel.id, panel, k, a: c[k], b: c[(k + 1) % 4], len: dist(c[k], c[(k + 1) % 4]) }); }
  if (!edges.length) return null;
  const cell = Math.max(p.node_m * 1e3, 1e-6), keyOf = q => q.map(x => Math.floor(x / cell)), byMid = new Map();
  edges.forEach((e, i) => { e.mid = mul(add(e.a, e.b), 0.5); const k = keyOf(e.mid).join(','); if (!byMid.has(k)) byMid.set(k, []); byMid.get(k).push(i); });
  const same = (e, f) => (dist(e.a, f.a) <= p.node_m && dist(e.b, f.b) <= p.node_m) || (dist(e.a, f.b) <= p.node_m && dist(e.b, f.a) <= p.node_m);
  let loops; try { loops = cageEdgeLoops(d.surface).flat(); } catch { return { score: 0, evidence: { surface: 'the cage inputs are refused' }, fix: 'record cage inputs that design_new accepts' }; }
  const onBoundary = e => onBoundarySide(d.surface, e.panel, e.k);
  let total = 0, off = 0, first = null;
  edges.forEach((e, i) => { total += e.len; const [x, y, z] = keyOf(e.mid); let matched = false;
    for (let a = -1; a <= 1 && !matched; a++) for (let b = -1; b <= 1 && !matched; b++) for (let c = -1; c <= 1 && !matched; c++) for (const j of byMid.get(`${x + a},${y + b},${z + c}`) ?? []) if (j !== i && edges[j].id !== e.id && same(e, edges[j])) { matched = true; break; }
    if (!matched && !onBoundary(e)) { off += e.len; first ??= e.id; } });
  const share = total ? off / total : 0;
  return { score: ramp(share, p.edge_bad_share, p.edge_good_share), evidence: { panel_edges: edges.length, unmatched_m: +off.toFixed(3), unmatched_share: +share.toFixed(5), boundary_lines: loops.length, first: label(first, 80) },
    fix: share > p.edge_good_share ? `${(share * 100).toFixed(2)} % of panel edge length meets no other panel and no opening of the cage (first ${label(first)}); rerun panels_set so every face is panelled and panel corners coincide across face edges` : '' };
} };
