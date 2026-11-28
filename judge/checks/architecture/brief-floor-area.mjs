// brief-floor-area (critical, fs-judge38): the usable floor U (brief-contract.md M3: covered plan points whose clear height is at
// least the brief's headroom, measured on the skin by lib/brief.mjs) against the asked `area_m2`. Full credit within
// `full_rel` of the asked area either way (contract section 6), 0 at `zero_rel` (6 %) and beyond, linear between. n/a without
// `area_m2`, which has no default.
import { ramp } from '../../lib/api.mjs';
import { briefFault, measureBrief } from '../../lib/brief.mjs';
export default { id: 'brief-floor-area', applies: d => !!d.brief && d.brief.area_m2 !== undefined && d.brief.plan_m === undefined && d.brief.diameter_m === undefined, run(d, ctx) {
  const fault = briefFault(d.brief); if (fault) return { score: 0, evidence: { fault }, fix: `repair the brief (${fault}); see brief-contract.md section 2` };
  const p = ctx.params, J = measureBrief(d), A = d.brief.area_m2, off = J.usable_m2 / A - 1, score = ramp(Math.abs(off), p.zero_rel, p.full_rel);
  return { score, evidence: { asked_m2: A, usable_m2: +J.usable_m2.toFixed(3), footprint_m2: +J.footprint_m2.toFixed(3), headroom_m: J.headroom_m, off: +off.toFixed(4) },
    fix: score < 1 ? `usable floor at ${J.headroom_m} m headroom is ${J.usable_m2.toFixed(2)} m2 against ${A} m2 asked: ${off < 0 ? 'enlarge the plan or raise the skin' : 'shrink the plan'} to within ${p.full_rel * 100} %` : '' };
} };
