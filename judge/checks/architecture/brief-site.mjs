// brief-site (critical, fs-judge38): the building on its site, brief-contract.md M1 (no skin point below the floor), M6 (the plan
// extents in the compass frame inside the site, either way round under long_axis any), M7 (the highest skin point under
// height_max_m) and M8 (the building's axis against brief.axis). Each part scores 1 within `full_m` and 0 from `zero_m` over, linear
// between; the below-ground part and the axis are 1 or 0. The row is the lowest part. Applies to every document with a brief.
import { ramp } from '../../lib/api.mjs';
import { briefFault, measureBrief } from '../../lib/brief.mjs';
export default { id: 'brief-site', applies: d => !!d.brief, run(d, ctx) {
  const fault = briefFault(d.brief); if (fault) return { score: 0, evidence: { fault }, fix: `repair the brief (${fault}); see brief-contract.md section 2` };
  const p = ctx.params, b = d.brief, J = measureBrief(d), parts = [];
  parts.push({ name: 'below floor', score: Number(J.z_min_m >= -p.below_ground_m), note: `the skin reaches ${J.z_min_m.toFixed(3)} m, below the floor at 0: lift it` });
  if (J.site_overrun_m !== null) parts.push({ name: 'site', score: ramp(J.site_overrun_m, p.zero_m, p.full_m), note: `the plan (${J.plan_m.ew.toFixed(2)} m east-west by ${J.plan_m.ns.toFixed(2)} m north-south) overruns the ${b.site.size_m.join(' x ')} m site by ${J.site_overrun_m.toFixed(3)} m${b.site.long_axis && b.site.long_axis !== 'any' ? ` (long side ${b.site.long_axis})` : ''}: shrink or turn it` });
  if (b.height_max_m !== undefined) parts.push({ name: 'height', score: ramp(J.height_m - b.height_max_m, p.zero_m, p.full_m), note: `the skin rises to ${J.height_m.toFixed(3)} m against ${b.height_max_m} m allowed: lower it` });
  if (b.axis !== undefined) parts.push({ name: 'axis', score: Number(J.axis === b.axis), note: `the longer plan side runs ${J.axis === 'none' ? 'neither way' : J.axis} against ${b.axis} asked: turn or stretch it` });
  const low = parts.filter(x => x.score < 1).sort((a, c) => a.score - c.score);
  return { score: Math.min(...parts.map(x => x.score)), evidence: { failed: low.map(x => x.name), plan_m: { ew: +J.plan_m.ew.toFixed(3), ns: +J.plan_m.ns.toFixed(3) }, height_m: +J.height_m.toFixed(3), axis: J.axis, site_overrun_m: J.site_overrun_m === null ? null : +J.site_overrun_m.toFixed(3), north_deg: J.north_deg },
    fix: low.length ? low[0].note.slice(0, 240) : '' };
} };
