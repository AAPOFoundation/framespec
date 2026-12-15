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
  const play = {active:false,t:1,edges:false,robot:false,dfm:false,dark:null};
  let extraReady = false, dynBuf = null;
  const extra = {grid:[],edges:[],cell:[],waam:[],welds:[],tubes:[],dfmBufs:[],pSlices:[],mSlices:[],mOrder:[],cellOrigin:[0,0,0],cellSize:[3.7,1.5,1.27]};
  function upload(positions, types, problems, target) {
    const arrays = [new Float32Array(positions),new Uint8Array(types),new Uint8Array(problems)];
    target.push({count:positions.length/3,buffers:arrays.map(array=>{
      const buffer=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,buffer); gl.bufferData(gl.ARRAY_BUFFER,array,gl.STATIC_DRAW); return buffer;
    })});
  }
  function normalShade(a,b,c) {
    const u=b.map((v,k)=>v-a[k]), v=c.map((n,k)=>n-a[k]);
    const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]], len=Math.hypot(...n);
    if (!len) return 0.9;
    const nx=n[0]/len, ny=n[1]/len, nz=n[2]/len;
    const key=Math.abs(nx*0.42-ny*0.36+nz*0.83), sky=0.5+0.5*Math.abs(nz);
    return Math.min(1, 0.44+0.42*key+0.16*sky);
  }
  const toU = p => [(p[0]-centre[0])/radius,(p[1]-centre[1])/radius,(p[2]-centre[2])/radius];
  const seg = (arr,col,a,b,c) => { arr.push(...toU(a),...toU(b)); col.push(c[0],c[1],c[2],255,c[0],c[1],c[2],255); };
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
  function ensureExtra() {
    if (extraReady || !Number.isFinite(lo[0])) return;
    extraReady = true;
    const fab = data.fab || {}, cSize = fab.cell_m || [3.7,1.5,1.27], clamp = fab.clamp_m || 0.127;
    extra.cellSize = cSize;
    const gz = lo[2] - 0.015, pad = Math.max(1.5, radius * 0.25);
    const cellX = hi[0] + Math.max(1.1, (hi[0]-lo[0])*0.12), cellY = centre[1] - cSize[1]/2;
    extra.cellOrigin = [cellX, cellY, gz];
    const gx0 = Math.floor(lo[0]-pad), gx1 = Math.ceil(Math.max(hi[0]+pad, cellX+cSize[0]+1));
    const gy0 = Math.floor(Math.min(lo[1]-pad, cellY-1)), gy1 = Math.ceil(Math.max(hi[1]+pad, cellY+cSize[1]+1));
    const gp=[], gcL=[], gcD=[];
    const step = Math.max(1, Math.ceil((gx1-gx0+gy1-gy0)/60));
    const gLine=(a,b,major)=>{
      gp.push(...toU(a),...toU(b));
      const cL=major?[188,194,188]:[214,218,213], cD=major?[56,72,82]:[36,48,58];
      gcL.push(...cL,255,...cL,255); gcD.push(...cD,255,...cD,255);
    };
    for(let x=gx0;x<=gx1;x+=step) gLine([x,gy0,gz],[x,gy1,gz],x===gx0||x===gx1||x%5===0);
    for(let y=gy0;y<=gy1;y+=step) gLine([gx0,y,gz],[gx1,y,gz],y===gy0||y===gy1||y%5===0);
    upload(gp,gcL,gcD,extra.grid);
    const ep=[], ecL=[], ecD=[];
    const eSeg=(a,b)=>{ep.push(...toU(a),...toU(b));ecL.push(44,62,68,255,44,62,68,255);ecD.push(198,214,218,255,198,214,218,255);};
    const isfOk = fab.isf && fab.isf.panel_ok ? fab.isf.panel_ok : null;
    for(let g=0;g<groups.panels.length;g++) {
      const slice = data.panels.slice(g*500,(g+1)*500), dfmArr = []; let vOff = 0;
      for(let idx=0;idx<slice.length;idx++) {
        const panel = slice[idx], pIdx = g*500+idx, p = panel.points, cols = panel.columns;
        const ok = isfOk ? isfOk[pIdx] === 1 : panel.problem === 0, rgb = ok ? [46,158,118] : [216,62,58];
        let vCount = 0, cx = 0, cy = 0, cz = 0;
        for(const pt of p){cx+=pt[0];cy+=pt[1];cz+=pt[2];}
        if(p.length){cx/=p.length;cy/=p.length;cz/=p.length;}
        const addTri=(a,b,c)=>{const s=normalShade(a,b,c);for(let k=0;k<3;k++)dfmArr.push(Math.round(rgb[0]*s),Math.round(rgb[1]*s),Math.round(rgb[2]*s),255);vCount+=3;};
        if(cols) {
          const rows = Math.floor(p.length/cols);
          for(let i=0;i+cols<p.length;i+=cols) for(let j=0;j<cols-1;j++){const k=i+j;addTri(p[k],p[k+1],p[k+cols+1]);addTri(p[k],p[k+cols+1],p[k+cols]);}
          for(let j=0;j<cols-1;j++){eSeg(p[j],p[j+1]);eSeg(p[(rows-1)*cols+j],p[(rows-1)*cols+j+1]);}
          for(let r=0;r<rows-1;r++){eSeg(p[r*cols],p[(r+1)*cols]);eSeg(p[r*cols+cols-1],p[(r+1)*cols+cols-1]);}
        } else {
          for(let i=1;i+1<p.length;i++) addTri(p[0],p[i],p[i+1]);
          for(let i=0;i<p.length;i++) eSeg(p[i],p[(i+1)%p.length]);
        }
        extra.pSlices.push({g,off:vOff,cnt:vCount,ok,cx,cy,cz}); vOff += vCount;
      }
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,b); gl.bufferData(gl.ARRAY_BUFFER,new Uint8Array(dfmArr),gl.STATIC_DRAW);
      extra.dfmBufs.push(b);
    }
    upload(ep,ecL,ecD,extra.edges);
    const roles = fab.member_roles || [], rads = fab.member_r_m || [];
    extra.mOrder = data.members.map((m,i)=>({pts:m.points,role:roles[i]||0,r:rads[i]||0.042,i})).sort((a,b)=>a.role-b.role||a.i-b.i);
    const tpP=[], tpC=[], tpD=[]; let mOff = 0;
    for(const m of extra.mOrder) {
      const pts = m.pts, r = m.r, bL = m.role===0 ? [48,96,116] : [88,136,154], bD = m.role===0 ? [126,188,210] : [164,206,220]; let mCnt = 0;
      for(let k=0;k<pts.length-1;k++){
        const a=pts[k], b=pts[k+1], d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]], dl=Math.hypot(...d); if(dl<1e-6) continue;
        const dn=d.map(x=>x/dl), ref=Math.abs(dn[2])<0.85?[0,0,1]:[1,0,0];
        const u0=[dn[1]*ref[2]-dn[2]*ref[1],dn[2]*ref[0]-dn[0]*ref[2],dn[0]*ref[1]-dn[1]*ref[0]], ul=Math.hypot(...u0)||1;
        const u=u0.map(x=>x/ul), v=[dn[1]*u[2]-dn[2]*u[1],dn[2]*u[0]-dn[0]*u[2],dn[0]*u[1]-dn[1]*u[0]], rA=[], rB=[];
        for(let s=0;s<6;s++){
          const ang=s*Math.PI/3, ca=Math.cos(ang)*r, sa=Math.sin(ang)*r, dx=u[0]*ca+v[0]*sa, dy=u[1]*ca+v[1]*sa, dz=u[2]*ca+v[2]*sa;
          rA.push([a[0]+dx,a[1]+dy,a[2]+dz]); rB.push([b[0]+dx,b[1]+dy,b[2]+dz]);
        }
        for(let s=0;s<6;s++){
          const ns=(s+1)%6, sh=normalShade(rA[s],rB[s],rB[ns]);
          for(const q of [rA[s],rB[s],rB[ns],rA[s],rB[ns],rA[ns]]){
            tpP.push(...toU(q));
            tpC.push(Math.round(bL[0]*sh),Math.round(bL[1]*sh),Math.round(bL[2]*sh),255);
            tpD.push(Math.round(bD[0]*sh),Math.round(bD[1]*sh),Math.round(bD[2]*sh),255);
          }
          mCnt += 6;
        }
      }
      extra.mSlices.push({off:mOff,cnt:mCnt}); mOff += mCnt;
    }
    upload(tpP,tpC,tpD,extra.tubes);
    const cp=[], cc=[], [ox,oy,oz]=extra.cellOrigin, [cw,cd,ch]=cSize;
      const box=(x0,y0,z0,x1,y1,z1,col)=>{const v=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]];
        for(let i=0;i<4;i++){seg(cp,cc,v[i],v[(i+1)%4],col);seg(cp,cc,v[i+4],v[(i+1)%4+4],col);seg(cp,cc,v[i],v[i+4],col);}};
      box(ox,oy,oz,ox+cw,oy+cd,oz+ch,[44,126,148]);
      const bz = oz + ch*0.42; box(ox+clamp,oy+clamp,bz,ox+cw-clamp,oy+cd-clamp,bz+0.02,[212,146,42]);
      upload(cp,cc,cc,extra.cell);
      const wp=[], wc=[], tp=[], tc=[], rob = fab.robot;
      if(rob && rob.nodes) for(const n of rob.nodes) {
        const c = n.ok ? [216,128,44] : [216,58,54], r = Math.max(0.06, n.r);
        for(let i=0;i<8;i++){const a0=i*Math.PI/4,a1=(i+1)*Math.PI/4;
          seg(wp,wc,[n.at[0]+r*Math.cos(a0),n.at[1]+r*Math.sin(a0),n.at[2]],[n.at[0]+r*Math.cos(a1),n.at[1]+r*Math.sin(a1),n.at[2]],c);
          seg(wp,wc,[n.at[0]+r*Math.cos(a0),n.at[1],n.at[2]+r*Math.sin(a0)],[n.at[0]+r*Math.cos(a1),n.at[1],n.at[2]+r*Math.sin(a1)],c);}
        for(const tip of n.tips) seg(wp,wc,n.at,tip,c);
      }
      if(rob && rob.welds) for(const w of rob.welds) {
        const c = w.ok ? [38,168,118] : [216,58,54], d = w.dir, len = 0.28, rad = len*Math.tan(35*Math.PI/180)*0.45, s = Math.abs(d[2])<0.85 ? [0,0,1] : [1,0,0];
        const u0 = [d[1]*s[2]-d[2]*s[1],d[2]*s[0]-d[0]*s[2],d[0]*s[1]-d[1]*s[0]], ul = Math.hypot(...u0)||1;
        const u = u0.map(x=>x/ul), v = [d[1]*u[2]-d[2]*u[1],d[2]*u[0]-d[0]*u[2],d[0]*u[1]-d[1]*u[0]], ring = [];
        for(let i=0;i<6;i++){const a=i*Math.PI/3,ca=Math.cos(a)*rad,sa=Math.sin(a)*rad;ring.push([w.at[0]+d[0]*len+u[0]*ca+v[0]*sa,w.at[1]+d[1]*len+u[1]*ca+v[1]*sa,w.at[2]+d[2]*len+u[2]*ca+v[2]*sa]);}
        for(let i=0;i<6;i++){seg(tp,tc,w.at,ring[i],c);seg(tp,tc,ring[i],ring[(i+1)%6],c);}
      }
      upload(wp,wc,wc,extra.waam); upload(tp,tc,tc,extra.welds); dynBuf = [gl.createBuffer(), gl.createBuffer()];
  }
  function drawDyn(pos, col) {
    if(!pos.length || !dynBuf) return;
    gl.uniform1f(mode, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf[0]); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(attributes[0], 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf[1]); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(col), gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(attributes[1], 4, gl.UNSIGNED_BYTE, true, 0, 0);
    gl.vertexAttribPointer(attributes[2], 4, gl.UNSIGNED_BYTE, true, 0, 0);
    gl.drawArrays(gl.LINES, 0, pos.length/3);
  }
  function drawPlayback(showFrame, showPanels, byProblem, dark) {
    ensureExtra();
    const t = play.t, batch = (list,prim,mVal)=>{ gl.uniform1f(mode,mVal);
      for(const group of list){group.buffers.forEach((buffer,i)=>{gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.vertexAttribPointer(attributes[i],i?4:3,i?gl.UNSIGNED_BYTE:gl.FLOAT,!!i,0,0);});gl.drawArrays(prim,0,group.count);} };
    batch(extra.grid, gl.LINES, dark?1:0);
    if(play.robot || (play.active && t>=0.46)) batch(extra.cell, gl.LINES, 0);
    const dynP=[], dynC=[], frameFrac = play.active ? Math.min(1, t/0.28) : 1;
    if(showFrame) {
      if(frameFrac >= 1 && extra.tubes.length) batch(extra.tubes, gl.TRIANGLES, dark?1:0);
      else if(frameFrac >= 1) batch(groups.frame, gl.LINES, 0);
      else if(extra.tubes.length) {
        const list = extra.mOrder, total = list.length, prog = frameFrac * total, tg = extra.tubes[0]; gl.uniform1f(mode, dark?1:0);
        tg.buffers.forEach((b,i)=>{gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.vertexAttribPointer(attributes[i],i?4:3,i?gl.UNSIGNED_BYTE:gl.FLOAT,!!i,0,0);});
        for(let i=0;i<total;i++){
          const f = Math.max(0, Math.min(1, prog - i)); if(f<=0) break;
          const sl = extra.mSlices[i], drawCnt = Math.floor(sl.cnt*f/36)*36;
          if(drawCnt>0) gl.drawArrays(gl.TRIANGLES, sl.off, drawCnt);
          if(f<1) {
            const pts=list[i].pts, idx=Math.min(pts.length-2,Math.floor(f*(pts.length-1))), rem=f*(pts.length-1)-idx;
            const a=pts[idx], b=pts[idx+1], tip=[a[0]+(b[0]-a[0])*rem,a[1]+(b[1]-a[1])*rem,a[2]+(b[2]-a[2])*rem], h=0.09;
            seg(dynP,dynC,[tip[0]-h,tip[1],tip[2]],[tip[0]+h,tip[1],tip[2]],[246,176,42]);
            seg(dynP,dynC,[tip[0],tip[1]-h,tip[2]],[tip[0],tip[1]+h,tip[2]],[246,176,42]);
          }
        }
      }
    }
    const robFrac = play.active ? Math.max(0, Math.min(1, (t-0.28)/0.20)) : (play.robot ? 1 : 0);
    if(robFrac > 0) {
      for(const [list,f] of [[extra.waam,robFrac],[extra.welds,robFrac]]) { gl.uniform1f(mode,0);
        for(const group of list){ const cnt = Math.floor(group.count*f/2)*2; if(!cnt) continue;
          group.buffers.forEach((b,i)=>{gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.vertexAttribPointer(attributes[i],i?4:3,i?gl.UNSIGNED_BYTE:gl.FLOAT,!!i,0,0);});
          gl.drawArrays(gl.LINES,0,cnt); } }
      const welds = data.fab && data.fab.robot ? data.fab.robot.welds : null;
      if(play.active && robFrac<1 && welds && welds.length) seg(dynP,dynC,[centre[0],centre[1],hi[2]+1.2],welds[Math.min(welds.length-1,Math.floor(robFrac*welds.length))].at,[242,158,36]);
    }
    const panelFrac = play.active ? Math.max(0, Math.min(1, (t-0.48)/0.32)) : 1;
    const scanFrac = play.active ? Math.max(0, Math.min(1, (t-0.80)/0.14)) : (play.dfm ? 1 : 0);
    const scanX = lo[0] + (hi[0]-lo[0]) * scanFrac;
    if(showPanels && panelFrac > 0) {
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1,1);
      const count = Math.ceil(extra.pSlices.length * panelFrac);
      const activeSlice = play.active && panelFrac < 1 ? extra.pSlices[Math.max(0,count-1)] : null;
      for(let g=0;g<groups.panels.length;g++){
        const group = groups.panels[g], dfmB = extra.dfmBufs[g], useDfm = play.dfm || scanFrac > 0;
        gl.bindBuffer(gl.ARRAY_BUFFER, group.buffers[0]); gl.vertexAttribPointer(attributes[0],3,gl.FLOAT,false,0,0);
        gl.bindBuffer(gl.ARRAY_BUFFER, group.buffers[1]); gl.vertexAttribPointer(attributes[1],4,gl.UNSIGNED_BYTE,true,0,0);
        gl.bindBuffer(gl.ARRAY_BUFFER, useDfm ? dfmB : group.buffers[2]); gl.vertexAttribPointer(attributes[2],4,gl.UNSIGNED_BYTE,true,0,0);
        if(!play.active) { gl.uniform1f(mode, (byProblem || play.dfm) ? 1 : 0); gl.drawArrays(gl.TRIANGLES, 0, group.count); }
        else for(let i=0;i<count;i++){
          const sl = extra.pSlices[i]; if(sl.g!==g) continue;
          gl.uniform1f(mode, (scanFrac > 0 && sl.cx <= scanX) || byProblem ? 1 : 0);
          gl.drawArrays(gl.TRIANGLES, sl.off, sl.cnt);
        }
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
      if(activeSlice) {
        const [ox,oy,oz]=extra.cellOrigin, [cw,cd,ch]=extra.cellSize, phase=(t*64)%1;
        const sx=ox+0.25+(cw-0.5)*phase, sy=oy+0.25+(cd-0.5)*(0.5+0.4*Math.sin(t*140)), sz=oz+ch*0.42;
        seg(dynP,dynC,[sx,oy,oz+ch],[sx,oy+cd,oz+ch],[232,162,38]);
        seg(dynP,dynC,[sx,sy,oz+ch],[sx,sy,sz+0.03],[244,192,48]);
        seg(dynP,dynC,[sx,sy,oz],[sx,sy,sz-0.03],[48,186,204]);
        seg(dynP,dynC,[sx,sy,sz+0.25],[activeSlice.cx,activeSlice.cy,activeSlice.cz],[48,186,204]);
      }
    }
    if(showPanels && (play.active ? panelFrac>=0.99 : play.edges)) batch(extra.edges, gl.LINES, dark?1:0);
    if(play.active && scanFrac>0 && scanFrac<1) {
      const y0=lo[1]-0.4, y1=hi[1]+0.4, z0=lo[2], z1=hi[2]+0.3, sc=[46,192,168];
      seg(dynP,dynC,[scanX,y0,z0],[scanX,y1,z0],sc); seg(dynP,dynC,[scanX,y0,z1],[scanX,y1,z1],sc);
      seg(dynP,dynC,[scanX,y0,z0],[scanX,y0,z1],sc); seg(dynP,dynC,[scanX,y1,z0],[scanX,y1,z1],sc);
    }
    drawDyn(dynP, dynC);
  }
  function setPlay(next) { Object.assign(play, next); }
  function draw(yaw,pitch,zoom,showFrame,showPanels,byProblem) {
    const box=canvas.getBoundingClientRect(), dpr=Math.min(devicePixelRatio||1,2);
    const w=Math.max(1,Math.round(box.width*dpr)), h=Math.max(1,Math.round(box.height*dpr));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    gl.viewport(0,0,w,h);
    const dark=play.dark!==null?play.dark:matchMedia('(prefers-color-scheme: dark)').matches;
    gl.clearColor(...(dark?[0.068,0.090,0.118,1]:[0.955,0.950,0.935,1]));
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const cy=Math.cos(yaw), sy=Math.sin(yaw), cp=Math.cos(pitch), sp=Math.sin(pitch);
    const scale=0.85*zoom, sx=scale*Math.min(1,h/w), sz=scale*Math.min(1,w/h);
    const tx=(play.active||play.robot)?-0.09:0;
    gl.uniformMatrix4fv(matrix,false,new Float32Array([
      cy*sx,-sy*sp*sz,-sy*cp/4,0, sy*sx,cy*sp*sz,cy*cp/4,0, 0,cp*sz,-sp/4,0, tx,0,0,1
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
    if(play.active||play.edges||play.robot||play.dfm||play.dark!==null) { drawPlayback(showFrame,showPanels,byProblem,dark); return; }
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1,1);
    if(showPanels) batch(groups.panels,gl.TRIANGLES);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    if(showFrame) batch(groups.frame,gl.LINES);
  }
  return {build,draw,setPlay};
}
`;
