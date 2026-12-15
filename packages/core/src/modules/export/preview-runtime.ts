export const runtime = String.raw`
const palette=[[55,137,161],[209,149,68],[125,119,180],[90,153,117],[189,106,126],[114,143,194],[177,141,103],[140,164,74]];
function typeColour(index){
  if(index<palette.length)return palette[index];
  const hue=(index*137.508)%360,saturation=0.48,lightness=0.55;
  const f=n=>{const k=(n+hue/30)%12;return Math.round(255*(lightness-saturation*Math.min(lightness,1-lightness)*Math.max(-1,Math.min(k-3,9-k,1))));};
  return [f(0),f(8),f(4)];
}
const problemColours=[[135,162,153],[218,98,71],[225,175,44],[190,106,28],[146,112,209],[194,66,138],[108,114,199],[163,58,75]];
const problemLabels=['Within the shown checks','Fewer than two supported edges','Below minimum size','Support + size',
  'Over surface deviation limit','Support + deviation','Size + deviation','Support + size + deviation'];
const previewReady=(async()=>{
  const get=id=>document.getElementById(id), canvas=get('view'), status=get('status');
  let data=JSON.parse(get('preview-data').textContent);
  if(data.encoding==='gzip-base64') {
    const bytes=Uint8Array.from(atob(data.payload),c=>c.charCodeAt(0));
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    data=JSON.parse(await new Response(stream).text());
  }
  if(data.coordinate_encoding==='delta') for(const item of [...data.members,...data.panels]) {
    const previous=[0,0,0];
    for(const point of item.points)for(let k=0;k<3;k++){previous[k]+=point[k];point[k]=previous[k]*data.quantum_m;}
  }
  const scene=renderer(canvas,data);
  let yaw=-0.65,pitch=0.55,zoom=1,queued=false,ready=false;
  let playing=false,playActive=false,progress=1,speed=1,edgesOn=false,robotOn=false,orbitOn=false,darkOverride=null,lastTs=0;
  function syncPlay(){
    const dfmMode=get('mode').value==='dfm';
    scene.setPlay({active:playActive,t:progress,edges:edgesOn,robot:robotOn,dfm:dfmMode,dark:darkOverride});
    const stage=get('stage'); if(!stage) return;
    if(!playActive){stage.textContent='';return;}
    const fab=data.fab||{}, isf=fab.isf, rob=fab.robot;
    if(progress<0.28){
      const n=Math.min(data.members.length,Math.ceil(progress/0.28*data.members.length));
      stage.textContent='Stage 1/4: Frame erection · '+n+' / '+data.members.length+' members';
    } else if(progress<0.48){
      const wn=rob?rob.waam_count:0, ang=rob?rob.min_angle_deg:0;
      stage.textContent='Stage 2/4: Robot welds & WAAM · '+wn+' WAAM nodes'+(ang?' · min angle '+ang+' deg':'');
    } else if(progress<0.80){
      const p=Math.min(data.panels.length,Math.ceil((progress-0.48)/0.32*data.panels.length));
      const c=fab.cell_m||[3.7,1.5,1.27];
      stage.textContent='Stage 3/4: ISF forming ('+c[0]+'x'+c[1]+' m cell) · '+p+' / '+data.panels.length+' panels';
    } else {
      const okCnt=data.panels.filter(p=>p.problem===0).length;
      const verdict=isf?(isf.ok?'ISF pass '+isf.passed+'/'+data.panels.length:'ISF fail '+isf.failed+'/'+data.panels.length+
        (isf.worst?' ('+isf.worst+')':'')):'Sheet check '+okCnt+'/'+data.panels.length;
      const detail=isf?' · max wall '+isf.max_angle_deg+' deg · min t '+isf.min_t_mm+' mm':' · rolled/flat stock';
      stage.textContent='Stage 4/4: DFM check · '+verdict+detail;
    }
  }
  function draw(){queued=false;if(ready){syncPlay();scene.draw(yaw,pitch,zoom,get('frame').checked,get('panels').checked,get('mode').value==='problem');}}
  function tick(ts){
    queued=false;
    const dt=lastTs&&ts?Math.min(0.05,Math.max(0,(ts-lastTs)/1000)):1/60; lastTs=ts||0;
    if(playing){
      progress=Math.min(1,progress+dt*speed/18);
      const tl=get('timeline'); if(tl) tl.value=String(Math.round(progress*1000));
      if(progress>=1){playing=false;const btn=get('play');if(btn)btn.textContent='Replay build';}
    }
    if(orbitOn||playing) yaw+=dt*0.26;
    draw();
    if(playing||orbitOn) request();
  }
  function request(){if(!queued){queued=true;requestAnimationFrame((playing||orbitOn)?tick:draw);}}
  function legend(){
    const modeVal=get('mode').value, problem=modeVal==='problem', dfm=modeVal==='dfm', counts=new Map();
    for(const panel of data.panels){const key=problem?panel.problem:panel.type;counts.set(key,(counts.get(key)||0)+1);}
    get('legend').replaceChildren();
    if(dfm){
      const isf=data.fab&&data.fab.isf, rob=data.fab&&data.fab.robot;
      const rows=isf?[[[46,158,118],'ISF pass · '+isf.passed],[[216,62,58],'ISF fail · '+isf.failed]]:[[[46,158,118],'Within checks']];
      if(rob&&rob.waam_count) rows.push([[216,128,44],'WAAM nodes · '+rob.waam_count]);
      if(rob&&rob.cope_count) rows.push([[38,168,118],'Weld joints · '+rob.cope_count]);
      for(const [rgb,label] of rows){
        const item=document.createElement('span'), swatch=document.createElement('i');
        swatch.style.background='rgb('+rgb.join(',')+')';
        item.append(swatch,document.createTextNode(label)); get('legend').append(item);
      }
      if(isf){
        const info=document.createElement('span');
        info.textContent='Max wall '+isf.max_angle_deg+' deg · min t '+isf.min_t_mm+' mm · depth '+isf.max_depth_m+' m'+(isf.fix?' · '+isf.fix:'');
        get('legend').append(info);
      }
      return;
    }
    if(problem){const scope=document.createElement('span');scope.textContent='Problems shown: support, size, deviation; other limits listed in the score';get('legend').append(scope);}
    for(const [key,count] of [...counts].sort((a,b)=>a[0]-b[0])) {
      const item=document.createElement('span'), swatch=document.createElement('i');
      swatch.style.background='rgb('+(problem?problemColours[key]:typeColour(key)).join(',')+')';
      item.append(swatch,document.createTextNode((problem?problemLabels[key]:data.types[key])+' · '+count));
      get('legend').append(item);
    }
  }
  function setStage(v,autoPlay){
    playActive=v<1||autoPlay; progress=v; playing=autoPlay; lastTs=0;
    const tl=get('timeline'); if(tl) tl.value=String(Math.round(v*1000));
    const btn=get('play'); if(btn) btn.textContent=playing?'Pause':(v>=1?'Play build':'Resume');
    if(playActive){edgesOn=true;robotOn=true;const eb=get('edges'),rb=get('robot');if(eb)eb.checked=true;if(rb)rb.checked=true;}
    request();
  }
  function togglePlay(){
    if(playing){playing=false;const btn=get('play');if(btn)btn.textContent='Resume';request();return;}
    setStage(progress>=0.99?0:progress,true);
  }
  function reset(){yaw=-0.65;pitch=0.55;zoom=1;request();}
  function changeZoom(factor){zoom=Math.max(0.15,Math.min(20,zoom*factor));request();}
  get('reset').addEventListener('click',reset);
  get('zoom-in').addEventListener('click',()=>changeZoom(1.2));
  get('zoom-out').addEventListener('click',()=>changeZoom(1/1.2));
  for(const id of ['frame','panels','mode'])get(id).addEventListener('change',()=>{legend();request();});
  if(get('play'))get('play').addEventListener('click',togglePlay);
  if(get('timeline'))get('timeline').addEventListener('input',e=>{setStage(Number(e.target.value)/1000,false);});
  for(const [id,val] of [['ph-frame',0.24],['ph-robot',0.46],['ph-form',0.72],['ph-dfm',0.94],['ph-full',1]]){
    if(get(id))get(id).addEventListener('click',()=>{if(val>=1){playing=false;playActive=false;progress=1;const btn=get('play');if(btn)btn.textContent='Play build';request();}else setStage(val,false);});
  }
  if(get('speed'))get('speed').addEventListener('change',e=>{speed=Number(e.target.value)||1;});
  if(get('edges'))get('edges').addEventListener('change',e=>{edgesOn=!!e.target.checked;request();});
  if(get('robot'))get('robot').addEventListener('change',e=>{robotOn=!!e.target.checked;request();});
  if(get('dark-bg'))get('dark-bg').addEventListener('change',e=>{darkOverride=!!e.target.checked;request();});
  if(get('orbit'))get('orbit').addEventListener('change',e=>{orbitOn=!!e.target.checked;lastTs=0;request();});
  const pointers=new Map();
  const spread=()=>{const p=[...pointers.values()];return p.length===2?Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y):0;};
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0&&e.pointerType==='mouse')return;
    canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  });
  canvas.addEventListener('pointermove',e=>{
    const old=pointers.get(e.pointerId);if(!old)return;
    const before=spread();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size===1){yaw+=(e.clientX-old.x)*0.008;pitch=Math.max(-1.5,Math.min(1.5,pitch+(e.clientY-old.y)*0.008));}
    else if(before>0)changeZoom(spread()/before);
    request();
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,e=>pointers.delete(e.pointerId));
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1);
    changeZoom(Math.exp(-Math.max(-500,Math.min(500,delta))*0.001));
  },{passive:false});
  canvas.addEventListener('keydown',e=>{
    if(e.key===' '){e.preventDefault();togglePlay();return;}
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-','0'].includes(e.key))return;
    e.preventDefault();
    if(e.key==='0')reset();else if(e.key==='+'||e.key==='=')changeZoom(1.2);else if(e.key==='-')changeZoom(1/1.2);
    else {yaw+=e.key==='ArrowLeft'?-0.1:e.key==='ArrowRight'?0.1:0;
      pitch=Math.max(-1.5,Math.min(1.5,pitch+(e.key==='ArrowUp'?-0.1:e.key==='ArrowDown'?0.1:0)));request();}
  });
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();ready=false;playing=false;status.textContent='Graphics context lost. Reload this file to restore the preview.';});
  addEventListener('resize',request);matchMedia('(prefers-color-scheme: dark)').addEventListener('change',request);
  legend();await scene.build(message=>{status.textContent=message;});ready=true;draw();
  status.textContent=data.members.length+' members · '+data.panels.length+' panels'+
    (data.quantum_m?' · Coordinates rounded to '+data.quantum_m+' m':'')+
    (!data.panels.length&&!data.members.length?' · No frame or panels yet':'');
  return {data};
})().catch(error=>{document.getElementById('status').textContent=error.message;throw error;});
`;
