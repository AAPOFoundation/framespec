// The skin does not pass through itself: the profile of an extrusion or a roof of revolution crosses neither itself nor the
// axis, and a patch neither passes through itself nor is drawn by a control net that doubles back (lib/skin.mjs). A skin that
// crosses itself scores 0; a doubled-back net is scored by the share of its steps that run backwards.
import { ramp } from '../../lib/api.mjs';
import { selfCrossing } from '../../lib/skin.mjs';
export default { id: 'surface-simple', run(d, ctx) {
  let r; try { r = selfCrossing(d.surface); } catch { return null; }
  const score = r.crossings ? 0 : ramp(r.net_back, ctx.params.bad_net_share, 0);
  return { score, evidence: { crossings: r.crossings, at: r.at, net_steps_back: +r.net_back.toFixed(3) },
    fix: r.crossings ? `the skin passes through itself${r.at ? ` near [${r.at}]` : ''}; give design_new a profile whose segments meet only at their ends, or control rows and columns that each advance across the plan`
      : score < 1 ? `${(r.net_back * 100).toFixed(0)} % of the control net's steps run backwards; order the control rows and columns so each advances across the plan` : '' };
} };
