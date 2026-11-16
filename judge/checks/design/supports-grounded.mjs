// Supports stand for footings or a wall under the edge of the skin; the model has no columns. Two things are measured:
//   edge   each support lies on an edge of the skin (eaves, gable end, base ring, side of a patch) within the support tolerance
//   hang   no part of the frame lies below the lowest support by more than a share of the frame's height (a roof that hangs
//          under its supports is a trough, not a roof)
// The score is the lower of the two. A column inside the plan, or a hung roof, is outside what the tool models.
// The fix names the term that limits the row (fs-judge10). A drop of about 1e-17 m is roundoff in the frame's sampled points, not a
// hung frame, so it is not reported as "hangs 0.00 m" (review s8 finding 4, the bowl drawn from the axis and the closed
// sphere, whose supports all stand on the small ring beside the axis). A revolve that meets the axis at its lower end (a bowl
// or funnel tip) or at both ends (a closed body) has no skin edge there to stand on, and the fix says so.
import { blend, ramp } from '../../lib/api.mjs';
import { memberGeom, profileSegments } from '../../lib/geom.mjs';
import { edgeDist, edgeLines, profilePoints } from '../../lib/skin.mjs';
import { cageEdgeLoops, cageMeasure } from '../../lib/cage.mjs';
// fs-judge20: on a cage (contract section 6) a support is grounded when it stands within the support tolerance of the frame's lowest
// node (the `low` rule, open and closed bodies alike) or on the boundary loop that holds the lowest boundary point
// (`perimeter`); a support at any other opening, or high on a closed body, stands for a column the model does not have.
// Where a revolve profile meets the axis below its other end, or at both ends, the skin closes there and has no edge.
function tip(surface) {
  if (surface?.kind !== 'revolve') return '';
  const pts = profilePoints(profileSegments(surface)), a = pts[0], b = pts.at(-1), onAxis = q => q[0] <= 1e-9;   // as edgeLines, which gives an end ring only above 1e-9 m
  if (onAxis(a) && onAxis(b)) return ': the profile meets the axis at both ends, a closed body with no edge; end it at a base ring off the axis';
  return (onAxis(a) && a[1] < b[1]) || (onAxis(b) && b[1] < a[1]) ? ": the profile meets the axis at its lower end, a bowl or funnel tip with no edge; only a revolve's top may close on the axis" : '';
}
const at = p => `[${p.map(x => +x.toFixed(3)).join(', ')}]`;
export default { id: 'supports-grounded', run(d, ctx) {
  const supports = (d.frame?.supports ?? []).filter(s => Array.isArray(s?.at) && s.at.length === 3), members = d.frame?.members ?? []; if (!members.length) return null;
  if (!supports.length) return { score: 0, evidence: { supports: 0 }, fix: 'add supports at the feet of the frame' };
  let lines; try { lines = edgeLines(d.surface); } catch { return null; }
  const tol = ctx.lim('cladding.support_tolerance_m'), cage = d.surface?.kind === 'cage';
  let grounded = s => edgeDist(d.surface, s.at, lines) <= tol;
  // the lowest node: of the recorded connections and the members' ends (contract section 6: `low` holds every node within 0.05 m
  // of the lowest node); a frame hung below its supports between nodes is the hang term's question
  if (cage) { const loops = cageEdgeLoops(d.surface), nodes = [...(d.connections ?? []).map(c => c?.at), ...members.flatMap(m => [m?.start, m?.end])].filter(q => Array.isArray(q) && q.length === 3 && q.every(Number.isFinite));
    const low = nodes.length ? Math.min(...nodes.map(q => q[2])) : cageMeasure(d.surface).bounds_m[0][2]; grounded = s => s.at[2] <= low + tol || (loops.length > 0 && edgeDist(d.surface, s.at, loops[0]) <= tol); }
  const inside = supports.filter(s => !grounded(s));
  const points = members.flatMap(m => { try { return memberGeom(m, 8).line; } catch { return []; } }), z = points.map(p => p[2]), low = Math.min(...z), high = Math.max(...z), base = Math.min(...supports.map(s => s.at[2]));
  const lowest = points[z.indexOf(low)] ?? [], drop = base - low;
  const hang = high > low ? Math.max(0, base - low) / (high - low) : 0, edge = blend(supports.map(s => (inside.includes(s) ? 0 : 1)), ctx.thresholds.aggregation);
  const hangScore = ramp(hang, ctx.params.bad_hang_ratio, 0), close = tip(d.surface);
  // The hang text is given only when the hang limits the row, so a roundoff drop beside supports off the edges (it read
  // "hangs 0.00 m" on the bowl) never displaces the edge text.
  const hangText = hangScore < 1 ? `the frame hangs ${drop >= 0.005 ? drop.toFixed(2) + ' m' : (drop * 1000).toFixed(drop >= 5e-4 ? 1 : 3) + ' mm'} below its lowest support, at ${at(lowest)}: supports belong at the lowest points of the frame` : '';
  const edgeText = !inside.length ? '' : cage ? `${inside.length} supports stand neither at the cage's lowest 0.05 m nor on its lowest boundary loop (first at ${at(inside[0].at)}); frame_set supports low or perimeter, never another opening`
    : `${inside.length} supports lie inside the skin, away from its edges (first at ${at(inside[0].at)})${close || '; a support stands for a footing or wall under an edge, and the model has no columns'}`;
  const fix = (hangScore < edge ? hangText || edgeText : edgeText || hangText);   // the term that limits the row; both together exceed the 240-byte fix
  return { score: Math.min(edge, hangScore), evidence: { supports: supports.length, off_edge: inside.length, first: inside[0]?.at ?? null, lowest_support_m: +base.toFixed(3), lowest_frame_m: +low.toFixed(3), hang_ratio: +hang.toFixed(3) }, fix };
} };
