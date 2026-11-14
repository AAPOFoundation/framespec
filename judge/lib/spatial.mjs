// Deterministic AABB broad phase. Every box occupies every intersected grid
// cell; exact box overlap filters candidates. No contact or distance predicate
// is approximated. Sorting the surviving indexes restores original loop order. Cells are keyed by an integer hash of their
// coordinates: two cells sharing a key only add candidates, which the exact overlap filter and the Set remove again.
export const boundsOf=(points,pad=0)=>({lo:[0,1,2].map(k=>Math.min(...points.map(p=>p[k]))-pad),hi:[0,1,2].map(k=>Math.max(...points.map(p=>p[k]))+pad)});
export const boxesOverlap=(a,b)=>a.lo.every((x,k)=>x<=b.hi[k]&&b.lo[k]<=a.hi[k]);
export function boxIndex(boxes, size=.25) {
  const cells=new Map(),large=[];
  const range=b=>({lo:b.lo.map(x=>Math.floor(x/size)),hi:b.hi.map(x=>Math.floor(x/size))});
  const count=r=>r.hi.reduce((p,x,k)=>p*(x-r.lo[k]+1),1);
  const visit=(r,fn)=>{for(let i=r.lo[0];i<=r.hi[0];i++)for(let j=r.lo[1];j<=r.hi[1];j++)for(let k=r.lo[2];k<=r.hi[2];k++)fn(((i*73856093)^(j*19349663)^(k*83492791))|0);};
  boxes.forEach((b,i)=>{const r=range(b);if(count(r)>4096){large.push(i);return;}visit(r,key=>{const a=cells.get(key)??[];a.push(i);cells.set(key,a);});});
  return b=>{const r=range(b),found=new Set(large);if(count(r)>4096)boxes.forEach((_,i)=>found.add(i));else visit(r,key=>{for(const i of cells.get(key)??[])found.add(i);});return [...found].filter(i=>boxesOverlap(b,boxes[i])).sort((a,b)=>a-b);};
}
export function segmentRecords(lines,pad=0) {
  return lines.flatMap((line,member)=>line.slice(1).map((b,k)=>({a:line[k],b,member,k:k+1,...boundsOf([line[k],b],pad)})));
}
