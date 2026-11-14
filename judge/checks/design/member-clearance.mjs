// Section support width in the separating direction: CHS D/2; skin members
// have depth normal to the skin and width across it, both transverse to their
// tangent. Unknown roll retains the conservative half-diagonal. A shared joint
// exempts only the neighbourhood of radius ra+rb+node_tol around its position.
// Segments are split at that sphere, so an endpoint joint cannot hide a later
// clash along the same straight segment. The 96-chord curve sampling is unchanged.
import { label } from '../../lib/api.mjs';
import { add, sub, mul, dot, cross, len, dist, memberGeom, pointLineDist, profileSegments, surfaceDist } from '../../lib/geom.mjs';
import { segSeg } from '../../lib/frame.mjs';
import { boundsOf, boxIndex } from '../../lib/spatial.mjs';
import { closestPatch } from '../../lib/patch-search.mjs';
import { patchPoint } from '../../lib/patch.mjs';
const unit=v=>len(v)>1e-12?mul(v,1/len(v)):null;
function normal(surface,p,segments,tol) {
  if(!surface)return null;
  if(surface.kind==='patch'||surface.kind==='formfind') {
    const h=closestPatch(surface,p);if(h.d>tol)return null;const point=(u,v)=>patchPoint(surface,Math.max(0,Math.min(1,u)),Math.max(0,Math.min(1,v)));
    return unit(cross(sub(point(h.u+1e-5,h.v),point(h.u-1e-5,h.v)),sub(point(h.u,h.v+1e-5),point(h.u,h.v-1e-5))));
  }
  const hit=surfaceDist(surface,p,segments),g=hit.seg;if(!g||hit.dist>tol)return null;
  const r=surface.kind==='revolve'?Math.hypot(p[0],p[1]):p[0];
  const nx=g.type==='arc'?r-g.c[0]:g.a[1]-g.b[1],nz=g.type==='arc'?p[2]-g.c[1]:g.b[0]-g.a[0];
  return unit(surface.kind==='revolve'?[nx*p[0]/r,nx*p[1]/r,nz]:[nx,0,nz]);
}
function width(row,segment,at,n,surface,profile,tol) {
  const t=unit(sub(segment.b,segment.a));if(!t)return row.radius;
  if(row.section.family==='CHS')return row.radius*Math.sqrt(Math.max(0,1-dot(n,t)**2));
  const skin=['rib','rafter','purlin','ring'].includes(row.member.role)?normal(surface,at,profile,tol):null;
  const depth=skin&&unit(sub(skin,mul(t,dot(skin,t)))),across=depth&&unit(cross(t,depth));
  if(!depth||!across)return row.radius*Math.sqrt(Math.max(0,1-dot(n,t)**2));
  return (Math.abs(dot(n,depth))*row.section.d_mm+Math.abs(dot(n,across))*(row.section.b_mm??row.section.bf_mm))/2000;
}
function splitOutside(segment,joints,radius) {
  const delta=sub(segment.b,segment.a),aa=dot(delta,delta),cuts=[0,1];if(!aa)return [];
  for(const q of joints) {const v=sub(segment.a,q),b=dot(v,delta),c=dot(v,v)-radius*radius,det=b*b-aa*c;if(det>0)for(const f of [(-b-Math.sqrt(det))/aa,(-b+Math.sqrt(det))/aa])if(f>0&&f<1)cuts.push(f);}
  cuts.sort((a,b)=>a-b);const unique=cuts.filter((t,k)=>!k||t-cuts[k-1]>1e-12);return unique.slice(1).map((t,k)=>({a:add(segment.a,mul(delta,unique[k])),b:add(segment.a,mul(delta,t))}));
}
export default { id:'member-clearance',run(d,ctx) {
  const members=d.frame?.members??[];if(members.length<2)return null;
  const tol=ctx.thresholds.frame.node_tol_m,rows=members.flatMap(member=>{
    const section=ctx.section(member);if(!section)return [];
    const radius=(section.family==='CHS'?section.od_mm:Math.hypot(section.b_mm??section.bf_mm,section.d_mm))/2000;
    const line=memberGeom(member,96).line;return [{id:member.id,member,section,radius,line}];
  });
  let profile;try{if(d.surface&&d.surface.kind!=='patch'&&d.surface.kind!=='formfind')profile=profileSegments(d.surface);}catch{}
  for(const r of rows) {
    Object.assign(r,boundsOf(r.line,r.radius));
    r.segments=r.line.slice(1).map((b,k)=>({a:r.line[k],b,k,...boundsOf([r.line[k],b],r.radius)}));
    r.query=boxIndex(r.segments);
  }
  const memberQuery=boxIndex(rows,1);
  const byId=new Map(rows.map((r,i)=>[r.id,i])),jointRecords=[];
  for(const c of d.connections??[]) {
    if(!Array.isArray(c.at)||c.at.length!==3||!c.at.every(Number.isFinite)||c.members?.length<2)continue;
    const ids=c.members.filter(id=>byId.has(id)&&pointLineDist(c.at,rows[byId.get(id)].line)<=tol);
    if(ids.length)jointRecords.push({at:c.at,ids});
  }
  const jointQuery=boxIndex(jointRecords.map(c=>boundsOf([c.at],tol))),jointByMember=new Map();
  jointRecords.forEach((c,k)=>{for(const id of c.ids){const list=jointByMember.get(id)??[];list.push(k);jointByMember.set(id,list);}});
  let pairs=0,first=null,minimum=Infinity;
  // Stream one member pair at a time. Retaining every overlapping chord pair
  // is quadratic memory on coincident/stressed fixtures, even with a hash.
  for(let i=0;i<rows.length;i++)for(const j of memberQuery(rows[i])) {
    if(j<=i)continue;
    const a=rows[i],b=rows[j],joints=[];
    for(const k of jointByMember.get(a.id)??[]) {const c=jointRecords[k];if(jointQuery(boundsOf([c.at])).some(j=>jointRecords[j].ids.includes(b.id)&&dist(c.at,jointRecords[j].at)<=tol))joints.push(c.at);}
    const radius=a.radius+b.radius+tol;let gap=Infinity;const splitCache=new Map();
    const parts=s=>{if(!splitCache.has(s))splitCache.set(s,joints.length?splitOutside(s,joints,radius):[s]);return splitCache.get(s);};
    pairSearch: for(const sa of a.segments)for(const k of b.query(sa)) {
      const sb=b.segments[k];
      const lower=Math.hypot(...[0,1,2].map(k=>Math.max(sa.lo[k]+a.radius-sb.hi[k]+b.radius,sb.lo[k]+b.radius-sa.hi[k]+a.radius,0)));
      if(lower-a.radius-b.radius>=gap)continue;
      if(joints.some(q=>[sa.a,sa.b,sb.a,sb.b].every(p=>dist(p,q)<radius)))continue;
      const A=parts(sa),B=parts(sb);
      for(const x of A)for(const y of B) {
        if(joints.some(q=>dist(mul(add(x.a,x.b),.5),q)<radius&&dist(mul(add(y.a,y.b),.5),q)<radius))continue;
        const hit=segSeg(x.a,x.b,y.a,y.b),pa=add(x.a,mul(sub(x.b,x.a),hit.s)),pb=add(y.a,mul(sub(y.b,y.a),hit.t));
        const n=hit.d>1e-12?mul(sub(pa,pb),1/hit.d):[0,0,0];
        const required=hit.d>1e-12?width(a,x,pa,n,d.surface,profile,tol)+width(b,y,pb,n,d.surface,profile,tol):a.radius+b.radius;
        gap=Math.min(gap,hit.d-required);
        // No separating width exceeds the sum of circumscribed radii.
        if(gap<=-a.radius-b.radius+1e-12)break pairSearch;
      }
    }
    minimum=Math.min(minimum,gap);if(gap < -1e-6){pairs++;first??=[a.id,b.id];}
  }
  return {score:pairs?0:1,evidence:{pairs,first:first?.map(id=>label(id,80))??null,minimum_gap_m:Number.isFinite(minimum)?minimum:null},fix:pairs?'separate members outside their shared joint by their oriented outside section dimensions':''};
} };
