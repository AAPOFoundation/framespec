// Every member reaches a support through members it touches, and every member end joins something. Two members touch when an
// end of one lies within the node tolerance of the other's curve. This is connectivity only; it says nothing about strength or
// stability.
// fs-judge23: an end joins when it lies within the node tolerance of another member's curve, a support, or a recorded connection
// that names the member and a second member passing through that point (lib/frame.mjs memberEnds). An end that joins nothing (a
// rib trimmed short of its node, a purlin pulled back from the rib it should sit on) leaves a fabricator nothing to detail and
// its load no path, though the member still reaches a support at its other end and may rest on the skin. A member with such an
// end counts as loose, as an unreached member does. The contract names no cantilevered member, so no end is exempt.
// fs-judge26 (review s16 finding 6): a record no longer joins an end; a record bridges one tolerance, which the direct join reads.
import { label } from '../../lib/api.mjs';
import { memberGeom, pointLineDist, dist } from '../../lib/geom.mjs';
import {boundsOf,boxIndex,segmentRecords} from '../../lib/spatial.mjs';
import { memberEnds } from '../../lib/frame.mjs';
const at = p => `[${p.map(x => +x.toFixed(3)).join(', ')}]`;
export default { id: 'load-path', run(d, ctx) {
  const members = d.frame?.members ?? [], supports = d.frame?.supports ?? [], tol = ctx.params.node_tol_m;
  if (!members.length) return { score: 0, evidence: { members: 0 }, fix: 'add frame members with frame_set' };
  const g = members.map(m => { const line = memberGeom(m, 48).line; return { id: m.id, ends: [m.start, m.end], line }; });
  const records=segmentRecords(g.map(x=>x.line),tol),query=boxIndex(records),links=g.map(()=>new Set());
  for(let i=0;i<g.length;i++)for(const p of g[i].ends)for(const k of query(boundsOf([p]))) {const j=records[k].member;if(i!==j){links[i].add(j);links[j].add(i);}}
  const touches = (a, b) => a.ends.some(p => pointLineDist(p, b.line) <= tol) || b.ends.some(p => pointLineDist(p, a.line) <= tol);
  const reached = g.map(m => m.ends.some(p => supports.some(s => dist(p, s.at) <= tol))), queue = reached.flatMap((r, i) => (r ? [i] : []));
  while (queue.length) { const i = queue.pop(); for (const j of links[i]) if (!reached[j] && touches(g[i], g[j])) { reached[j] = true; queue.push(j); } }
  const loose = g.filter((_, i) => !reached[i]), free = memberEnds(d, tol).filter(e => e.free), freeIds = new Set(free.map(e => e.id));
  const bad = g.filter((m, i) => !reached[i] || freeIds.has(m.id)).length;
  const mix = ctx.thresholds.aggregation;   // one loose member caps the score, as one bad item does in blend()
  return { score: mix.mean * (1 - bad / g.length) + mix.min * (bad ? 0 : 1), evidence: { members: g.length, supports: supports.length, unsupported: loose.length, first: label(loose[0]?.id ?? null, 80),
    free_ends: free.length, first_free: free[0] ? `${label(free[0].id, 80)} ${free[0].end}` : null, first_free_at: free[0]?.at ?? null },
    fix: loose.length ? `${label(loose[0].id)} and ${loose.length - 1} more reach no support; connect them to the frame or add supports at the feet`
      : free.length ? `the ${free[0].end} of ${label(free[0].id)} at ${at(free[0].at)} meets no member, support or connection, and ${free.length - 1} more ends; run each member to the member or support it stands on` : '' };
} };
