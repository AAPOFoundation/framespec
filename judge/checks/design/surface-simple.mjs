// The skin does not pass through itself: the profile of an extrusion or a roof of revolution crosses neither itself nor the
// axis, and a patch has neither intersecting faces nor a control net folded through itself (lib/skin.mjs).
// An overhang may face down: only meetings away from shared edges/vertices count, in any orientation.
import { selfCrossing } from '../../lib/skin.mjs';
export default { id: 'surface-simple', run(d) {
  let r; try { r = selfCrossing(d.surface); } catch { return null; }
  const score = r.crossings || r.net_crossings ? 0 : 1;
  return { score, evidence: { crossings: r.crossings, net_crossings: r.net_crossings, at: r.at, net_steps_back: +r.net_back.toFixed(3) },
    fix: r.crossings ? 'the skin passes through itself; give design_new a profile or control net whose faces meet only along shared edges'
      : r.net_crossings ? 'the control net folds through itself; reorder or move control points so its faces meet only along shared edges; overhangs are allowed' : '' };
} };
