// brief-openings (critical, fs-judge38): every asked opening passes the passage test of brief-contract.md M5 at its asked size and
// sill (lib/brief.mjs passWall, passSky): a door or window as the open prism of its width and height swept in from its side to
// where the centre of its leading face lies over the usable floor, meeting no skin and ending under the skin; a skylight as the
// plan rectangle swept down to the headroom over the hull of the usable floor. Passing at the asked size and sill is the
// contract's "width and height at least asked, sill no higher". Two openings on one side must not overlap. The row is the
// lowest opening: one that fails reads 0. n/a without asked openings.
import { briefFault, measureBrief, openingOf } from '../../lib/brief.mjs';
const f3 = x => +x.toFixed(3);
export default { id: 'brief-openings', applies: d => !!d.brief && Array.isArray(d.brief.openings) && d.brief.openings.length > 0, run(d) {
  const fault = briefFault(d.brief); if (fault) return { score: 0, evidence: { fault }, fix: `repair the brief (${fault}); see brief-contract.md section 2` };
  const J = measureBrief(d), failed = J.openings.filter(o => !o.pass);
  const first = failed[0], asked = first ? openingOf(d.brief.openings.find(o => o.id === first.id)) : null;
  return { score: failed.length ? 0 : 1,
    evidence: { asked: J.openings.length, failed: failed.slice(0, 4).map(o => o.id.slice(0, 40)), first: first ? { id: first.id.slice(0, 40), side: first.side, clear_width_m: f3(first.clear_width_m), clear_height_m: f3(first.clear_height_m), sill_m: first.sill_m === null ? null : f3(first.sill_m), overlap: !!first.overlap } : null },
    fix: first ? `${first.kind} ${first.id.slice(0, 40)}: no ${asked.width_m} x ${asked.height_m} m opening${asked.kind === 'skylight' ? ' in the roof' : ` at sill ${asked.sill_m} m from the ${first.side} side`} reaches the usable floor${first.overlap ? ' beside the other openings on that side' : ''}; open or turn the skin so it does` : '' };
} };
