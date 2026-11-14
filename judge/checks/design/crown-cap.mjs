// A flat cap's sagitta R-sqrt(R²-r²) describes ONLY a circular crown whose
// meridian circle is centred on the axis and continues to its horizontal tip.
// An off-axis circle (gothic/dimple) or a changed segment/spire is not that
// geometry. Such crowns get tolerance t alone. Even a circular crown gets the
// allowance only at slope asin(r/R) <= the explicit, owner-unset 15° placeholder.
// Locate the omitted interval by meridian station: unrelated vase base points
// cannot contribute. Endpoints and horizontal arc tangents bound its height.
import { ramp } from '../../lib/api.mjs';
import { profileSegments } from '../../lib/geom.mjs';
import { crownOf, crownRing, profileAt, profileParam } from '../../lib/skin.mjs';
export default { id: 'crown-cap', run(d, ctx) {
  const crown = crownOf(d, ctx.thresholds.frame); if (!crown.candidate) return null;
  if (!crown.cap) return { score: 0, evidence: { missing: true }, fix: 'provide a crown cap on the crown ring' };
  const ring=crownRing(d,ctx.thresholds.frame.node_tol_m),segments=profileSegments(d.surface),at=profileParam([ring.r,ring.z],segments).s;
  const total=segments.reduce((n,g)=>n+g.length,0),ends=[];
  if(Math.abs(segments[0].a[0])<=ctx.thresholds.frame.node_tol_m)ends.push(0);
  if(Math.abs(segments.at(-1).b[0])<=ctx.thresholds.frame.node_tol_m)ends.push(total);
  const end=ends.sort((a,b)=>Math.abs(a-at)-Math.abs(b-at))[0],lo=Math.min(at,end),hi=Math.max(at,end);
  const z=crown.cap.disc.centre[2];let departure=0,before=0;const omitted=[];
  for(const g of segments) {
    const a=Math.max(before,lo),b=Math.min(before+g.length,hi);
    if(b>a+1e-9) {
      omitted.push(g);
      const points=[profileAt(segments,a),profileAt(segments,b)];
      if(g.type==='arc')for(const t of [Math.PI/2,3*Math.PI/2])for(let k=-2;k<=2;k++) {
        const angle=t+k*2*Math.PI,f=(angle-g.t0)/g.sweep,station=before+f*g.length;
        if(f>=0&&f<=1&&station>=a&&station<=b)points.push([g.c[0]+g.radius*Math.cos(angle),g.c[1]+g.radius*Math.sin(angle)]);
      }
      for(const p of points)departure=Math.max(departure,Math.abs(p[1]-z));
    }
    before+=g.length;
  }
  const g=omitted[0],R=g?.type==='arc'?g.radius:Infinity;
  const circular=omitted.length>0&&omitted.every(q=>q.type==='arc'&&Math.abs(q.c[0])<1e-9&&Math.abs(q.radius-R)<1e-9&&Math.abs(q.c[1]-g.c[1])<1e-9);
  const slope=Number.isFinite(R)&&ring.r<=R?Math.asin(ring.r/R)*180/Math.PI:90;
  const flat=circular&&slope<=ctx.thresholds.frame.crown_flat_slope_max_deg;
  const allowance=(flat?R-Math.sqrt(R*R-ring.r*ring.r):0)+ctx.lim('cladding.surface_tolerance_m');
  return {score:ramp(departure/allowance,ctx.params.bad_ratio,1),evidence:{departure_m:departure,allowance_m:allowance,meridian_radius_m:Number.isFinite(R)?R:null,radius_m:ring.r,slope_deg:slope,flat_crown:flat},fix:departure>allowance?'retain the requested crown surface instead of covering it with a flat cap':''};
} };
