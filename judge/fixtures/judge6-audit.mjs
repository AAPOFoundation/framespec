// Independent manufactured cases for the stage-6 repairs. This fast audit also
// provides a bounded mutation shard target; the full selftest runs it unchanged.
import { readJson, JUDGE, loadContext, runCheck } from '../lib/api.mjs';
import { join } from 'node:path';
import { closestPatch, boundedPatchHeight } from '../lib/patch-search.mjs';
import { pointPatchDistance, formPatch, netDeviation } from '../lib/formfind.mjs';
import { patchPoint } from '../lib/patch.mjs';
import { deviationOf } from '../lib/surface.mjs';
import { developedBox } from '../lib/developed.mjs';
import { beams } from '../lib/prelim.mjs';
import { selfCrossing, crownOf } from '../lib/skin.mjs';
import { scoreDesign } from '../lib/score.mjs';
import cap from '../checks/design/crown-cap.mjs';
import clearance from '../checks/design/member-clearance.mjs';
import support from '../checks/design/panel-support.mjs';
const doc = name => readJson(join(JUDGE,'fixtures/design/base',name+'.json'));
const near = (a,b,t=1e-7) => Number.isFinite(a) && Math.abs(a-b)<=t;
export async function judge6Audit(target = 'all') {
  const rows=[], ctx=loadContext({data:join(JUDGE,'fixtures/data')});
  const test=async(name,files,fn)=>{if(target!=='all'&&!files.includes(target))return;let ok=false;try{ok=await fn();}catch{} rows.push({name,ok:!!ok});};
  const search=['lib/patch-search.mjs','lib/formfind.mjs'];
  const plane={kind:'patch',control:Array.from({length:6},(_,i)=>Array.from({length:5},(_,j)=>[i,j,0]))};
  await test('projection-flat-unequal-parameter-speed',search,()=>near(pointPatchDistance(plane,[.37,3.21,0],[1,0]),0));
  await test('projection-normal-ten-mm',search,()=>near(pointPatchDistance(plane,[.37,3.21,.01],[1,0]),.01));
  await test('projection-boundary-corner',search,()=>near(pointPatchDistance(plane,[-3,-4,12]),13));
  const skew={kind:'patch',control:Array.from({length:4},(_,i)=>Array.from({length:4},(_,j)=>[i+j,j,2*i]))};
  // Plane normal (-2,2,1), length 3. Offset its interior by 0.3 normal metres.
  await test('projection-skew-normal',search,()=>near(pointPatchDistance(skew,[2.8,1.7,3.1]),.3));
  const collapsed={kind:'patch',control:Array.from({length:4},(_,i)=>Array.from({length:4},()=>[i,0,0]))};
  await test('projection-rank-one',search,()=>near(pointPatchDistance(collapsed,[1.23,3,4]),5));
  const circular=doc('circular-patch').surface;
  await test('rational-circle-sagitta',search,()=>near(pointPatchDistance(circular,[0,.5,0]),5-Math.sqrt(24)));
  await test('rational-circle-peak',search,()=>near(boundedPatchHeight(circular),5-Math.sqrt(24),1e-9));
  const cubic={kind:'patch',control:[0,3,-1,1].map((z,i)=>Array.from({length:4},(_,j)=>[i,j,z]))}, t=(7-Math.sqrt(10))/13;
  // z(t)=9t-21t²+13t³, derivative=9-42t+39t². The lesser root is the global maximum.
  await test('asymmetric-cubic-global-peak',search,()=>near(boundedPatchHeight(cubic),9*t-21*t*t+13*t*t*t,1e-9));
  await test('negative-boundary-peak',search,()=>near(boundedPatchHeight({control:[-5,-4,-3,-2].map((z,i)=>Array.from({length:4},(_,j)=>[i,j,z]))}),-2));
  await test('form-patch-valid-rational',search,()=>formPatch(circular).control[0][0].length===4);
  await test('form-patch-bad-coordinate-count',search,()=>{try{formPatch({control:Array.from({length:4},()=>Array.from({length:4},()=>[0,0,0,1,2]))});return false;}catch{return true;}});
  await test('form-patch-minimum-four-rows',search,()=>{try{formPatch({control:plane.control.slice(0,3)});return false;}catch{return true;}});
  await test('form-patch-valid-three-coordinates',search,()=>formPatch(plane).control[0][0].length===3);
  await test('form-patch-negative-weight',search,()=>{try{formPatch({control:Array.from({length:4},()=>Array.from({length:4},()=>[0,0,0,-1]))});return false;}catch{return true;}});
  await test('net-deviation-is-maximum',search,()=>near(netDeviation(plane,[[1,1,.01],[1,2,.02],[2,1,.03],[2,2,.04]],[1,1]),.04));
  await test('flat-panel-distance',['lib/surface.mjs'],()=>{const d=doc('review-flat-plate-patch');return d.panels.items.every(p=>deviationOf(d.surface,p)===0);});
  await test('double-panel-between-nodes',['lib/surface.mjs'],()=>{const s=circular,p={kind:'double',uv:[0,0,1,1],grid:[[patchPoint(s,0,0),patchPoint(s,0,1)],[patchPoint(s,1,0),patchPoint(s,1,1)]]};return near(deviationOf(s,p),5-Math.sqrt(24));});
  await test('double-panel-flattened',['lib/surface.mjs'],()=>{const d=doc('circular-patch'),p=d.panels.items[0];for(let i=1;i<p.grid.length-1;i++)for(let j=1;j<p.grid[0].length-1;j++)p.grid[i][j][2]=0;return near(deviationOf(d.surface,p),5-Math.sqrt(24));});
  await test('exact-cone-parallel-inset',['lib/developed.mjs'],()=>{const r=developedBox({sector:{inner_radius_m:1.25,outer_radius_m:3.75,angle_deg:18}},.01);return near(r[0],1.161816215456094,1e-12)&&near(r[1],2.5046787978002114,1e-12);});
  await test('cone-consumed',['lib/developed.mjs'],()=>developedBox({sector:{inner_radius_m:1,outer_radius_m:1.1,angle_deg:60}},.2).every(x=>x===0));
  await test('rectangle-joint',['lib/developed.mjs'],()=>developedBox({box:[1,3]},.01).every((x,k)=>near(x,[.99,2.99][k])));
  await test('hidden-loop-control-density',['lib/skin.mjs'],()=>selfCrossing(doc('review-hidden-loop').surface).crossings>0);
  await test('missing-cap-no-area-exemption',['lib/skin.mjs','checks/design/crown-cap.mjs'],async()=>{const d=doc('review-dome-r14');d.panels.items=d.panels.items.filter(p=>!p.disc);return crownOf(d,ctx.thresholds.frame).ring===0&&(await runCheck(cap,d,ctx)).score===0;});
  await test('cap-spherical-allowance',['checks/design/crown-cap.mjs'],async()=>{const r=await runCheck(cap,doc('review-dome-r14'),ctx);return r.score===1&&near(r.evidence.departure_m,.05083900443721667)&&near(r.evidence.allowance_m,.05583900443721667);});
  await test('cap-straight-spire',['checks/design/crown-cap.mjs'],async()=>{const r=await runCheck(cap,doc('review-cone-steep'),ctx);return r.score===0&&near(r.evidence.departure_m,3.6)&&near(r.evidence.allowance_m,.005);});
  await test('cap-pit-below-plane',['checks/design/crown-cap.mjs'],async()=> (await runCheck(cap,doc('review-pit'),ctx)).score===0);
  await test('clearance-seven-pairs',['checks/design/member-clearance.mjs'],async()=>{const r=await runCheck(clearance,doc('review-near-touch'),ctx);return r.score===0&&r.evidence.pairs===7;});
  await test('clearance-listed-joint',['checks/design/member-clearance.mjs'],async()=> (await runCheck(clearance,doc('vault-good'),ctx)).score===1);
  await test('clearance-CHS-boundary',['checks/design/member-clearance.mjs'],async()=>{const d={frame:{members:[0,.0889].map((x,i)=>({id:'m'+i,section:'CHS88.9x4.0',shape:'straight',start:[x,0,0],end:[x,1,0]}))}};return (await runCheck(clearance,d,ctx)).score===1;});
  await test('support-ten-percent-ramp',['checks/design/panel-support.mjs'],async()=>{const d=doc('vault-good'),p=d.panels.items[0];d.panels.items=Array.from({length:10},(_,k)=>({...structuredClone(p),id:'p'+k}));d.panels.items[0].corners[0][0]+=10;return (await runCheck(support,d,ctx)).score===.5;});
  await test('clearance-axial-gap',['checks/design/member-clearance.mjs'],async()=>{const d={frame:{members:[0,1.02].map((y,i)=>({id:'m'+i,section:'CHS88.9x4.0',shape:'straight',start:[0,y,0],end:[0,y+1,0]}))}};return (await runCheck(clearance,d,ctx)).score===1;});
  await test('clearance-CHS-overlap-boundary',['checks/design/member-clearance.mjs'],async()=>{const d={frame:{members:[0,.08889].map((x,i)=>({id:'m'+i,section:'CHS88.9x4.0',shape:'straight',start:[x,0,0],end:[x,1,0]}))}};return (await runCheck(clearance,d,ctx)).score===0;});
  await test('cap-graded-straight',['checks/design/crown-cap.mjs'],async()=>{const d=doc('review-cone-steep'),k=.0125/3.6;d.surface.profile.segments[0].to[1]*=k;for(const m of d.frame.members)for(const key of ['start','mid','end'])if(m[key])m[key][2]*=k;for(const p of d.panels.items){if(p.corners)p.corners.forEach(q=>q[2]*=k);if(p.disc)p.disc.centre[2]*=k;}return (await runCheck(cap,d,ctx)).score===.5;});
  await test('cap-interior-arc-extremum',['checks/design/crown-cap.mjs'],async()=>{const d=doc('review-cone-steep');d.surface.profile={start:[1,0],segments:[{to:[.5,.1]},{to:[0,.1],radius_m:.3,bulge:'right'}]};for(const m of d.frame.members)if(m.shape==='arc')for(const key of ['start','mid','end'])m[key][2]=.08;const p=d.panels.items.find(p=>p.disc);p.disc.centre[2]=.08;p.corners.forEach(q=>q[2]=.08);const r=await runCheck(cap,d,ctx);return near(r.evidence.departure_m,.02+.3-Math.sqrt(.3*.3-.25*.25))&&near(r.evidence.allowance_m,.005);});
  await test('support-accepted-14',['checks/design/panel-support.mjs'],async()=> (await runCheck(support,doc('review-dome-r14'),ctx)).score===1);
  await test('support-rejected-15',['checks/design/panel-support.mjs'],async()=> (await runCheck(support,doc('review-dome-right'),ctx)).score===0);
  // A single straight beam with declared width 2. At 60 degrees, roof load gets
  // 1/4, self-weight 1/2. Changing slope preserves its actual length.
  const beam=theta=>({frame:{rules:{purlin_spacing_m:2},members:[{id:'m',role:'purlin',section:'SHS75x75x4.0',shape:'straight',start:[0,0,0],end:[4*Math.cos(theta),0,4*Math.sin(theta)]}]}});
  await test('gravity-orientation-cosine-squared',['lib/prelim.mjs','checks/design/prelim-purlin-bending.mjs','checks/design/prelim-purlin-deflection.mjs'],()=>{const a=beams(beam(0),ctx)[0],b=beams(beam(Math.PI/3),ctx)[0],self=a.mass*9.81/1000;return near(b.w,(a.w-self)/4+self/2);});
  await test('gravity-vertical-unassessed',['lib/prelim.mjs','checks/design/prelim-purlin-bending.mjs','checks/design/prelim-purlin-deflection.mjs'],()=>beams(beam(Math.PI/2),ctx).length===0);
  await test('formfind-geometry-routing',['lib/score.mjs'],async()=>{const surface=doc('formfind-approximate').surface,r=await scoreDesign({surface},ctx),p=await scoreDesign({surface:{kind:'patch',control:surface.control}},ctx);return r.rows.filter(x=>!x.id.startsWith('formfind-')).every(x=>{const y=p.rows.find(y=>y.id===x.id);return x.status===y.status&&x.score===y.score;})&&r.rows.find(x=>x.id==='surface-simple').status==='ok'&&r.rows.find(x=>x.id==='formfind-net').score===1;});
  return rows;
}
if(process.argv[1]?.endsWith('/judge6-audit.mjs')) console.log(JSON.stringify(await judge6Audit(process.argv[2])));
