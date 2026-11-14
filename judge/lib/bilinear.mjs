// Exact stationary-point reduction for distance to a bilinear face (roundoff
// excepted). Write S=a+b*u+c*v+e*u*v, w=a-q+c*v, t=b+e*v.
// For fixed v, u=-N/D, N=w.t, D=t.t. The interior squared distance is
// K-N²/D, K=w.w. Its derivative has numerator K'D²-2NN'D+N²D',
// a polynomial of degree at most five. Isolate ALL its roots on [0,1]
// between derivative roots; also test all four straight boundary segments.
// This measures faces, not a triangle approximation or parameter-matched gap.
import {add,sub,mul,dot,dist,pointSegDist} from './geom.mjs';
export const facePoint=(p,u,v)=>add(add(mul(p[0],(1-u)*(1-v)),mul(p[1],u*(1-v))),add(mul(p[2],u*v),mul(p[3],(1-u)*v)));
const plus=(a,b)=>Array.from({length:Math.max(a.length,b.length)},(_,i)=>(a[i]??0)+(b[i]??0));
const times=(a,b)=>{const c=Array(a.length+b.length-1).fill(0);a.forEach((x,i)=>b.forEach((y,j)=>{c[i+j]+=x*y;}));return c;};
const scale=(a,k)=>a.map(x=>x*k),derivative=a=>a.slice(1).map((x,i)=>x*(i+1));
const value=(a,t)=>a.reduceRight((n,x)=>n*t+x,0);
function roots(coefficients) {
  const a=[...coefficients],norm=Math.max(...a.map(Math.abs));if(!norm)return [];
  while(a.length>1&&Math.abs(a.at(-1))<=norm*1e-14)a.pop();
  if(a.length<2)return [];
  if(a.length===2){const t=-a[0]/a[1];return t>=0&&t<=1?[t]:[];}
  const cuts=[0,...roots(derivative(a)),1].sort((a,b)=>a-b),out=[];
  for(const t of cuts)if(Math.abs(value(a,t))<=norm*1e-12)out.push(t);
  for(let i=1;i<cuts.length;i++) {
    let lo=cuts[i-1],hi=cuts[i],fl=value(a,lo),fh=value(a,hi);if(fl*fh>=0)continue;
    for(let k=0;k<45;k++){const mid=(lo+hi)/2,f=value(a,mid);if(fl*f<=0){hi=mid;fh=f;}else{lo=mid;fl=f;}}
    out.push((lo+hi)/2);
  }
  return out;
}
export function faceDistance(p,q) {
  let best=Math.min(...p.map((a,k)=>pointSegDist(q,a,p[(k+1)%4])));
  const a=sub(p[0],q),b=sub(p[1],p[0]),c=sub(p[3],p[0]),e=add(sub(p[2],p[1]),sub(p[0],p[3]));
  const K=[dot(a,a),2*dot(a,c),dot(c,c)],N=[dot(a,b),dot(a,e)+dot(c,b),dot(c,e)],D=[dot(b,b),2*dot(b,e),dot(e,e)];
  const polynomial=plus(plus(times(derivative(K),times(D,D)),scale(times(times(N,derivative(N)),D),-2)),times(times(N,N),derivative(D)));
  for(const v of [0,1,...roots(polynomial),...roots(D)]) {
    const den=value(D,v),u=den>1e-24?-value(N,v)/den:0;
    if(u>=-1e-10&&u<=1+1e-10)best=Math.min(best,dist(facePoint(p,Math.max(0,Math.min(1,u)),v),q));
  }
  return best;
}
// The closest point itself, by the same reduction: { d, u, v } with facePoint(p, u, v) the point (fs-judge13). Candidates are
// the closest point of each of the four straight edges (u or v at 0 or 1, the other the clamped segment parameter) and the
// interior stationary points, each u clamped to [0, 1] (every candidate is a point of the face, so a clamped one can only
// lose); the first of the least distance wins, edges in the order v = 0, u = 1, v = 1, u = 0.
export function faceClosest(p,q) {
  let best={d:Infinity,u:0,v:0};
  const take=(u,v)=>{const d=dist(facePoint(p,u,v),q);if(d<best.d)best={d,u,v};};
  for(const [a,b,at] of [[p[0],p[1],t=>[t,0]],[p[1],p[2],t=>[1,t]],[p[3],p[2],t=>[t,1]],[p[0],p[3],t=>[0,t]]]) {
    const ab=sub(b,a),ll=dot(ab,ab),t=ll>0?Math.max(0,Math.min(1,dot(sub(q,a),ab)/ll)):0;take(...at(t));
  }
  const a=sub(p[0],q),b=sub(p[1],p[0]),c=sub(p[3],p[0]),e=add(sub(p[2],p[1]),sub(p[0],p[3]));
  const K=[dot(a,a),2*dot(a,c),dot(c,c)],N=[dot(a,b),dot(a,e)+dot(c,b),dot(c,e)],D=[dot(b,b),2*dot(b,e),dot(e,e)];
  const polynomial=plus(plus(times(derivative(K),times(D,D)),scale(times(times(N,derivative(N)),D),-2)),times(times(N,N),derivative(D)));
  for(const v of [0,1,...roots(polynomial),...roots(D)]) {
    const den=value(D,v);take(Math.max(0,Math.min(1,den>0?-value(N,v)/den:0)),v);
  }
  return best;
}
