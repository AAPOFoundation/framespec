// CHS half-width is D/2 in every transverse direction. No section roll is
// recorded for SHS/RHS: use the circumscribed half-diagonal sqrt(b²+d²)/2,
// the maximum directional support radius over all possible rolls. This is a
// conservative envelope, not an assumed orientation. Listed connections are
// The envelope is projected onto the separating direction transverse to each
// member, so end-to-end axial gaps have zero cross-section depth. Connections are
// exempt only when their point actually lies on both centrelines.
import { label } from '../../lib/api.mjs';
import { add, sub, mul, dot, len, dist, memberGeom, pointLineDist } from '../../lib/geom.mjs';
import { segSeg } from '../../lib/frame.mjs';
export default { id: 'member-clearance', run(d, ctx) {
  const members = d.frame?.members ?? []; if (members.length < 2) return null;
  const rows = members.flatMap(m => { const s=ctx.section(m); if (!s) return []; const radius=(s.family==='CHS'?s.od_mm:Math.hypot(s.b_mm ?? s.bf_mm, s.d_mm))/2000;
    const line=memberGeom(m,96).line, segments=line.slice(1).map((p,k)=>({a:line[k],b:p,lo:[0,1,2].map(j=>Math.min(line[k][j],p[j])),hi:[0,1,2].map(j=>Math.max(line[k][j],p[j]))})); return [{id:m.id,line,segments,radius,lo:[0,1,2].map(k=>Math.min(...line.map(p=>p[k]))-radius),hi:[0,1,2].map(k=>Math.max(...line.map(p=>p[k]))+radius)}]; });
  let pairs=0, first=null, minimum=Infinity;
  for(let i=0;i<rows.length;i++) for(let j=i+1;j<rows.length;j++) {
    const a=rows[i],b=rows[j]; if(a.lo.some((x,k)=>x>b.hi[k] || b.lo[k]>a.hi[k])) continue;
    // Several pairwise connection records at one node form one connected joint.
    const list=(d.connections??[]).filter(c=>Array.isArray(c.at)&&c.members?.length>=2);
    if(list.some(c=>c.members.includes(a.id)&&pointLineDist(c.at,a.line)<=ctx.thresholds.frame.node_tol_m&&list.some(e=>e.members.includes(b.id)&&dist(c.at,e.at)<=ctx.thresholds.frame.node_tol_m&&pointLineDist(e.at,b.line)<=ctx.thresholds.frame.node_tol_m))) continue;
    let nearest=Infinity, required=0;
    for(const x of a.segments) { for(const y of b.segments) {
      const lower=Math.hypot(...[0,1,2].map(k=>Math.max(x.lo[k]-y.hi[k],y.lo[k]-x.hi[k],0)));
      if(lower>=Math.min(nearest,a.radius+b.radius)) continue;
      const hit=segSeg(x.a,x.b,y.a,y.b);
      if(hit.d<nearest){nearest=hit.d;const ax=sub(x.b,x.a),by=sub(y.b,y.a),delta=sub(add(x.a,mul(ax,hit.s)),add(y.a,mul(by,hit.t))),n=nearest?mul(delta,1/nearest):[0,0,0];
        const transverse=t=>Math.sqrt(Math.max(0,1-(dot(n,t)/len(t))**2));required=a.radius*transverse(ax)+b.radius*transverse(by); }
      if(nearest<1e-12) break;
    } if(nearest<1e-12) break; }
    const gap=nearest-required; minimum=Math.min(minimum,gap); if(gap < -1e-6) {pairs++; first??=[a.id,b.id];}
  }
  return {score:pairs?0:1,evidence:{pairs,first:first?.map(id=>label(id,80))??null,minimum_gap_m:Number.isFinite(minimum)?minimum:null},fix:pairs?'separate unconnected members by their outside section dimensions or provide the actual connection':''};
} };
