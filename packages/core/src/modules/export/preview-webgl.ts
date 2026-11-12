// Browser-only source embedded verbatim. No runtime dependency or external resource.
export const webgl = String.raw`
function renderer(canvas, data) {
  const gl = canvas.getContext('webgl', {alpha:false, antialias:true});
  if (!gl) throw new Error('WebGL is unavailable. Enable browser graphics acceleration and reopen this preview.');
  const vertex = 'attribute vec3 p; attribute vec4 t; attribute vec4 q; uniform mat4 view; uniform float mode; varying vec4 colour;'+
    'void main(){gl_Position=view*vec4(p,1.0);colour=mix(t,q,mode);}';
  const fragment = 'precision mediump float; varying vec4 colour; void main(){gl_FragColor=colour;}';
  function shader(type, source) {
    const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Preview shader: '+gl.getShaderInfoLog(s));
    return s;
  }
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex)); gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Preview graphics program could not link.');
  gl.useProgram(program); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  const attributes = ['p','t','q'].map(n=>gl.getAttribLocation(program,n));
  attributes.forEach(a=>gl.enableVertexAttribArray(a));
  const matrix = gl.getUniformLocation(program,'view'), mode = gl.getUniformLocation(program,'mode');
  const lo = [Infinity,Infinity,Infinity], hi = [-Infinity,-Infinity,-Infinity];
  for (const item of [...data.members,...data.panels]) for (const p of item.points) for(let k=0;k<3;k++) {
    lo[k]=Math.min(lo[k],p[k]); hi[k]=Math.max(hi[k],p[k]);
  }
  const centre = lo.map((v,k)=>Number.isFinite(v)?(v+hi[k])/2:0);
  const radius = Math.hypot(...lo.map((v,k)=>Number.isFinite(v)?hi[k]-v:1))/2 || 1;
  const groups = {panels:[],frame:[]};
  function upload(positions, types, problems, target) {
    const arrays = [new Float32Array(positions),new Uint8Array(types),new Uint8Array(problems)];
    target.push({count:positions.length/3,buffers:arrays.map(array=>{
      const buffer=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,buffer); gl.bufferData(gl.ARRAY_BUFFER,array,gl.STATIC_DRAW); return buffer;
    })});
  }
  function normalShade(a,b,c) {
    const u=b.map((v,k)=>v-a[k]), v=c.map((n,k)=>n-a[k]);
    const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]], length=Math.hypot(...n);
    return length ? 0.58+0.42*Math.abs((n[0]*0.3-n[1]*0.4+n[2]*0.866)/length) : 1;
  }
  const pause=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  async function build(progress) {
    for(let start=0;start<data.panels.length;start+=500) {
      const positions=[],types=[],problems=[];
      function triangle(a,b,c,panel) {
        const shade=normalShade(a,b,c), type=typeColour(panel.type), problem=problemColours[panel.problem];
        for(const point of [a,b,c]) {
          for(let k=0;k<3;k++) positions.push((point[k]-centre[k])/radius);
          types.push(...type.map(v=>Math.round(v*shade)),255);
          problems.push(...problem.map(v=>Math.round(v*shade)),255);
        }
      }
      for(const panel of data.panels.slice(start,start+500)) {
        const p=panel.points, cols=panel.columns;
        if(cols) for(let i=0;i+cols<p.length;i+=cols) for(let j=0;j<cols-1;j++) {
          const k=i+j; triangle(p[k],p[k+1],p[k+cols+1],panel); triangle(p[k],p[k+cols+1],p[k+cols],panel);
        }
        else for(let i=1;i+1<p.length;i++) triangle(p[0],p[i],p[i+1],panel);
      }
      upload(positions,types,problems,groups.panels);
      progress('Preparing panels: '+Math.min(start+500,data.panels.length)+' / '+data.panels.length);
      if(data.panels.length>500) await pause();
    }
    for(let start=0;start<data.members.length;start+=1000) {
      const positions=[],colours=[];
      for(const member of data.members.slice(start,start+1000)) for(let i=1;i<member.points.length;i++) {
        for(const p of [member.points[i-1],member.points[i]]) {
          for(let k=0;k<3;k++) positions.push((p[k]-centre[k])/radius);
          colours.push(37,105,122,255);
        }
      }
      upload(positions,colours,colours,groups.frame);
      progress('Preparing members: '+Math.min(start+1000,data.members.length)+' / '+data.members.length);
      if(data.members.length>1000) await pause();
    }
  }
  function draw(yaw,pitch,zoom,showFrame,showPanels,byProblem) {
    const box=canvas.getBoundingClientRect(), dpr=Math.min(devicePixelRatio||1,2);
    const w=Math.max(1,Math.round(box.width*dpr)), h=Math.max(1,Math.round(box.height*dpr));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    gl.viewport(0,0,w,h);
    const dark=matchMedia('(prefers-color-scheme: dark)').matches;
    gl.clearColor(...(dark?[0.063,0.086,0.11,1]:[0.945,0.953,0.945,1]));
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const cy=Math.cos(yaw), sy=Math.sin(yaw), cp=Math.cos(pitch), sp=Math.sin(pitch);
    const scale=0.85*zoom, sx=scale*Math.min(1,h/w), sz=scale*Math.min(1,w/h);
    gl.uniformMatrix4fv(matrix,false,new Float32Array([
      cy*sx,-sy*sp*sz,-sy*cp/4,0, sy*sx,cy*sp*sz,cy*cp/4,0, 0,cp*sz,-sp/4,0, 0,0,0,1
    ]));
    gl.uniform1f(mode,byProblem?1:0);
    function batch(list,primitive) {
      for(const group of list) {
        group.buffers.forEach((buffer,i)=>{
          gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
          gl.vertexAttribPointer(attributes[i],i?4:3,i?gl.UNSIGNED_BYTE:gl.FLOAT,!!i,0,0);
        });
        gl.drawArrays(primitive,0,group.count);
      }
    }
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1,1);
    if(showPanels) batch(groups.panels,gl.TRIANGLES);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    if(showFrame) batch(groups.frame,gl.LINES);
  }
  return {build,draw};
}
`;
