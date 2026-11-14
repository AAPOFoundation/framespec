// Review reproductions plus independent manufactured controls. Every repair
// is tested on geometry and on a seeded fault, without importing product code.
import{join}from'node:path';
import{JUDGE,readJson,loadContext,runCheck}from'../lib/api.mjs';
import{deviationOf,patchCylinder,patchCone}from'../lib/surface.mjs';
import{closestPatch}from'../lib/patch-search.mjs';
import{patchPoint}from'../lib/patch.mjs';
import{formMeasurements,twoWayNetDeviation}from'../lib/formfind.mjs';
import{fitNet}from'../lib/formfind-fit.mjs';
import{fdmInputs}from'../lib/fdm.mjs';
import{faceDistance}from'../lib/bilinear.mjs';
import{boxIndex,boundsOf}from'../lib/spatial.mjs';
import{crownRing}from'../lib/skin.mjs';
import{externalResources,presentationFindings}from'../lib/preview.mjs';
import{arc3}from'../lib/geom.mjs';
import cap from'../checks/design/crown-cap.mjs';
import clearance from'../checks/design/member-clearance.mjs';
import fit from'../checks/design/formfind-net.mjs';
const doc=n=>readJson(join(JUDGE,'fixtures/design/base',n+'.json'));
export async function judge7Audit(target='all') {
 const out=[],ctx=loadContext({data:join(JUDGE,'fixtures/data')}),near=(a,b,t=1e-7)=>Number.isFinite(a)&&Math.abs(a-b)<=t;
 const test=async(name,files,f)=>{if(target!=='all'&&!files.includes(target))return;try{out.push({name,ok:!!await f()});}catch(e){out.push({name,ok:false,error:String(e.message)});}};
 const patch=['lib/surface.mjs','lib/patch-search.mjs','lib/geom.mjs','checks/design/panel-surface-deviation.mjs'];
 const s=doc('circular-patch').surface,R=5,sag=R-Math.sqrt(24),p={id:'arc',kind:'cylinder',corners:[[-1,0,0],[1,0,0],[1,1,0],[-1,1,0]],uv:[0,0,1,1],radius_m:R,arc_mid:[0,0,sag]};
 await test('arc-side-fixed-by-midpoint',patch,()=>near(deviationOf(s,p),0)&&deviationOf(s,{...p,arc_mid:[0,0,-sag]})>.2);
 await test('arc-radius-ten-percent-fault',patch,()=>near(deviationOf(s,{...p,radius_m:5.5}),.5));
 await test('missing-arc-mid-chord-fallback',patch,()=>{const q={...p};delete q.arc_mid;return near(deviationOf(s,q),sag);});
 await test('major-arc-no-minor-convention',patch,()=>{const q={...p,corners:[[1,0,0],[0,0,1],[0,1,1],[1,1,0]],radius_m:1,arc_mid:[-Math.SQRT1_2,0,-Math.SQRT1_2]};return near(patchCylinder(q).error,0)&&near(arc3(q.corners[0],q.arc_mid,q.corners[1]).angle,1.5*Math.PI);});
 await test('cylinder-translated-rulings',patch,()=>near(patchCylinder(p).point(.5,.3)[1],.3));
 await test('cone-is-curved-not-bilinear',patch,()=>{const q={corners:[[2,0,0],[0,2,0],[0,1,1],[1,0,1]]};const c=patchCone(q);return near(c.error,0)&&near(c.point(.5,.5)[0],1.5*Math.SQRT1_2);});
 await test('own-place-global-nearest-forbidden',patch,()=>{const plane={control:Array.from({length:4},(_,i)=>Array.from({length:4},(_,j)=>[i,j,0]))};return near(closestPatch(plane,[2,1,0],[.1,.3],1e-7,[0,0,1/3,1]).d,1);});
 for(const name of ['formfind-four-edges','formfind-edge-cables'])await test('own-place-'+name,patch,()=>{const d=doc(name);return d.panels.items.every(p=>deviationOf({...d.surface,kind:'patch'},p)<=.005);});
 const crown=['checks/design/crown-cap.mjs','lib/skin.mjs'];
 for(const name of ['pknob-1.2','pspire-1.2','gothic_a03','dimple','knob-hemi-down'])await test('reject-'+name,crown,async()=> (await runCheck(cap,doc('review7-'+name),ctx)).score===0);
 await test('vase-base-is-not-crown',crown,()=>crownRing(doc('review7-vase')).z>4);
 await test('hemisphere-eight-degree-crown',crown,async()=> (await runCheck(cap,doc('review-dome-r14'),ctx)).score===1);
 const form=['lib/formfind.mjs','lib/formfind-fit.mjs','fixtures/formfind-fit.mjs','lib/bilinear.mjs','checks/design/formfind-net.mjs'];
 await test('bilinear-face-interior-normal',form,()=>near(faceDistance([[0,0,0],[2,0,0],[2,3,0],[0,3,0]],[.5,.6,.07]),.07));
 await test('bilinear-saddle-interior-is-not-triangle',form,()=>near(faceDistance([[0,0,0],[1,0,0],[1,1,1],[0,1,0]],[.5,.5,.25]),0));
 await test('bilinear-saddle-normal-offset',form,()=>{const n=Math.sqrt(1+.4*.4+.3*.3),q=[.3-.05*.4/n,.4-.05*.3/n,.12+.05/n];return near(faceDistance([[0,0,0],[1,0,0],[1,1,1],[0,1,0]],q),.05);});
 await test('bilinear-face-boundary',form,()=>near(faceDistance([[0,0,0],[2,0,0],[2,3,0],[0,3,0]],[-3,-4,0]),5));
 await test('two-way-flat-good',form,()=>{const plane={control:Array.from({length:4},(_,i)=>Array.from({length:4},(_,j)=>[i/3,j/3,0]))};return near(twoWayNetDeviation(plane,plane.control.flat(),[3,3]),0);});
 // Polynomial reproduction is independent of the QR fit: exact function values,
 // including a mixed term and unequal axes, pin knot choice, tensor order and units.
 for(const grid of [[2,3],[3,2],[8,5],[61,3]])await test('smooth-fit-polynomial-'+grid,form,()=>{
  const [nu,nv]=grid,point=(u,v)=>[6*u,4*v,2*u*(1-u)+v*v+u*v];
  const nodes=Array.from({length:(nu+1)*(nv+1)},(_,k)=>point(Math.floor(k/(nv+1))/nu,(k%(nv+1))/nv));
  const control=fitNet(nodes,grid);if(control.length!==Math.max(4,nu+1)||control[0].length!==Math.max(4,nv+1))return false;
  return Array.from({length:31},(_,k)=>[k/30,.37]).every(uv=>Math.hypot(...patchPoint({control},...uv).map((x,a)=>x-point(...uv)[a]))<2e-8);
 });
 await test('smooth-fit-overdetermined-least-squares',form,()=>{
  // Alternating residuals orthogonal to every cubic in u: fourth finite difference.
  const residual=[1,-4,6,-4,1],nodes=Array.from({length:20},(_,k)=>{const i=Math.floor(k/4),j=k%4;return [i/4,j/3,residual[i]*.01];});
  return fitNet(nodes,[4,3],[4,4]).flat().every(p=>Math.abs(p[2])<1e-12);
 });
 await test('smooth-fit-refuses-underdetermined-controls',form,()=>{try{fitNet(Array.from({length:16},()=>[0,0,0]),[3,3],[5,4]);return false;}catch{return true;}});
 await test('smooth-fit-refuses-nonfinite-nodes',form,()=>{try{fitNet(Array.from({length:16},()=>[0,0,NaN]),[3,3]);return false;}catch{return true;}});
 for(const name of ['formfind-good','formfind-edge','formfind-four-edges','formfind-edge-cables'])await test('smooth-fit-good-'+name,form,async()=> (await runCheck(fit,doc(name),ctx)).score===1);
 await test('two-way-eggcrate-fault',form,async()=> (await runCheck(fit,doc('review7-eggcrate-0.15'),ctx)).score===0);
 await test('collinear-supports-fault',['lib/fdm.mjs','checks/design/formfind-inputs.mjs'],()=>{try{fdmInputs(doc('review7-formfind-diagonal').surface);return false;}catch{return true;}});
 await test('noncollinear-supports-good',['lib/fdm.mjs','checks/design/formfind-inputs.mjs'],()=>fdmInputs(doc('formfind-good').surface).filter(Boolean).length>3);
 await test('shallow-dome-face-gap',['checks/design/member-clearance.mjs','lib/spatial.mjs'],async()=>{const r=await runCheck(clearance,doc('review7-cap10-20-SHS100'),ctx);return r.score===1&&r.evidence.minimum_gap_m>.001;});
 await test('shared-joint-does-not-hide-hairpin',['checks/design/member-clearance.mjs'],async()=>{const d=doc('review7-hairpin30');d.frame.members=d.frame.members.filter(m=>['rib-1-2','rib-1-3'].includes(m.id));return (await runCheck(clearance,d,ctx)).score===0;});
 await test('spatial-negative-and-boundary',['lib/spatial.mjs'],()=>{const boxes=[boundsOf([[-1,0,0],[0,0,0]]),boundsOf([[0,0,0],[1,1,1]]),boundsOf([[2,2,2]])],query=boxIndex(boxes);return JSON.stringify(query(boundsOf([[0,0,0]])))==='[0,1]'&&JSON.stringify(query(boundsOf([[2,2,2]])))==='[2]';});
 const preview=['lib/preview.mjs','checks/export/preview-offline.mjs','checks/export/preview-score.mjs'];
 for(const code of ['navigator.sendBeacon("x","y")','new WebSocket("x")','new XMLHttpRequest()','import("x")','eval("x")','Function("x")','window["fe"+"tch"]("x")','globalThis["fe"+"tch"]("x")','location.assign("x")','window.open("x")','[].constructor.constructor("x")()','new Intl.DateTimeFormat().format()'])await test('offline-'+code,preview,()=>externalResources('<script>'+code+'</script>').length>0);
 await test('offline-inert-json',preview,()=>externalResources('<script type="application/json">{"name":"eval( window["}</script>').length===0);
 await test('notice-css-hidden',preview,()=>presentationFindings('<style>.notice{display:none}</style><p class="notice">Preliminary</p>').length>0);
 await test('header-hidden',preview,()=>presentationFindings('<header hidden>score</header>').length>0);
 await test('notice-rewritten',preview,()=>presentationFindings('<script>document.querySelector(".notice").textContent="certified"</script>').length>0);
 await test('static-score-not-rewritten',preview,()=>presentationFindings('<p>score</p><script>const ready=true;</script>').length===0);
 return out;
}
if(process.argv[1]?.endsWith('/judge7-audit.mjs'))console.log(JSON.stringify(await judge7Audit(process.argv[2])));
