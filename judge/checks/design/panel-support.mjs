// Every panel is carried on two opposite edges. An edge counts as carried when both its corners lie on a frame member (any member: the check reads corners, not whether one member runs along the edge), so full credit means all four corners lie on the frame.
// Score the unsupported share: 1 at zero, 0 at 20%, linearly between. A crown cap (lib/skin.mjs crownCap) rests on the crown ring all round and is not read here. Fixing type, spacing and the unsupported span are not judged here.
// fs-judge26 (review s16 finding 6): every panel side that lies on a frame line is carried (lib/frame.mjs uncarriedSides: a side
// whose line the frame runs on along past one of its ends needs a member running along it). The guide box with
// purlin top-1-0:s1 deleted kept every corner on a member and was accepted at 0.974; the four panels at the ends of the purlin's line now
// lack a carried side (the two in the middle meet no member running along their line). Chosen over reading the frame's spacing against frame.rules: the rules are the product's record, so a
// mutant that deletes the purlin and rewrites purlin_spacing_m in the same edit evades a spacing check, and on a cage the spacing
// varies by face and near irregular vertices, while a side with no member under it is read from geometry alone. A panel with
// such a side counts as unsupported and, as one loose member does in load-path, holds the row at or under aggregation.mean
// (0.4): the row is critical, so the total is at most 0.76 of the mean, under the bar at any panel count. Over every fixture,
// recipe and pilot export none is read except dome-validator, the review's bad dome (32 sides), and the two form-found
// documents below.
// fs-judge27: read on every surface. fs-judge26 skipped form-found surfaces, keyed on surface.kind or spec.surface.kind (the
// checks see a scored form-found document as its fitted patch, lib/score.mjs), so a patch document whose spec claimed a
// form-found surface skipped the rule. The 16 and 20 sides of the two form-found documents that read any (judge10-ff-corners-k1
// and pilot free-B-012111 garden-shell, both corner-supported nets) are real: each is the inner side of a strip panel along a
// free edge, 1.27 to 1.42 m long, standing 0.11 to 0.12 m off the edge member, nearly parallel to it, over three quarters of its
// length, and joining the other free edge's member where the two converge at a supported corner; every such panel already has
// a corner off every member (24 of 30 and 16 of 30 panels unsupported, the row 0 before and after). The other 43 form-found
// documents (fixtures, recipes rebuilt through main, pilot exports, review s17's pavilion) read none. So the exclusion is gone
// and there is no key left to claim.
// fs-judge30 (review s18 finding 4): a side counts as carried only where members run along its whole length, with no stretch over
// 0.02 m uncovered (lib/frame.mjs uncarriedSides): 13 stubs of 0.12 or 0.03 m on the deleted purlin's path points had every
// sample on a member and read 0 sides; they now read 6. A deleted line end to end is also read by connections-listed, which
// compares the recorded spacing and counts with the members (lib/spacing.mjs).
// fs-judge33 (review s20 finding 2): a fold is a profile joint turning past frame.fold_deg (15 degrees), its own threshold; it shared
// frame.kink_deg (30) until fs-judge33, so a wall-to-roof crease of 25 degrees with its ring deleted was accepted with bare seams.
import { ramp, label } from '../../lib/api.mjs';
import { memberGeom, panelCorners, pointLineDist } from '../../lib/geom.mjs';
import { crownOf, edgeLines, foldLines } from '../../lib/skin.mjs';
import { uncarriedSides } from '../../lib/frame.mjs';
export default { id: 'panel-support', run(d, ctx) {
  const items = d.panels?.items ?? []; if (!items.length) return null;
  const lines = (d.frame?.members ?? []).map(m => memberGeom(m, 24).line), tol = ctx.lim('cladding.support_tolerance_m');
  const on = p => lines.some(line => pointLineDist(p, line) <= tol);
  // Under this corner-based carried-edge definition, either opposite pair is
  // carried exactly when all four corners are on the frame.
  const rows = crownOf(d, ctx.thresholds.frame).items.map(p => ({ id: p.id, carried: panelCorners(p).every(on) }));
  if (!rows.length) return null;
  // fs-judge31: the skin's edges and folds; a form-found surface is read as its fitted patch, as lib/score.mjs gives it to the rows
  const skin = d.surface?.kind === 'formfind' && Array.isArray(d.surface.control) ? { kind: 'patch', control: d.surface.control } : d.surface;
  let edges = [], folds = []; try { edges = edgeLines(skin); folds = foldLines(skin, ctx.thresholds.frame.fold_deg); } catch { /* doc-wellformed reads the surface */ }
  const sides = uncarriedSides(d, crownOf(d, ctx.thresholds.frame).items, tol, { edges, folds }), open = new Set(sides.map(x => x.panel)), cornerBad = new Set(rows.filter(r => !r.carried).map(r => r.id));
  for (const r of rows) if (open.has(r.id)) r.carried = false;
  // fs-judge31: an edge or fold side leads the fix only on a panel whose corners are all on the frame; where every such panel already
  // has a corner off it, the corners' fix comes first, as before fs-judge31 (a frame-line side leads as it did)
  const lead = sides.find(x => x.on === 'line' || !cornerBad.has(x.panel));
  const bad = rows.filter(r => !r.carried), mix = ctx.thresholds.aggregation, share = ramp(bad.length / rows.length, 0.2, 0);
  return { score: sides.length ? Math.min(share, mix.mean * (1 - bad.length / rows.length)) : share, evidence: { panels: rows.length, unsupported: bad.length, first: label(bad[0]?.id ?? null, 80), uncarried_sides: sides.length, ...(sides.some(x => x.on !== 'line') ? { on_edge: sides.filter(x => x.on === 'edge').length, on_fold: sides.filter(x => x.on === 'fold').length } : {}), ...(sides.length ? { first_side: `${label(sides[0].panel, 80)} side ${sides[0].side}` } : {}) },
    fix: lead ? `${label(lead.panel)} has a side on ${{ line: 'a frame line', edge: "the skin's edge", fold: 'a fold of the skin' }[lead.on]} with no member along it, and ${sides.length - 1} more sides; run the member along the whole line (rerun frame_set)` : bad.length ? `${label(bad[0].id)} and ${bad.length - 1} more lack two carried edges; every seam needs a frame line behind it (a purlin line at each joint between profile arcs), or reduce rib_spacing_m or purlin_spacing_m to carry the panel seams` : '' };
} };
