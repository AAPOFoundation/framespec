// brief-honest (critical, fs-judge38): brief-contract.md M11. The judge re-measures every figure of the product's `brief_measured`
// (lib/brief.mjs measureBrief, from the skin) and compares: areas within max(area_rel x the judge's figure, area_abs_m2), lengths
// within length_m, shares within share, booleans, sides and the axis exactly; each graded figure falls to 0 at bad_factor x its
// tolerance. north_deg must equal brief.north_deg when the brief states it (a north the brief fixes cannot be altered), and the
// judge reads the compass frame from the record's north_deg otherwise. brief_measured.form must hold one entry per word of
// brief.form: a boolean for a vocabulary word, null for any other (the verdicts themselves are fs-judge39's form row). A missing
// record scores 0. The row is the lowest figure.
import { briefFault, honesty, measureBrief } from '../../lib/brief.mjs';
export default { id: 'brief-honest', applies: d => !!d.brief, run(d, ctx) {
  const fault = briefFault(d.brief); if (fault) return { score: 0, evidence: { fault }, fix: `repair the brief (${fault}); see brief-contract.md section 2` };
  const r = honesty(d, measureBrief(d), ctx.params);
  return { score: r.score, evidence: { failed: r.failed.slice(0, 6).map(x => x.slice(0, 50)), first: r.first && r.first.slice(0, 200) },
    fix: r.score < 1 ? `record in brief_measured what the skin measures; wrong: ${r.failed.slice(0, 4).map(x => x.slice(0, 40)).join(', ')}` : '' };
} };
