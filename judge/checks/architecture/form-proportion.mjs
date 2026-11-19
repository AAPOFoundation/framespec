// M10 is reported at weight zero. There are no owner-ranked bands yet; finite measures get a neutral score, not a taste claim.
import { briefFault, measureProportion } from '../../lib/brief.mjs';
export default { id: 'form-proportion', applies: d => !!d.brief && Array.isArray(d.brief.form) && d.brief.form.length > 0, run(d, ctx) {
  const fault = briefFault(d.brief); if (fault) return { score: 0, evidence: { fault }, fix: 'repair the brief; see brief-contract.md section 2' };
  const v = measureProportion(d, ctx.params), finite = Number.isFinite(v.rise_over_span) && Number.isFinite(v.height_over_length);
  const invalid = (d.brief.openings ?? []).filter(o => o.side !== 'top' && v.opening_wall_share[o.id] === null).length;
  const round = x => Number.isFinite(x) ? +x.toFixed(4) : null;
  // At most eight openings; indexed shares keep the 600-byte row contract even with maximum-length opening ids.
  return { score: finite && !invalid ? 1 : 0, evidence: { calibrated: false, rise_over_span: round(v.rise_over_span), height_over_length: round(v.height_over_length),
    opening_wall_share: (d.brief.openings ?? []).map((o, index) => ({ index, share: round(v.opening_wall_share[o.id]) })) },
    fix: finite && !invalid ? '' : 'give the skin nonzero plan extents and a wall silhouette on each asked door or window side' };
} };
