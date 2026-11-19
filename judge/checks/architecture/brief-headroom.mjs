// brief-headroom (fs-judge38): the headroom share U / F (brief-contract.md M4), the part of the covered floor that has the
// brief's clear height. The contract names the measure but no target; this row gives full credit from `full_share` up and 0 at
// `zero_share` and below (thresholds.json checks.brief-headroom, derivation there), so a building whose floor is mostly too low to
// stand in reads low whatever its area. Applies to every document with a brief (headroom has a default).
import { ramp } from '../../lib/api.mjs';
import { briefFault, measureBrief } from '../../lib/brief.mjs';
export default { id: 'brief-headroom', applies: d => !!d.brief, run(d, ctx) {
  const fault = briefFault(d.brief); if (fault) return { score: 0, evidence: { fault }, fix: `repair the brief (${fault}); see brief-contract.md section 2` };
  const p = ctx.params, J = measureBrief(d), score = ramp(J.headroom_share, p.zero_share, p.full_share);
  return { score, evidence: { headroom_share: +J.headroom_share.toFixed(4), usable_m2: +J.usable_m2.toFixed(3), footprint_m2: +J.footprint_m2.toFixed(3), headroom_m: J.headroom_m },
    fix: score < 1 ? `only ${(J.headroom_share * 100).toFixed(1)} % of the covered floor has ${J.headroom_m} m clear: raise the skin or steepen its edges until at least ${p.full_share * 100} % does` : '' };
} };
