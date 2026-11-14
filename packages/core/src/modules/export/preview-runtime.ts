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
  function draw(){queued=false;if(ready)scene.draw(yaw,pitch,zoom,get('frame').checked,get('panels').checked,get('mode').value==='problem');}
  function request(){if(!queued){queued=true;requestAnimationFrame(draw);}}
  function legend(){
    const problem=get('mode').value==='problem', counts=new Map();
    for(const panel of data.panels){const key=problem?panel.problem:panel.type;counts.set(key,(counts.get(key)||0)+1);}
    get('legend').replaceChildren();
    if(problem){const scope=document.createElement('span');scope.textContent='Problems shown: support, size, deviation; other limits listed in the score';get('legend').append(scope);}
    for(const [key,count] of [...counts].sort((a,b)=>a[0]-b[0])) {
      const item=document.createElement('span'), swatch=document.createElement('i');
      swatch.style.background='rgb('+(problem?problemColours[key]:typeColour(key)).join(',')+')';
      item.append(swatch,document.createTextNode((problem?problemLabels[key]:data.types[key])+' · '+count));
      get('legend').append(item);
    }
  }
  function reset(){yaw=-0.65;pitch=0.55;zoom=1;request();}
  function changeZoom(factor){zoom=Math.max(0.15,Math.min(20,zoom*factor));request();}
  get('reset').addEventListener('click',reset);
  get('zoom-in').addEventListener('click',()=>changeZoom(1.2));
  get('zoom-out').addEventListener('click',()=>changeZoom(1/1.2));
  for(const id of ['frame','panels','mode'])get(id).addEventListener('change',()=>{legend();request();});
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
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-','0'].includes(e.key))return;
    e.preventDefault();
    if(e.key==='0')reset();else if(e.key==='+'||e.key==='=')changeZoom(1.2);else if(e.key==='-')changeZoom(1/1.2);
    else {yaw+=e.key==='ArrowLeft'?-0.1:e.key==='ArrowRight'?0.1:0;
      pitch=Math.max(-1.5,Math.min(1.5,pitch+(e.key==='ArrowUp'?-0.1:e.key==='ArrowDown'?0.1:0)));request();}
  });
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();ready=false;status.textContent='Graphics context lost. Reload this file to restore the preview.';});
  addEventListener('resize',request);matchMedia('(prefers-color-scheme: dark)').addEventListener('change',request);
  legend();await scene.build(message=>{status.textContent=message;});ready=true;draw();
  status.textContent=data.members.length+' members · '+data.panels.length+' panels'+
    (data.quantum_m?' · Coordinates rounded to '+data.quantum_m+' m':'')+
    (!data.panels.length&&!data.members.length?' · No frame or panels yet':'');
  return {data};
})().catch(error=>{document.getElementById('status').textContent=error.message;throw error;});
`;
