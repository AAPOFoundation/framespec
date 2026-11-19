// Section support width in the separating direction: CHS D/2; skin members
// have depth normal to the skin and width across it, both transverse to their
// tangent. Unknown roll retains the conservative half-diagonal. A shared joint
// exempts only the neighbourhood of a radius R around its position (below).
// Segments are split at that sphere, so an endpoint joint cannot hide a later
// clash along the same straight segment. The 96-chord curve sampling is unchanged.
//
// fs-judge25: the exempt radius at a joint follows the pair's meeting angle (wave2-plan.md section 2; review s16 finding 3).
// theta is the pair angle (lib/frame.mjs pairAngle: the leaving directions of each member at d0 = ra + rb, ra and rb the
// circumscribed radii of the sections), w the member's oriented outside width at the joint (jointWidth).
//   theta >= 60, or unread (a member shorter than d0 from the joint)   R = ra + rb + tol, today's radius, exactly
//   30 <= theta < 60 and a connection naming both members carries a node record that agrees with the judge
//                                                                       R = (ra + rb) / (2 sin(theta/2)) + tol, the pair zone
//   theta < 60 otherwise (no agreeing record, or theta under frame.node_min_angle_deg)
//                                                                       R = min(ra + rb, wa + wb) + tol
// Derivation of the last line. Outside the sphere the row asks the centrelines to stand wa(n) + wb(n) apart, n the separating
// direction. Two straight members leaving one point at theta, cut at a sphere of radius R, come closest at the two points where
// they leave it (for theta <= 90 the foot of the perpendicular from one onto the other lies inside the sphere), a chord
// 2R sin(theta/2) long whose direction n is at theta/2 to each tangent; there the CHS width is r cos(theta/2), and an SHS on the
// skin, whose depth is the skin normal and n in the skin's tangent plane, gives (b/2) cos(theta/2). So a CHS of diameter D and an
// SHS of side D need the same separation at the same point, and their verdicts can differ only through R. With R = ra + rb + tol
// the SHS's sphere is sqrt(2) times as wide for the same side (0.151 m for two SHS 100 against 0.099 m for two CHS 88.9 in review
// s16's pavilion, where the SHS frame was accepted at 0.927 and the CHS frame failed at the same 41 degree joint). Sizing the
// sphere from the widths across the member in the plane of the two leaving directions (on the skin: across the flats) gives
// both the same R for the same outside width, so an undeclared acute joint is read alike for both and fails as an overlap. For
// a CHS w = r, so R is today's radius and no CHS verdict moves. Where the roll is unknown (no skin normal) w is the least
// half-dimension, the smallest any oriented width can be, so the sphere is never the larger one; the row outside the sphere
// keeps its half-diagonal there, as before. The min() keeps R at or under today's radius in every case.
// Pairs at 60 degrees or more keep today's radius: at the sphere their chord is at least R and the row asks at most
// (wa + wb) cos(theta/2) <= 0.866 (wa + wb) < R, so on straight members either radius gives the same verdict, and keeping
// today's guarantees that no stored verdict moves there. Between 30 and 60 degrees an agreeing record grants the pair zone,
// the distance at which two straight centrelines leaving at theta are ra + rb apart; the formula equals ra + rb + tol at 60.
// The record agrees when angle_deg is within frame.node_angle_tol_deg of the judge's smallest pair angle at the connection,
// that angle is at most 60 + node_angle_tol_deg, and zone_m lies from the judge's largest pair zone less node_zone_tol_m to the
// largest zone any pair angle within the tolerance gives plus node_zone_tol_m; a record outside those bounds (or on a
// connection with no point, one member, or no pair of members through its point) is a false statement and scores the row 0.
// The judge always applies its own zone, never the recorded one. Only a connection that names both members and carries the
// agreeing record widens a pair's radius; a pair joined only through two nearby records is undeclared.
//
// fs-judge27 (review s17 finding 1 and judge gaps). Three readings change.
// 1. Where the pair is read. Until fs-judge27 the angle, the zone's centre and the 60-degree and undeclared branches were read
//    at c.at, which may stand up to node_tol_m off each member; moved along the bisector it opened a 26 degree pair to 30.6 and
//    the zone was granted (and could lift an undeclared SHS pair across 60 degrees to the circumscribed sphere). Every pair is
//    now read at the members' own meeting (lib/frame.mjs meetingPoint: the closest points of the two curves in the stretch
//    within 2 tol that holds c.at; each member's leaving directions from its own point, the sphere centred between them), and
//    c.at only chooses which meeting. Chosen over "false when c.at lies more than e from the meeting": that needs a new
//    tolerance, and it leaves the record-less branches (the sphere's centre, 60 degrees, the undeclared radius) read at a point
//    no record falsifies. On every honest document (225, 67,045 connection pairs) no pair under 61.5 degrees reads differently
//    and no recorded node moves; 3,574 pairs on five revolve fixtures whose c.at stands up to 0.15 mm off read at most 0.0009
//    degrees apart, all near 90.
// 2. What the zone holds (lib/frame.mjs zoneBreak, derivation there): a granted zone holds only while each member, from d0 to R,
//    stays at least node_min_angle_deg from its partner as seen from the meeting; otherwise the pair gets the undeclared radius,
//    the evidence gains zones_broken and the fix names it.
// 3. A node record with a key other than angle_deg and zone_m is false (NODE_KEYS below).
//
// fs-judge29: the fix within the runner's 240 bytes (lib/api.mjs runCheck) for any ids. Until fs-judge29 the fs-judge27 sentence
// for a broken zone had 237 fixed bytes before its three ids, so the c222 cage (first pair E0-3 and x0-0-0:s1, connection-2)
// wrote 261 bytes and the row errored; the other sentences overran with ids of about 30 bytes. Now (fitFix) today's sentence
// is written whenever it fits, so every fix that fitted reads as before, and otherwise a short form whose literal text leaves
// the ids room, the bytes left shared among them shortest first. Worst case, with r1 of an angle at most 5 bytes ("179.9") and
// the 30 degree least node angle, the short forms' literal text is at most:
//   broken zone   "separate members outside their shared joint; the node zone at connection <c> does not hold: <a> and <b> come
//                  within <deg> degrees, under the 30 degree least node angle"                   158 bytes, 82 to 3 ids (>= 27 each)
//   under 30      "...joint; <a> and <b> meet at <deg> degrees at connection <c>, under the 30 degree least node angle"
//                                                                                                125 bytes, 115 to 3 ids (>= 38 each)
//   no record     "...joint; <a> and <b> meet at <deg> degrees at connection <c>, which carries no node record that agrees with
//                  the judge"                                                                    144 bytes, 96 to 3 ids (>= 32 each)
//   false record  today's sentence; its figures are the record's own (any finite double, at most 24 bytes printed, as
//                  -1.2345678901234567e+308), the judge's angle (at most 8, "179.9999") and two zones (6, "0.1234", for any
//                  catalogue section: a zone is under 1.94 (ra + rb) + tol, so ten metres would need ra + rb over 5 m), so
//                  201 bytes with a pair read and 185 without, 39 or more to its one id
// A label written at n bytes is at most n (lib/api.mjs label, n >= 3). A final cut on a character boundary, ending in three dots,
// is the guard for a figure no line above bounds (a threshold changed in thresholds.json, a zone past ten metres).
//
// Exact pruning (speed only; every result is the one the plain search gives). It holds for any exempt radius R per joint: A pair's search keeps its running gap G exactly
// and changes it only by the same min() in the same order, so the original's own skips and its break decide as before.
// It applies only where a width is a pure, finite function: a width never exceeds its circumscribed radius (CHS:
// r*sqrt(x<=1) <= r; otherwise |n.depth|d+|n.across|b <= hypot(d,b)|n| by Cauchy-Schwarz, depth and across orthonormal),
// so every value of a part is >= hit.d-ra-rb and >= (box gap of its chords)-ra-rb, less roundoff, which mu bounds (1e-9 m
// plus 1e-12 of the coordinate and radius magnitudes, thousands of times the few ulps of the arithmetic). Then:
//  (a) a part or chord whose bound is >= G cannot lower G (min(G,v)=G), so its widths are not computed;
//  (b) the pair stops when every remaining part is >= U, U = M (the minimum before this pair) once G < -1e-6, else
//      max(M,-1e-6): the original would end at min(G,w) with w >= U, which gives the same min(M, .) and the same
//      G < -1e-6 as G alone, so `minimum`, `pairs` and `first` are unchanged.
// None of these bounds reads R: the exempt spheres only remove parts from the search (and the joint widths that size them are
// read only for an undeclared acute pair of a non-CHS member), so a larger or smaller R per joint keeps the pruning exact.
// Rows whose width can reach the patch closest-point search (skin, non-CHS, on a patch or form-found surface) are left to
// the plain search, because that search shares a per-point cache with other checks; so are rows whose width could throw.
import { label } from '../../lib/api.mjs';
import { add, sub, mul, dot, cross, len, dist, memberGeom, pointLineDist, profileSegments, surfaceDist } from '../../lib/geom.mjs';
import { meetingPoint, pairAngleAt, pairZone, segSeg, zoneBreak } from '../../lib/frame.mjs';
import { boundsOf, boxIndex } from '../../lib/spatial.mjs';
import { closestPatch } from '../../lib/patch-search.mjs';
import { patchPoint } from '../../lib/patch.mjs';
import { cageClosest, cageSkin } from '../../lib/cage.mjs';
// Whole results of eligible designs, keyed by every input the check reads, written exactly (sign of zero, NaN, Infinity):
// shared between profiles that resolve the same sections. At most 8 entries; cleared when full.
const memo=new Map();
function exactKey(x) {
  if(x===null)return 'n';if(x===undefined)return 'u';
  if(typeof x==='number')return Object.is(x,-0)?'-0':String(x);
  if(typeof x==='string')return JSON.stringify(x);if(typeof x==='boolean')return x?'t':'f';
  if(Array.isArray(x))return '['+x.map(exactKey).join(',')+']';
  if(typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype)return '{'+Object.keys(x).map(k=>JSON.stringify(k)+':'+exactKey(x[k])).join(',')+'}';
  throw Error('no exact key');
}
const SKIN=['rib','rafter','purlin','ring'];
// fs-judge27 (review s17 section 3, judge gaps): a node record states two figures and nothing else. A key beyond them (a
// `coped: true`, a `zone_mm`, an override) is a statement in a fabrication document that no row reads, so the record is false
// as a whole, as one with a figure outside its bounds is. The product writes exactly these two (packages/core/src/model.ts).
const NODE_KEYS=['angle_deg','zone_m'];
const unit=v=>len(v)>1e-12?mul(v,1/len(v)):null;
const normals=new WeakMap();
function normal(surface,p,segments,tol) {
  if(!surface)return null;
  // fs-judge20: on a cage, the exterior normal S_s x S_t of the limit surface at the closest point (lib/cage.mjs cageClosest)
  if(surface.kind==='cage'){let m=normals.get(surface);if(!m)normals.set(surface,m=new Map());const k=p[0]+','+p[1]+','+p[2]+','+tol;if(m.has(k))return m.get(k);
    const h=cageClosest(surface,p);let v=null;if(!(h.d>tol)){const r=cageSkin(surface).pointD(h.f,h.s,h.t);v=unit(cross(r.ss,r.st));}m.set(k,v);return v;}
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
  const skin=SKIN.includes(row.member.role)?normal(surface,at,profile,tol):null;
  const depth=skin&&unit(sub(skin,mul(t,dot(skin,t)))),across=depth&&unit(cross(t,depth));
  if(!depth||!across)return row.radius*Math.sqrt(Math.max(0,1-dot(n,t)**2));
  return (Math.abs(dot(n,depth))*row.section.d_mm+Math.abs(dot(n,across))*(row.section.b_mm??row.section.bf_mm))/2000;
}
// joints: [{ q, R }], each joint with its own exempt radius
function splitOutside(segment,joints) {
  const delta=sub(segment.b,segment.a),aa=dot(delta,delta),cuts=[0,1];if(!aa)return [];
  for(const {q,R} of joints) {const v=sub(segment.a,q),b=dot(v,delta),c=dot(v,v)-R*R,det=b*b-aa*c;if(det>0)for(const f of [(-b-Math.sqrt(det))/aa,(-b+Math.sqrt(det))/aa])if(f>0&&f<1)cuts.push(f);}
  cuts.sort((a,b)=>a-b);const unique=cuts.filter((t,k)=>!k||t-cuts[k-1]>1e-12);return unique.slice(1).map((t,k)=>({a:add(segment.a,mul(delta,unique[k])),b:add(segment.a,mul(delta,t))}));
}
// fs-judge25: the outside width of a member at a joint, across the member in the plane of the two leaving directions u (this
// member) and v (its partner), n = unit(v - (u.v) u). CHS: its radius. A box or I section on the skin: |n.depth| d/2 + |n.across| b/2
// with depth along the skin normal, as width() reads it (on the skin, across the flats). Roll unknown (no skin normal): the least
// half-dimension min(b, d)/2, which no oriented width is under (|n.depth| d + |n.across| b >= min(b, d)(|n.depth| + |n.across|)
// >= min(b, d), n a unit vector in the plane of depth and across), so the exempt region it sizes is never the larger one.
function jointWidth(row,u,v,q,surface,profile,tol) {
  const n=unit(sub(v,mul(u,dot(u,v))));if(!n)return row.radius;
  if(row.section.family==='CHS')return row.radius*Math.sqrt(Math.max(0,1-dot(n,u)**2));
  const skin=SKIN.includes(row.member.role)?normal(surface,q,profile,tol):null;
  const depth=skin&&unit(sub(skin,mul(u,dot(skin,u)))),across=depth&&unit(cross(u,depth));
  if(depth&&across)return (Math.abs(dot(n,depth))*row.section.d_mm+Math.abs(dot(n,across))*(row.section.b_mm??row.section.bf_mm))/2000;
  return Math.min(row.section.d_mm,row.section.b_mm??row.section.bf_mm)/2000;
}
// fs-judge29: every fix text within the runner's 240 bytes (lib/api.mjs runCheck), whatever the ids and figures (header).
// `full` and `short` are lists of literal text and [name, limit] slots, each slot a document id quoted through label(). Today's
// sentence (`full`, every slot at its own limit) is kept whenever it fits; otherwise `short` is written with the bytes its literal
// text leaves shared among its slots, the shortest ids first, so a short id stays whole and the long ones split the rest; a
// final cut on a character boundary is the guard for figures no derivation bounds (it ends in three dots).
const FIX_BYTES=240;
function cutBytes(text,n) {
  if(Buffer.byteLength(text)<=n)return text;
  let head='',b=0;for(const ch of text){const c=Buffer.byteLength(ch);if(b+c>n-3)break;head+=ch;b+=c;}
  return head+'...';
}
function fitFix(full,short=full) {
  const render=(parts,caps)=>parts.map((p,k)=>typeof p==='string'?p:String(label(String(p[0]),caps?caps[k]:p[1]))).join('');
  const today=render(full);if(Buffer.byteLength(today)<=FIX_BYTES)return today;
  const slots=short.map((p,k)=>typeof p==='string'?null:{k,need:Math.min(Buffer.byteLength(String(p[0])),p[1])}).filter(Boolean).sort((x,y)=>x.need-y.need||x.k-y.k);
  let left=FIX_BYTES-short.reduce((s,p)=>s+(typeof p==='string'?Buffer.byteLength(p):0),0);const caps=[];
  slots.forEach((s,i)=>{const cap=Math.max(0,Math.min(s.need,Math.floor(left/(slots.length-i))));caps[s.k]=cap;left-=cap;});
  return cutBytes(render(short,caps),FIX_BYTES);
}
export default { id:'member-clearance',run(d,ctx) {
  const members=d.frame?.members??[];if(members.length<2)return null;
  const tol=ctx.thresholds.frame.node_tol_m,F=ctx.thresholds.frame,node={min:F.node_min_angle_deg,angle:F.node_angle_tol_deg,zone:F.node_zone_tol_m},rows=members.flatMap(member=>{
    const section=ctx.section(member);if(!section)return [];
    const radius=(section.family==='CHS'?section.od_mm:Math.hypot(section.b_mm??section.bf_mm,section.d_mm))/2000;
    const line=memberGeom(member,96).line;return [{id:member.id,member,section,radius,line}];
  });
  let profile;try{if(d.surface&&d.surface.kind!=='patch'&&d.surface.kind!=='formfind')profile=profileSegments(d.surface);}catch{}
  // A pure width: CHS, or not a skin role, or no surface, or an extrude or revolve whose profile reads; radius in [0, 1e9] m.
  const scaleOf=line=>line.reduce((m,p)=>Math.max(m,Math.abs(p[0]),Math.abs(p[1]),Math.abs(p[2])),0);
  for(const r of rows){r.scale=scaleOf(r.line);r.pure=r.radius>=0&&r.radius<=1e9&&r.scale<=1e9&&(r.section.family==='CHS'||!SKIN.includes(r.member.role)||!d.surface
    ||((d.surface.kind==='extrude'||d.surface.kind==='revolve')&&profile!==undefined));}
  let key=null;
  if(rows.every(r=>r.pure))try{key=exactKey([tol,node.min,node.angle,node.zone,members,members.map(m=>ctx.section(m)??null),d.connections,d.surface]);}catch{key=null;}
  if(key!==null&&memo.has(key))return structuredClone(memo.get(key));
  const result=search(d,rows,tol,profile,node);
  if(key!==null){if(memo.size>=8)memo.clear();memo.set(key,structuredClone(result));}
  return result;
} };
// Unpadded box gap of two radius-padded boxes, as the chord bound below writes it.
const gapOf=(A,ra,B,rb)=>Math.hypot(...[0,1,2].map(k=>Math.max(A.lo[k]+ra-B.hi[k]+rb,B.lo[k]+rb-A.hi[k]+ra,0)));
function search(d,rows,tol,profile,node) {
  for(const r of rows) {
    Object.assign(r,boundsOf(r.line,r.radius));
    r.segments=r.line.slice(1).map((b,k)=>({a:r.line[k],b,k,...boundsOf([r.line[k],b],r.radius)}));
    r.query=boxIndex(r.segments);
    // suffix[i]: the box of segments i.. (for the bound on every part still to come)
    r.suffix=[];for(let k=r.segments.length-1;k>=0;k--){const s=r.segments[k],n=r.suffix[k+1];r.suffix[k]=n?{lo:s.lo.map((x,q)=>Math.min(x,n.lo[q])),hi:s.hi.map((x,q)=>Math.max(x,n.hi[q]))}:s;}
  }
  const memberQuery=boxIndex(rows,1);
  const byId=new Map(rows.map((r,i)=>[r.id,i])),jointRecords=[],loose=[];   // loose: a node record on a connection with no point or one member
  for(const c of d.connections??[]) {
    if(!Array.isArray(c.at)||c.at.length!==3||!c.at.every(Number.isFinite)||c.members?.length<2){if(c.node!==undefined)loose.push(c);continue;}
    const ids=c.members.filter(id=>byId.has(id)&&pointLineDist(c.at,rows[byId.get(id)].line)<=tol);
    if(ids.length||c.node!==undefined)jointRecords.push({at:c.at,ids,id:c.id,node:c.node});
  }
  // fs-judge25: each connection's pairs as the judge reads them (pair angle and zone, wave2-plan.md section 2), and its node record
  // checked against them. The record agrees when angle_deg is within node.angle of the smallest pair angle, that angle is at most
  // 60 + node.angle, and zone_m lies from the largest pair zone less node.zone to the largest zone any pair angle within node.angle
  // gives (the zone falls as the angle rises, so that is the zone at max(angle - node.angle, node.min)) plus node.zone.
  // fs-judge27 (review s17 finding 1): every pair is read at its own meeting (lib/frame.mjs meetingPoint), never at the
  // connection's point, which only chooses the meeting; memoised per joint record and unordered pair.
  const meets=new Map(),meet=(k,A,B)=>{const flip=B.id<A.id,[P,Q]=flip?[B,A]:[A,B],key=k+'|'+P.id+'|'+Q.id;let v=meets.get(key);
    if(!v){const mp=meetingPoint(P.line,Q.line,jointRecords[k].at,tol);v={m:mp.m,p:pairAngleAt(P.line,Q.line,mp,P.radius+Q.radius)};meets.set(key,v);}
    return {m:v.m,p:v.p&&(flip?{deg:v.p.deg,u:v.p.v,v:v.p.u}:v.p)};};
  let smallest=null,largestZone=null,falseNode=null,falseNodes=loose.length;
  if(loose.length)falseNode={id:loose[0].id,angle:loose[0].node?.angle_deg,zone:loose[0].node?.zone_m,deg:null};
  for(const [k,c] of jointRecords.entries()) {
    let deg=null,zone=null,upper=null;
    for(let x=0;x<c.ids.length;x++)for(let y=x+1;y<c.ids.length;y++) {
      const A=rows[byId.get(c.ids[x])],B=rows[byId.get(c.ids[y])],p=meet(k,A,B).p,t=p?p.deg:null;
      const lo=t===null?null:Math.max(t-node.angle,node.min),z=pairZone(A.radius,B.radius,t,tol,node.min),zu=t!==null&&lo<=t+node.angle?pairZone(A.radius,B.radius,lo,tol,node.min):z;
      if(t!==null&&(deg===null||t<deg))deg=t;zone=Math.max(zone??-Infinity,z);upper=Math.max(upper??-Infinity,zu);
    }
    if(deg!==null&&(smallest===null||deg<smallest))smallest=deg;
    if(c.node===undefined)continue;
    const r=c.node,ok=r!==null&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).every(k=>NODE_KEYS.includes(k))&&Number.isFinite(r.angle_deg)&&Number.isFinite(r.zone_m)&&deg!==null
      &&Math.abs(r.angle_deg-deg)<=node.angle&&deg<=60+node.angle&&r.zone_m>=zone-node.zone&&r.zone_m<=upper+node.zone;
    c.valid=ok;
    if(!ok){falseNodes++;falseNode??={id:c.id,angle:r?.angle_deg,zone:r?.zone_m,deg,lo:zone,hi:upper};}
  }
  // A record covers a pair when it names both and their meeting read from it is the joint's own meeting (within tol).
  const covered=(A,B,q)=>jointRecords.some((r,k)=>r.valid&&r.ids.includes(A.id)&&r.ids.includes(B.id)&&dist(meet(k,A,B).m,q)<=tol);
  const jointQuery=boxIndex(jointRecords.map(c=>boundsOf([c.at],tol))),jointByMember=new Map();
  jointRecords.forEach((c,k)=>{for(const id of c.ids){const list=jointByMember.get(id)??[];list.push(k);jointByMember.set(id,list);}});
  let pairs=0,first=null,firstAcute=null,minimum=Infinity,turned=0,turn=null;   // turned: zones that do not hold (lib/frame.mjs zoneBreak)
  // Stream one member pair at a time. Retaining every overlapping chord pair
  // is quadratic memory on coincident/stressed fixtures, even with a hash.
  for(let i=0;i<rows.length;i++)for(const j of memberQuery(rows[i])) {
    if(j<=i)continue;
    const a=rows[i],b=rows[j],joints=[];
    let acute=null;
    for(const k of jointByMember.get(a.id)??[]) {const c=jointRecords[k];if(jointQuery(boundsOf([c.at])).some(j=>jointRecords[j].ids.includes(b.id)&&dist(c.at,jointRecords[j].at)<=tol)) {
      // fs-judge25: the exempt radius at this joint by the pair angle (header)
      const {m:q,p}=meet(k,a,b);let R=a.radius+b.radius+tol;
      if(p&&p.deg<60) {
        const Z=p.deg>=node.min-1e-9&&covered(a,b,q)?pairZone(a.radius,b.radius,p.deg,tol,node.min):null,broke=Z===null?null:zoneBreak(a.line,b.line,q,a.radius+b.radius,Z,node.min);
        if(broke){turned++;turn??={id:c.id,deg:broke.deg,pair:[a.id,b.id]};}
        if(Z!==null&&!broke){R=Z;largestZone=Math.max(largestZone??0,R);}
        else{R=Math.min(a.radius+b.radius,jointWidth(a,p.u,p.v,q,d.surface,profile,tol)+jointWidth(b,p.v,p.u,q,d.surface,profile,tol))+tol;if(!acute||p.deg<acute.deg)acute={deg:p.deg,id:c.id};}
      }
      joints.push({q,R});
    }}
    let gap=Infinity;const splitCache=new Map();
    const parts=s=>{if(!splitCache.has(s))splitCache.set(s,joints.length?splitOutside(s,joints):[s]);return splitCache.get(s);};
    const exact=a.pure&&b.pure,mu=1e-9+1e-12*(a.scale+b.scale+a.radius+b.radius),floor=a.radius+b.radius+mu;
    const bar=()=>gap< -1e-6?minimum:Math.max(minimum,-1e-6);let rest=-Infinity;
    pairSearch: for(let ia=0;ia<a.segments.length;ia++) {
      const sa=a.segments[ia];
      if(exact) {rest=gapOf(a.suffix[ia],a.radius,b,b.radius)-floor;if(rest>=bar())break pairSearch;if(gapOf(sa,a.radius,b,b.radius)-floor>=gap)continue;}
      for(const k of b.query(sa)) {
        const sb=b.segments[k];
        const lower=Math.hypot(...[0,1,2].map(k=>Math.max(sa.lo[k]+a.radius-sb.hi[k]+b.radius,sb.lo[k]+b.radius-sa.hi[k]+a.radius,0)));
        if(lower-a.radius-b.radius>=gap)continue;
        if(joints.some(({q,R})=>[sa.a,sa.b,sb.a,sb.b].every(p=>dist(p,q)<R)))continue;
        const A=parts(sa),B=parts(sb);
        for(const x of A)for(const y of B) {
          if(joints.some(({q,R})=>dist(mul(add(x.a,x.b),.5),q)<R&&dist(mul(add(y.a,y.b),.5),q)<R))continue;
          const hit=segSeg(x.a,x.b,y.a,y.b);
          if(exact&&hit.d-floor>=gap)continue;
          const pa=add(x.a,mul(sub(x.b,x.a),hit.s)),pb=add(y.a,mul(sub(y.b,y.a),hit.t));
          const n=hit.d>1e-12?mul(sub(pa,pb),1/hit.d):[0,0,0];
          const required=hit.d>1e-12?width(a,x,pa,n,d.surface,profile,tol)+width(b,y,pb,n,d.surface,profile,tol):a.radius+b.radius;
          gap=Math.min(gap,hit.d-required);
          // No separating width exceeds the sum of circumscribed radii.
          if(gap<=-a.radius-b.radius+1e-12)break pairSearch;
          if(exact&&rest>=bar())break pairSearch;
        }
      }
    }
    minimum=Math.min(minimum,gap);if(gap < -1e-6){pairs++;if(!first){first=[a.id,b.id];firstAcute=acute;}}
  }
  const r1=x=>x===null?null:Math.round(x*10)/10,nodes=(d.connections??[]).filter(c=>c?.node!==undefined).length;
  const evidence={pairs,first:first?.map(id=>label(id,80))??null,minimum_gap_m:Number.isFinite(minimum)?minimum:null,nodes,false_nodes:falseNodes,smallest_angle_deg:r1(smallest),largest_zone_m:largestZone,...(turned?{zones_broken:turned}:{})};
  if(falseNode){const f=falseNode,n=x=>Number.isFinite(x)?+x.toFixed(4):'none',at=`records a node at ${n(f.angle)} degrees with a zone of ${n(f.zone)} m; the judge reads ${f.deg===null?'no pair of its members through it':`${n(f.deg)} degrees and a zone of ${n(f.lo)} to ${n(f.hi)} m`}: correct or remove the record`;
    return {score:0,evidence,fix:fitFix(['connection ',[f.id,80],' '+at])};}
  if(!pairs)return {score:1,evidence,fix:''};
  // fs-judge29: today's sentence while it fits 240 bytes, else the short form (header). Slots are [id, today's label limit].
  const P='separate members outside their shared joint',P0=P+' by their oriented outside section dimensions',deg=x=>r1(x),least=`under the ${node.min} degree least node angle`;
  if(turn&&firstAcute?.id===turn.id){const [a,b]=turn.pair,c=String(turn.id);
    return {score:0,evidence,fix:fitFix([P0+'; ',[a,60],' and ',[b,60],` come within ${deg(turn.deg)} degrees of each other inside the node zone at connection `,[c,80],`, ${least}, so the zone does not apply`],
      [P+'; the node zone at connection ',[c,80],' does not hold: ',[a,60],' and ',[b,60],` come within ${deg(turn.deg)} degrees, ${least}`])};}
  if(!firstAcute)return {score:0,evidence,fix:P0};
  const said=`, ${firstAcute.deg<node.min?least:'which carries no node record that agrees with the judge'}`,tail=[[first[0],80],' and ',[first[1],80],` meet at ${deg(firstAcute.deg)} degrees at connection `,[String(firstAcute.id),80],said];
  return {score:0,evidence,fix:fitFix([P0+'; ',...tail],[P+'; ',...tail])};
}
