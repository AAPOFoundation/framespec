// Supports stand for footings or a wall under the edge of the skin; the model has no columns. Two things are measured:
//   edge   each support lies on an edge of the skin (eaves, gable end, base ring, side of a patch) within the support tolerance
//   hang   no part of the frame lies below the lowest support by more than a share of the frame's height (a roof that hangs
//          under its supports is a trough, not a roof)
// The score is the lower of the two. A column inside the plan, or a hung roof, is outside what the tool models.
import { blend, ramp } from '../../lib/api.mjs';
import { memberGeom } from '../../lib/geom.mjs';
import { edgeDist, edgeLines } from '../../lib/skin.mjs';
export default { id: 'supports-grounded', run(d, ctx) {
  const supports = (d.frame?.supports ?? []).filter(s => Array.isArray(s?.at) && s.at.length === 3), members = d.frame?.members ?? []; if (!members.length) return null;
  if (!supports.length) return { score: 0, evidence: { supports: 0 }, fix: 'add supports at the feet of the frame' };
  let lines; try { lines = edgeLines(d.surface); } catch { return null; }
  const tol = ctx.lim('cladding.support_tolerance_m'), inside = supports.filter(s => edgeDist(d.surface, s.at, lines) > tol);
  const z = members.flatMap(m => { try { return memberGeom(m, 8).line.map(p => p[2]); } catch { return []; } }), low = Math.min(...z), high = Math.max(...z), base = Math.min(...supports.map(s => s.at[2]));
  const hang = high > low ? Math.max(0, base - low) / (high - low) : 0, edge = blend(supports.map(s => (inside.includes(s) ? 0 : 1)), ctx.thresholds.aggregation);
  return { score: Math.min(edge, ramp(hang, ctx.params.bad_hang_ratio, 0)), evidence: { supports: supports.length, off_edge: inside.length, first: inside[0]?.at ?? null, lowest_support_m: +base.toFixed(3), lowest_frame_m: +low.toFixed(3), hang_ratio: +hang.toFixed(3) },
    fix: hang > 0 ? `the frame hangs ${(base - low).toFixed(2)} m below its lowest support: supports belong at the lowest points of the frame` : inside.length ? `${inside.length} supports lie inside the skin, away from its edges; a support stands for a footing or wall under an edge, and the model has no columns` : '' };
} };
