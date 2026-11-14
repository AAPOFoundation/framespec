// A flat cap's sagitta R-sqrt(R²-r²) describes ONLY a circular crown whose
// meridian circle is centred on the axis and continues to its horizontal tip.
// An off-axis circle (gothic/dimple) or a changed segment/spire is not that
// geometry. Such crowns get tolerance t alone. Even a circular crown gets the
// allowance only at slope asin(r/R) <= the explicit, owner-unset 15° placeholder.
// Locate the omitted interval by meridian station: unrelated vase base points
// cannot contribute. Endpoints and horizontal arc tangents bound its height.
//
// "Centred on the axis" within tolerance (fs-judge8). Typed numbers put an arc's centre a little off the axis: a radius
// rounded to 1 mm moves it about 0.1 mm, a ring joint typed to three decimals about 1.1 mm. Let the omitted arc have
// radius R and centre (e, cz) and meet the ring at radius r, ring slope θ = asin(r/R). Its highest point above the ring
// plane (the departure the loop below measures) is
//   e > 0:  R − sqrt(R² − (r − e)²)                 (the peak at x = e lies inside the omitted interval)
//   e < 0:  sqrt(R² − e²) − sqrt(R² − (r + |e|)²)   (highest on the axis)
// against the axis-centred sagitta s = R − sqrt(R² − r²). The slope of sqrt(R² − x²) is x / sqrt(R² − x²) = tan φ, so by the
// mean value theorem |departure − s| ≤ |e| tan θe + e²/R with θe = asin((r + |e|)/R). With several omitted arcs joined end to
// end, each centred within e of the axis and of radius within δ of R, the vertical gap from the axis-centred arc of radius R
// through the ring point is the integral over the run r of the slope difference, and d(tan φ)/dx = 1/(R cos³φ),
// d(tan φ)/dR = −sin φ/(R cos³φ): gap ≤ sin θe (e + δ sin θe)/cos³θe, plus |1/cos θ − 1| δ for taking s from one arc's R.
// Centre heights need no test of their own for this bound (the arcs are continuous), but are compared within k t as the
// product compares them, which can withhold the allowance from a chain of arcs the bound would admit.
// At the 15° limit with e = δ = k t: (0.2872 + 0.0743 + 0.0353) k t = 0.397 k t (0.40 k t with θe a little above 15°),
// within the surface tolerance t for k ≤ 2.5.
// This row uses k = 2.5 (fs-judge10, the orchestrator's ruling on review s8 finding 2), which equals the product's
// CROWN_AXIS_CENTRE_TOLERANCE_FACTOR (packages/core/src/modules/framing/crown-report.ts, fs-fix9), so frame_set refuses exactly
// the crowns this row rejects. At t = 5 mm a centre may then lie 12.5 mm off the axis. Written out at e = δ = 12.5 mm, with
// R = r / sin 15° and θe = asin((r + e)/R), the single-arc bound |e| tan θe + e²/R is at most 3.52 mm (0.70 t, at R = 2 m) for R
// from 2 to 20 m. The two-arc chain bound, with radii that also differ by the full k t, is 5.24 mm at R = 2 m (θe 15.4°),
// 5.02 mm at R = 9.083 m and 4.99 mm at R = 20 m, so "0.40 k t" above is rounded and k = 2.5 is the edge of the derivation
// rather than inside it: the excess over t is at most 0.24 mm and needs two or more off-centre arcs whose radii differ by
// 12.5 mm. The departure this row compares is measured, not taken from the bound, so the allowance s + t is never exceeded;
// the bound only says that a crown granted it is the axis-centred spherical cap to within about t.
// The cases at 12.4 mm (granted) and 12.6 mm (withheld) pin the line. Typed numbers that k = 1 refused now pass: the
// review's R 7.3 dome on a 4 m base and 1.2 m rise (exact R 7.2667, centre 10.0 mm off; departure 35.7 mm against the
// sagitta 34.7 mm plus 5 mm, at a 0.711 m ring) and the 5 m hemisphere split at a ring joint typed [0.7112, 4.95] (centre 5.84 mm off; departure
// 50.0 mm against 50.8 mm plus 5 mm). The review's vase (e = 0.158 m), the gothic crown (e = −0.3 m), the dimple (e = 1 m) and
// a seeded crown 13 mm off stay outside it. fixtures/judge8-audit.mjs and fixtures/judge10-audit.mjs check the bound and
// these figures against this row's own measure.
import { ramp } from '../../lib/api.mjs';
import { profileSegments } from '../../lib/geom.mjs';
import { crownOf, crownRing, profileAt, profileParam } from '../../lib/skin.mjs';
const CENTRE_FACTOR=2.5;   // k above: the axis-centre, radius and centre-height tolerance in multiples of the surface tolerance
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
  const g=omitted[0],R=g?.type==='arc'?g.radius:Infinity,tol=ctx.lim('cladding.surface_tolerance_m'),centred=CENTRE_FACTOR*tol;
  const offset=omitted.reduce((n,q)=>Math.max(n,q.type==='arc'?Math.abs(q.c[0]):Infinity),0);
  const circular=omitted.length>0&&omitted.every(q=>q.type==='arc'&&Math.abs(q.c[0])<=centred&&Math.abs(q.radius-R)<=centred&&Math.abs(q.c[1]-g.c[1])<=centred);
  const slope=Number.isFinite(R)&&ring.r<=R?Math.asin(ring.r/R)*180/Math.PI:90;
  const flat=circular&&slope<=ctx.thresholds.frame.crown_flat_slope_max_deg;
  const allowance=(flat?R-Math.sqrt(R*R-ring.r*ring.r):0)+tol;
  return {score:ramp(departure/allowance,ctx.params.bad_ratio,1),evidence:{departure_m:departure,allowance_m:allowance,meridian_radius_m:Number.isFinite(R)?R:null,centre_offset_m:Number.isFinite(offset)?offset:null,radius_m:ring.r,slope_deg:slope,flat_crown:flat},fix:departure>allowance?'retain the requested crown surface instead of covering it with a flat cap':''};
} };
