// Every panel is carried on two opposite edges. An edge counts as carried when both its corners lie on a frame member (any member: the check reads corners, not whether one member runs along the edge), so full credit means all four corners lie on the frame.
// Score the unsupported share: 1 at zero, 0 at 20%, linearly between. A crown cap (lib/skin.mjs crownCap) rests on the crown ring all round and is not read here. Fixing type, spacing and the unsupported span are not judged here.
// fs-judge26 (review s16 finding 6): every panel side that lies on a frame line is carried (lib/frame.mjs uncarriedSides: a side
// whose line the frame runs on along past one of its ends needs a member running along it). The guide box with
// purlin top-1-0:s1 deleted kept every corner on a member and was accepted at 0.974; the four panels at the ends of the purlin's line now
// lack a carried side (the two in the middle meet no member running along their line). Chosen over reading the frame's spacing against frame.rules: the rules are the product's record, so a
// mutant that deletes the purlin and rewrites purlin_spacing_m in the same edit evades a spacing check, and on a cage the spacing
// varies by face and near irregular vertices, while a side with no member under it is read from geometry alone. A panel with
// such a side counts as unsupported and, as one loose member does in load-path, holds the row at or under aggregation.mean
// (0.4): the row is critical, so the total is at most 0.76 of the mean, under the bar at any panel count. Not read on a
// form-found surface, where the frame is laid along the net's own lines and crosses panel seams at shallow angles (two honest
// form-found exports read 16 and 20 such sides). The checks see a form-found document as its fitted patch (lib/score.mjs), so its
// recorded spec.surface.kind names it; a patch whose spec claims a form-found surface only returns to the reading before fs-judge26.
// Over every other fixture, recipe and pilot export none is read except dome-validator, the review's bad dome (32 sides).
import { ramp, label } from '../../lib/api.mjs';
import { memberGeom, panelCorners, pointLineDist } from '../../lib/geom.mjs';
import { crownOf } from '../../lib/skin.mjs';
import { uncarriedSides } from '../../lib/frame.mjs';
export default { id: 'panel-support', run(d, ctx) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  const lines = (d.frame?.members ?? []).map(m => memberGeom(m, 24).line), tol = ctx.lim('cladding.support_tolerance_m');
  const on = p => lines.some(line => pointLineDist(p, line) <= tol);
  // Under this corner-based carried-edge definition, either opposite pair is
  // carried exactly when all four corners are on the frame.
  const rows = crownOf(d, ctx.thresholds.frame).items.map(p => ({ id: p.id, carried: panelCorners(p).every(on) }));
  if (!rows.length) return null;
  const sides = d.surface?.kind === 'formfind' || d.spec?.surface?.kind === 'formfind' ? [] : uncarriedSides(d, crownOf(d, ctx.thresholds.frame).items, tol), open = new Set(sides.map(x => x.panel));
  for (const r of rows) if (open.has(r.id)) r.carried = false;
  const bad = rows.filter(r => !r.carried), mix = ctx.thresholds.aggregation, share = ramp(bad.length / rows.length, 0.2, 0);
  return { score: sides.length ? Math.min(share, mix.mean * (1 - bad.length / rows.length)) : share, evidence: { panels: rows.length, unsupported: bad.length, first: label(bad[0]?.id ?? null, 80), uncarried_sides: sides.length, ...(sides.length ? { first_side: `${label(sides[0].panel, 80)} side ${sides[0].side}` } : {}) },
    fix: sides.length ? `${label(sides[0].panel)} has a side on a frame line with no member along it, and ${sides.length - 1} more sides; run the member along the whole line (rerun frame_set)` : bad.length ? `${label(bad[0].id)} and ${bad.length - 1} more lack two carried edges; every seam needs a frame line behind it (a purlin line at each joint between profile arcs), or reduce rib_spacing_m or purlin_spacing_m to carry the panel seams` : '' };
} };
