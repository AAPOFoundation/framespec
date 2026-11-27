/** Preliminary 3D Euler–Bernoulli bolted-frame reading, N/mm units.
 * Port of measure-e/frame.mjs (0.4 m mesh): pinned translations at feet,
 * translations tied at crossings, rotations continuous only along each line.
 * Only straight-line torsion coordinates are gauged. No extra null modes qualify.
 * No I/O, clocks, dependencies, penalty springs or rigid-joint fallback.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { memberGeom, panelCorners, sub, add, mul, dot, cross, len, dist } from './geom.mjs';
import { frameModel, memberContacts, project } from './frame.mjs';
import { beams, frameOpts, roofLoad } from './prelim.mjs';
export const WHOLE_FRAME_MAX_WORK = 14_000_000;
const withinBound = ({N,B}) => N > 0 && N * B <= WHOLE_FRAME_MAX_WORK;
export const CONNECTED_CROSSINGS = 'Acceptance relies on connected crossings (bolted crossing joints as modelled).';
const scope = new AsyncLocalStorage();
export const withWholeFrameCache = run => scope.getStore() ? run() : scope.run(new Map(), run);
const documents = new WeakMap(), readings = new Map();
function cacheEntry(d,ctx) {
  // Include physical properties and every comparison input, not a caller-supplied hash.
  const key=JSON.stringify([d.surface,d.frame,d.panels,d.loads,ctx.thresholds.frame,
    [...new Set((d.frame?.members??[]).map(m=>JSON.stringify(ctx.section(m))))],
    roofLoad(d,ctx),ctx.lim('steel.e_mpa'),ctx.lim('prelim.deflection_span_ratio'),ctx.lim('prelim.capacity_factor')]);
  let cache=scope.getStore();if(!cache){cache=documents.get(d);if(!cache)documents.set(d,cache=new Map());}
  if(!cache.has(key))cache.set(key,readings.has(key)?{...readings.get(key)}:{key});return cache.get(key);
}
function required(d,ctx) {
  // Without panel tributaries the mesh has only self-weight, whereas the beam
  // reading includes roof load. That is not a second reading of the same loads.
  if(!d.panels?.items?.length)return false;
  const E=ctx.lim('steel.e_mpa'),ratio=ctx.lim('prelim.deflection_span_ratio'),factor=ctx.lim('prelim.capacity_factor');
  return beams(d,ctx).some(b=>{const L=b.length*1000;
    const delta=b.arch?b.deflection:b.kind==='span'?5*b.w*L**4/(384*E*b.ix):b.w*L**4/(8*E*b.ix);
    const allowed=b.arch?b.allowed:(b.kind==='span'?L:2*L)/ratio;
    const stress=b.arch?b.stress:b.w*L*L/(b.kind==='span'?8:2)/b.zx;
    return delta>allowed||stress>factor*b.fy;
  });
}
function prepared(d,ctx) {
  const entry=cacheEntry(d,ctx);if('size' in entry)return entry;
  entry.size=null;
  try {
    if(!required(d,ctx))return entry;
    const m=mesh(d,ctx),size=layout(m.nodes,m.els,m.fixed,m.lineInfo);
    entry.size={dofs:size.N,band:size.B};
    if(withinBound(size)){entry.mesh=m;entry.layout=size;}
  } catch { /* Missing geometry/sections or supports leave the beam reading in force. */ }
  return entry;
}
/** Exact free-DOF and band count; prepares once, never factors a matrix. */
export const wholeFrameWork = (d,ctx) => prepared(d,ctx).size;
function reading(d,ctx) {
  const entry=prepared(d,ctx);if('result' in entry)return entry.result;
  entry.result=null;if(!entry.mesh)return null;
  try {
    const m=entry.mesh;loadMesh(d,ctx,m);
    const foot=m.fixed.map(f=>m.nodes[f.node]),a=foot[0];
    if(foot.length<2)return null;
    const b=foot.reduce((b,p)=>dist(a,p)>dist(a,b)?p:b,a),axis=unit(sub(b,a));
    const deviation=Math.max(...foot.map(p=>len(cross(sub(p,a),axis))));
    let moment=[0,0,0];m.nodes.forEach((p,i)=>{moment=add(moment,cross(sub(p,a),m.loads[i]));});
    if(deviation<1e-7&&Math.abs(dot(moment,axis))>1e-3)return null;
    const r=solve(m,entry.layout,ctx.lim('steel.e_mpa'));
    if(!Number.isFinite(r.stats.verticalBalance)||r.stats.verticalBalance>1e-5)return null;
    const result=compare(d,ctx,m,r),deflection=result.worst?.whole_ratio,bending=result.bending?.ratio;
    if(Number.isFinite(deflection)&&Number.isFinite(bending))entry.result={deflection,bending};
  } catch { /* A failed factorisation/residual is no reading, never a check error. */ }
  // Keep only the small result after solving; the allowance and both rows share it.
  entry.mesh=null;entry.layout=null;
  readings.set(entry.key,{size:entry.size,result:entry.result});
  while(readings.size>16)readings.delete(readings.keys().next().value);
  return entry.result;
}
/** Candidate checks never call this. Both retained rows share one gated solve. */
export function wholeFrameRows(d,ctx,rows) {
  const ids={'prelim-purlin-deflection':'deflection','prelim-purlin-bending':'bending'};
  const needed=rows.some(r=>r.status==='ok'&&ids[r.id]&&r.evidence.over>0);
  const result=needed?reading(d,ctx):null;
  return rows.map(row=>{
    if(row.status!=='ok'||!ids[row.id])return row;
    const maximum=result?.[ids[row.id]]??null,beam=row.evidence.over===0;
    // R62: footed-over deflection needs the same interim margin in this retained reading.
    const hardRatio=row.id==='prelim-purlin-deflection'&&row.evidence.footed_over>0?ctx.thresholds.checks[row.id].params.footed_hard_ratio:1;
    const passed=!beam&&maximum!==null&&maximum<=hardRatio;
    return {...row,...(passed?{score:1,fix:CONNECTED_CROSSINGS}:{}),evidence:{...row.evidence,
      reading:beam?'beam':passed?'whole-frame':null,whole_frame_maximum_ratio:maximum}};
  });
}
const unit = a => mul(a,1/len(a));
const basis = x => { const y=unit(cross(Math.abs(x[2])>.95?[1,0,0]:[0,0,1],x));return [x,y,cross(x,y)]; };
const identity=[[1,0,0],[0,1,0],[0,0,1]];
const cumOf = p => {const c=[0];for(let i=1;i<p.length;i++)c.push(c.at(-1)+dist(p[i],p[i-1]));return c;};
const at = (p,c,s) => {let k=1;while(k<c.length-1&&c[k]<s)k++;return add(p[k-1],mul(sub(p[k],p[k-1]),(s-c[k-1])/(c[k]-c[k-1])));};
function torsion(s) {
 if(s.family==='CHS')return 2*s.props.ix_mm4;
 if(s.family==='SHS'||s.family==='RHS') { const b=s.b_mm-s.t_mm,h=s.d_mm-s.t_mm;return 2*s.t_mm*b*b*h*h/(b+h); }
 if(s.family==='I')return (2*s.bf_mm*s.tf_mm**3+(s.d_mm-2*s.tf_mm)*s.tw_mm**3)/3;
 throw Error('torsion: unsupported section '+s.family);
}
function element(p,q,s,E,G,ra=identity,rb=identity) {
 const d=mul(sub(q,p),1000),L=len(d),R=basis(unit(d)),k=Array.from({length:12},()=>new Float64Array(12));
 if(L<.1)throw Error('element below 0.1 mm');
 const pair=(i,j,v)=>{k[i][j]+=v;if(i!==j)k[j][i]+=v;};
 const a=E*s.props.area_mm2/L,t=G*torsion(s)/L;
 pair(0,0,a);pair(6,6,a);pair(0,6,-a);pair(3,3,t);pair(9,9,t);pair(3,9,-t);
 for(const [ids,I,sign] of [[[1,5,7,11],s.props.iy_mm4,1],[[2,4,8,10],s.props.ix_mm4,-1]]) {
  const b=12*E*I/L**3,c=sign*6*E*I/L**2,d=4*E*I/L,e=2*E*I/L;
  const v=[[b,c,-b,c],[c,d,-c,e],[-b,-c,b,-c],[c,e,-c,d]];
  for(let i=0;i<4;i++)for(let j=i;j<4;j++)pair(ids[i],ids[j],v[i][j]);
 }
 // T maps physical translations and rotation coordinates into element local dofs.
 const T=Array.from({length:12},()=>new Float64Array(12));
 for(let end=0;end<2;end++)for(let i=0;i<3;i++)for(let j=0;j<3;j++){
  T[end*6+i][end*6+j]=R[i][j]; T[end*6+3+i][end*6+3+j]=dot(R[i],(end?rb:ra)[j]);
 }
 const kg=Array.from({length:12},()=>new Float64Array(12));
 for(let i=0;i<12;i++)for(let j=i;j<12;j++) {let v=0;for(let r=0;r<12;r++)if(T[r][i])for(let c=0;c<12;c++)if(T[c][j])v+=T[r][i]*k[r][c]*T[c][j];kg[i][j]=kg[j][i]=v;}
 return {kg,k,T,L,R};
}
/** Exact DOF elimination, diagonal scaling, symmetric band LDLt; no penalty springs. */
function layout(nodes,els,fixed,lineInfo) {
 const mode='bolted';
 const rot=nodes.map(()=>new Map()),groups=[],adj=nodes.map(()=>new Set());
 for(const e of els) {adj[e.a].add(e.b);adj[e.b].add(e.a);for(const n of [e.a,e.b]) { const tag=mode==='rigid'?'all':e.line;
  if(!rot[n].has(tag)){const g={node:n,line:e.line,basis:mode==='rigid'?identity:(lineInfo[e.line]?.basis??identity),id:groups.length};groups.push(g);rot[n].set(tag,g);}
 }}
 const fixedTrans=new Map(fixed.map(f=>[f.node,new Set(f.dofs??[0,1,2])])),gauges=new Set();
 if(mode==='bolted')for(let li=0;li<lineInfo.length;li++)if(lineInfo[li].straight) {const g=groups.find(x=>x.line===li);if(g)gauges.add(g.id);}
 const order=[],seen=new Set();while(order.length<nodes.length){let first=-1;for(let i=0;i<nodes.length;i++)if(!seen.has(i)&&(first<0||adj[i].size<adj[first].size))first=i;
  const queue=[first];seen.add(first);for(let t=0;t<queue.length;t++){const a=queue[t];order.push(a);for(const b of [...adj[a]].filter(b=>!seen.has(b)).sort((a,b)=>adj[a].size-adj[b].size)){seen.add(b);queue.push(b);}}}
 order.reverse();const trans=nodes.map(()=>[-1,-1,-1]);let N=0;
 for(const n of order){for(let k=0;k<3;k++)if(!fixedTrans.get(n)?.has(k))trans[n][k]=N++;
  for(const g of rot[n].values()){g.dofs=[-1,-1,-1];for(let k=0;k<3;k++)if(!(k===0&&gauges.has(g.id)))g.dofs[k]=N++;}}
 for(const e of els){const tag=mode==='rigid'?'all':e.line,ga=rot[e.a].get(tag),gb=rot[e.b].get(tag);e.dofs=[...trans[e.a],...ga.dofs,...trans[e.b],...gb.dofs];e.bases=[ga.basis,gb.basis];}
 let B=0;for(const e of els){const d=e.dofs.filter(x=>x>=0);B=Math.max(B,Math.max(...d)-Math.min(...d));}
 return {N,B,trans,gauges};
}
function solve(m,size,E) {
 const {nodes,els,loads,fixed}=m,{N,B,trans,gauges}=size;
 if(!withinBound(size))throw Error('whole-frame size bound');
 for(const e of els)e.matrices??=element(nodes[e.a],nodes[e.b],e.section,E,E/(2*(1+.3)),...e.bases);
 const K=new Float64Array(N*(B+1)),F=new Float64Array(N),idx=(i,j)=>i*(B+1)+j-i;
 for(const e of els)for(let i=0;i<12;i++){const a=e.dofs[i];if(a<0)continue;for(let j=i;j<12;j++){const b=e.dofs[j];if(b>=0&&e.matrices.kg[i][j]!==0)K[idx(Math.min(a,b),Math.max(a,b))]+=e.matrices.kg[i][j];}}
 for(let n=0;n<nodes.length;n++)for(let k=0;k<3;k++)if(trans[n][k]>=0)F[trans[n][k]]+=loads[n]?.[k]??0;
 const scale=Float64Array.from({length:N},(_,i)=>1/Math.sqrt(K[idx(i,i)]));if(!scale.every(Number.isFinite))throw Error('unrestrained or disconnected DOF');
 for(let i=0;i<N;i++){F[i]*=scale[i];for(let j=i;j<Math.min(N,i+B+1);j++)K[idx(i,j)]*=scale[i]*scale[j];}
 let minPivot=Infinity;const nullGauges=[],rhsScale=Math.max(1,...F.map(Math.abs));
 for(let i=0;i<N;i++){const D=K[idx(i,i)],end=Math.min(N-1,i+B);minPivot=Math.min(minPivot,D);
  if(!Number.isFinite(D)||D<1e-9)throw Error('nonfinite factorisation or extra null mode');
  for(let j=i+1;j<=end;j++){const v=K[idx(i,j)];if(!v)continue;const f=v/D;F[j]-=f*F[i];for(let k=j;k<=end;k++){const w=K[idx(i,k)];if(w)K[idx(j,k)]-=f*w;}}
 }
 const x=Float64Array.from(F);
 for(let i=N-1;i>=0;i--){let v=x[i];for(let j=i+1;j<Math.min(N,i+B+1);j++)v-=K[idx(i,j)]*x[j];x[i]=v/K[idx(i,i)];}
 for(let i=0;i<N;i++)x[i]*=scale[i];
 if(!x.every(Number.isFinite))throw Error('nonfinite displacement');
 const displacement=nodes.map((_,n)=>trans[n].map(i=>i<0?0:x[i])),residual=new Float64Array(N),reaction=nodes.map(()=>[0,0,0]);
 let maxStress=0,stressMember=null;
 for(const e of els){const u=e.dofs.map(i=>i<0?0:x[i]),{kg,k,T}=e.matrices,ul=T.map(r=>r.reduce((s,v,j)=>s+v*u[j],0)),fl=k.map(r=>r.reduce((s,v,j)=>s+v*ul[j],0));
  const endForces=kg.map(r=>r.reduce((s,v,j)=>s+v*u[j],0));
  for(let i=0;i<12;i++){if(e.dofs[i]>=0)residual[e.dofs[i]]+=endForces[i];if(i%6<3)reaction[i<6?e.a:e.b][i%6]+=endForces[i];}
  const zx=e.section.props.zx_mm3,zy=e.section.props.iy_mm4/((e.section.b_mm??e.section.od_mm??e.section.bf_mm)/2);
  const s=e.section.family==='CHS'?Math.max(Math.hypot(fl[4],fl[5]),Math.hypot(fl[10],fl[11]))/zx:Math.max(Math.abs(fl[4])/zx+Math.abs(fl[5])/zy,Math.abs(fl[10])/zx+Math.abs(fl[11])/zy);
  e.stress_mpa=s;e.axial_mpa=Math.max(Math.abs(fl[0]),Math.abs(fl[6]))/e.section.props.area_mm2;
  if(s>maxStress){maxStress=s;stressMember=e.member;}
 }
 let residualMax=0,loadMax=1;for(let n=0;n<nodes.length;n++)for(let k=0;k<3;k++){const f=loads[n]?.[k]??0;reaction[n][k]-=f;loadMax=Math.max(loadMax,Math.abs(f));if(trans[n][k]>=0)residual[trans[n][k]]-=f;}
 for(let i=0;i<N;i++)residualMax=Math.max(residualMax,Math.abs(residual[i]*scale[i]));
 if(!Number.isFinite(residualMax)||residualMax>1e-5)throw Error(`original equilibrium residual after solve ${residualMax}; minPivot=${minPivot}, nullGauges=${JSON.stringify(nullGauges)}, maxU=${Math.max(...x.map(Math.abs))}`);
 const loadZ=loads.reduce((s,l)=>s+(l?.[2]??0),0),supportZ=fixed.reduce((s,f)=>s+reaction[f.node][2],0);
 return {displacement,reaction,els,nodes,stats:{nodes:nodes.length,elements:els.length,dofs:N,band:B,minPivot,torsionGauges:gauges.size,nullGauges,scaledResidual:residualMax,verticalBalance:Math.abs(loadZ+supportZ)/Math.max(1,Math.abs(loadZ)),load_N:-loadZ,reaction_N:supportZ},maxStress,stressMember};
}
function mesh(d,ctx,{step=.4,geometrySamples=192,loadMode='edges'}={}) {
 const model=frameModel(d,frameOpts(ctx)),byMember=new Map(),lineInfo=model.lines.map((L,li)=>{for(const id of L.ids)byMember.set(id,li);const dv=sub(L.pts.at(-1),L.pts[0]);
  const straight=len(dv)>.001&&L.pts.every(p=>len(cross(sub(p,L.pts[0]),unit(dv)))<1e-7);return {straight,basis:straight?basis(unit(dv)):identity};});
 const nodes=[],grid=new Map(),h=ctx.thresholds.frame.node_tol_m,hash=p=>p.map(x=>Math.round(x/h));
 const nodeOf=p=>{const c=hash(p);for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)for(let e=-1;e<=1;e++)for(const i of grid.get([c[0]+a,c[1]+b,c[2]+e].join(','))??[])if(dist(nodes[i],p)<h)return i;
  const i=nodes.length;nodes.push(p);const k=c.join(',');if(!grid.has(k))grid.set(k,[]);grid.get(k).push(i);return i;};
 const contacts=memberContacts(d,ctx.thresholds.frame.node_tol_m),hits=new Map();
 for(const c of contacts){const n=nodeOf(c.at);for(const id of [c.a,c.b]){if(!hits.has(id))hits.set(id,[]);hits.get(id).push({point:c.at,node:n});}}
 const supports=(d.frame.supports??[]).map(s=>({point:s.at,node:nodeOf(s.at)})),els=[],memberMeshes=new Map();
 for(const m of d.frame.members){const section=ctx.section(m);if(!section)throw Error('unknown section '+m.section);const pts=memberGeom(m,geometrySamples).line,cum=cumOf(pts),L=cum.at(-1);
  const knots=[{s:0,node:nodeOf(pts[0]),priority:1},{s:L,node:nodeOf(pts.at(-1)),priority:1}];
  for(const c of [...(hits.get(m.id)??[]),...supports]){const p=project(pts,cum,c.point);if(p.d<=.012)knots.push({s:p.s,node:c.node,priority:2});}
  if(m.shape==='spline')for(let i=1;i<cum.length-1;i++)knots.push({s:cum[i],node:nodeOf(pts[i]),priority:0});
  knots.sort((a,b)=>a.s-b.s);const keep=[];for(const q of knots){if(keep.length&&q.s-keep.at(-1).s<.002){if(q.priority>keep.at(-1).priority)keep[keep.length-1]=q;}else keep.push(q);}
  const list=[];for(let k=1;k<keep.length;k++){const a=keep[k-1],b=keep[k],n=Math.max(1,Math.ceil((b.s-a.s)/step));if(!list.length)list.push(a);for(let i=1;i<=n;i++){const s=a.s+(b.s-a.s)*i/n;list.push(i===n?b:{s,node:nodeOf(at(pts,cum,s))});}}
  for(let i=1;i<list.length;i++)if(list[i].node!==list[i-1].node)els.push({a:list[i-1].node,b:list[i].node,section,member:m.id,line:byMember.get(m.id)});
  memberMeshes.set(m.id,{pts,cum,list});
 }
 // Drop any orphan anchor (e.g. a contact identified within tolerance on one curve only).
 const used=new Set(els.flatMap(e=>[e.a,e.b])),map=new Map(),compact=[];for(const n of used){map.set(n,compact.length);compact.push(nodes[n]);}
 for(const e of els){e.a=map.get(e.a);e.b=map.get(e.b);}for(const x of memberMeshes.values())for(const p of x.list)p.node=map.get(p.node);
 const fixed=[];for(const s of supports){if(!map.has(s.node))throw Error('support not on mesh');if(!fixed.some(f=>f.node===map.get(s.node)))fixed.push({node:map.get(s.node)});}
 return {nodes:compact,els,fixed,lineInfo,model,memberMeshes};
}
// Load integration is needed only after the exact size gate has admitted the mesh.
function loadMesh(d,ctx,m,step=.4,loadMode='edges') {
 const {nodes:compact,els,model}=m;
 const loads=compact.map(()=>[0,0,0]),kpa=roofLoad(d,ctx);let self_N=0,roof_N=0,area=0,maxLoadDistance=0;
 for(const e of els){const W=dist(compact[e.a],compact[e.b])*e.section.props.mass_kg_m*9.81;loads[e.a][2]-=W/2;loads[e.b][2]-=W/2;self_N+=W;}
 const byLine=new Map();for(const e of els){if(!byLine.has(e.line))byLine.set(e.line,[]);byLine.get(e.line).push(e);}
 // Adjacent panels repeat their corners on several edges. Project each exact
 // point onto the unchanged frame lines once; keep support selection and loads
 // in their original order so sharing does not change the numerical reading.
 const projections=new Map(),onLines=p=>{const key=p.join(',');if(!projections.has(key))projections.set(key,model.lines.map(L=>project(L.pts,L.cum,p)));return projections.get(key);};
 const loadPoint=(p,N,line)=>{let best=null;for(const e of line===undefined?els:byLine.get(line)??[]){const a=compact[e.a],b=compact[e.b],v=sub(b,a),t=Math.max(0,Math.min(1,dot(sub(p,a),v)/dot(v,v))),distance=dist(p,add(a,mul(v,t)));if(!best||distance<best.distance)best={e,t,distance};}
  maxLoadDistance=Math.max(maxLoadDistance,best.distance);loads[best.e.a][2]-=N*(1-best.t);loads[best.e.b][2]-=N*best.t;roof_N+=N;};
 for(const panel of d.panels?.items??[]){
  if(panel.disc){const {radius_m:r,centre:c,sweep_deg=360}=panel.disc,A=Math.PI*r*r*sweep_deg/360;area+=A;
   const choices=model.lines.map((L,li)=>({li,L,error:Math.max(...L.pts.map(p=>Math.abs(Math.hypot(p[0]-c[0],p[1]-c[1])-r)+Math.abs(p[2]-c[2])))})).filter(x=>x.L.closed&&x.error<.06).sort((a,b)=>a.error-b.error);
   if(!choices.length)throw Error('disc perimeter has no supporting closed ring');
   const ring=els.filter(e=>e.line===choices[0].li),lengths=ring.map(e=>dist(compact[e.a],compact[e.b])),total=lengths.reduce((s,v)=>s+v,0);
   ring.forEach((e,i)=>{const W=A*kpa*1000*lengths[i]/total;loads[e.a][2]-=W/2;loads[e.b][2]-=W/2;roof_N+=W;});continue;}
  let p=panelCorners(panel);if(!p||p.length<3){if(panel.disc){const c=panel.disc;throw Error('disc panel needs explicit perimeter: '+JSON.stringify(c));}continue;}
  let A=0;for(let i=1;i<p.length-1;i++)A+=Math.abs(cross(sub(p[i],p[0]),sub(p[i+1],p[0]))[2])/2;area+=A;
  if(loadMode==='corners')for(const c of p)loadPoint(c,A*kpa*1000/p.length);
  else for(let i=0;i<p.length;i++){
   if(loadMode==='edges02'&&i%2!==0)continue;if(loadMode==='edges13'&&i%2!==1)continue;
   const edgeCount=(loadMode==='edges02'||loadMode==='edges13')?p.length/2:p.length;
   const a=p[i],b=p[(i+1)%p.length],ap=onLines(a),bp=onLines(b);let support=null;
   for(let li=0;li<model.lines.length;li++){const L=model.lines[li],u=ap[li],v=bp[li];if(u.d>.06||v.d>.06)continue;
    let ds=v.s-u.s;if(L.closed&&Math.abs(ds)>L.total/2)ds-=Math.sign(ds)*L.total;
    const quality=u.d+v.d;if(!support||quality<support.quality)support={li,L,s:u.s,ds,quality};
   }
   const n=Math.max(2,Math.ceil((support?Math.abs(support.ds):dist(a,b))/step));
   for(let j=0;j<n;j++){let pt;if(support){let ss=support.s+support.ds*(j+.5)/n;if(support.L.closed)ss=(ss+support.L.total)%support.L.total;pt=at(support.L.pts,support.L.cum,ss);}else pt=add(a,mul(sub(b,a),(j+.5)/n));
    loadPoint(pt,A*kpa*1000/(edgeCount*n),support?.li);
   }
  }
 }
 m.loads=loads;m.loadSummary={mode:loadMode,kpa,planArea_m2:area,roof_N,self_N,maxLoadDistance_m:maxLoadDistance};
}
function compare(d,ctx,m,r) {
 const assessment=beams(d,ctx),limit=ctx.lim('prelim.deflection_span_ratio'),E=ctx.lim('steel.e_mpa'),rows=[];
 // Interpolate each comparison endpoint on the actual FE line; use a cyclic coordinate
 // for rings so a full loop does not acquire a zero length denominator.
 for(let li=0;li<m.model.lines.length;li++){const L=m.model.lines[li],samples=[];
  for(const id of L.ids){const x=m.memberMeshes.get(id);for(const q of x.list){const pr=project(L.pts,L.cum,m.nodes[q.node]);samples.push({s:pr.s,u:r.displacement[q.node][2],node:q.node});}}
  samples.sort((a,b)=>a.s-b.s);
  for(const st of L.stretches){const candidates=[];for(const p of samples)for(const turn of L.closed?[0,L.total]:[0])if(p.s+turn>=st.from-.012&&p.s+turn<=st.to+.012)candidates.push({...p,s:p.s+turn});
   if(candidates.length<2)continue;candidates.sort((a,b)=>a.s-b.s);
   const near=s=>candidates.reduce((a,b)=>Math.abs(b.s-s)<Math.abs(a.s-s)?b:a),a=near(st.from),b=near(st.to);let delta=0,absolute=0;
   for(const p of candidates){const chordU=a.u+(b.u-a.u)*(p.s-st.from)/(st.to-st.from);delta=Math.max(delta,Math.abs(p.u-(st.kind==='span'?chordU:(st.free===st.from?b.u:a.u))));absolute=Math.max(absolute,Math.abs(p.u));}
   const judge=assessment.find(x=>x.id===st.id&&Math.abs(x.length-(x.arch?st.chord:st.length))<.02);
   if(!judge)continue;const allowed=judge.arch?judge.allowed:(st.kind==='span'?st.length:2*st.length)*1000/limit;
   const jdelta=judge.arch?judge.deflection:(st.kind==='span'?5/384:1/8)*judge.w*(st.length*1000)**4/(E*judge.ix);
   rows.push({id:st.id,line:li,kind:st.kind,arch:!!judge.arch,span_m:judge.length,allowed_mm:allowed,judge_mm:jdelta,judge_ratio:jdelta/allowed,whole_mm:delta,whole_ratio:delta/allowed,absolute_mm:absolute,ends_mm:[a.u,b.u],landing:judge.landing??0,ends:judge.ends??st.ends.map(e=>e.by)});
  }
 }
 rows.sort((a,b)=>b.whole_ratio-a.whole_ratio);
 let bending=null;for(const e of r.els){const allowed=ctx.lim('prelim.capacity_factor')*e.section.fy_mpa,v={id:e.member,stress_mpa:e.stress_mpa,allowed_mpa:allowed,ratio:e.stress_mpa/allowed,axial_mpa:e.axial_mpa};if(!bending||v.ratio>bending.ratio)bending=v;}
 return {rows,worst:rows[0],bending,maxAbsolute_mm:Math.max(...r.displacement.map(u=>Math.abs(u[2])))};
}
