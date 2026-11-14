// Every member reaches a support through members it touches. Two members touch when an end of one lies within the node
// tolerance of the other's curve. This is connectivity only; it says nothing about strength or stability.
import { label } from '../../lib/api.mjs';
import { memberGeom, pointLineDist, dist } from '../../lib/geom.mjs';
import {boundsOf,boxIndex,segmentRecords} from '../../lib/spatial.mjs';
export default { id: 'load-path', run(d, ctx) {
  const members = d.frame?.members ?? [], supports = d.frame?.supports ?? [], tol = ctx.params.node_tol_m;
  if (!members.length) return { score: 0, evidence: { members: 0 }, fix: 'add frame members with frame_set' };
  const g = members.map(m => { const line = memberGeom(m, 48).line; return { id: m.id, ends: [m.start, m.end], line }; });
  const records=segmentRecords(g.map(x=>x.line),tol),query=boxIndex(records),links=g.map(()=>new Set());
  for(let i=0;i<g.length;i++)for(const p of g[i].ends)for(const k of query(boundsOf([p]))) {const j=records[k].member;if(i!==j){links[i].add(j);links[j].add(i);}}
  const touches = (a, b) => a.ends.some(p => pointLineDist(p, b.line) <= tol) || b.ends.some(p => pointLineDist(p, a.line) <= tol);
  const reached = g.map(m => m.ends.some(p => supports.some(s => dist(p, s.at) <= tol))), queue = reached.flatMap((r, i) => (r ? [i] : []));
  while (queue.length) { const i = queue.pop(); for (const j of links[i]) if (!reached[j] && touches(g[i], g[j])) { reached[j] = true; queue.push(j); } }
  const loose = g.filter((_, i) => !reached[i]);
  const mix = ctx.thresholds.aggregation;   // one loose member caps the score, as one bad item does in blend()
  return { score: mix.mean * (1 - loose.length / g.length) + mix.min * (loose.length ? 0 : 1), evidence: { members: g.length, supports: supports.length, unsupported: loose.length, first: label(loose[0]?.id ?? null, 80) },
    fix: loose.length ? `${label(loose[0].id)} and ${loose.length - 1} more reach no support; connect them to the frame or add supports at the feet` : '' };
} };
