// A cap substitutes a plane for the omitted meridian. For an arc of radius R
// at the ring, the permitted natural crown is s=R-sqrt(R²-r²); a straight
// segment has zero sagitta. Add the fabrication tolerance, then use the existing
// deviation ramp. Profile extrema and radius crossings bound the omitted skin
// exactly: line endpoints, arc endpoints, x=r crossings, and horizontal tangents.
import { ramp } from '../../lib/api.mjs';
import { profileSegments } from '../../lib/geom.mjs';
import { crownOf, crownRing, profileParam } from '../../lib/skin.mjs';
export default { id: 'crown-cap', run(d, ctx) {
  const crown = crownOf(d, ctx.thresholds.frame); if (!crown.candidate) return null;
  if (!crown.cap) return { score: 0, evidence: { missing: true }, fix: 'provide a crown cap on the crown ring' };
  const ring = crownRing(d, ctx.thresholds.frame.node_tol_m), segments = profileSegments(d.surface), at = profileParam([ring.r, ring.z], segments).s;
  let before = 0, R = Infinity, departure = 0;
  for (const g of segments) {
    if (at >= before - 1e-9 && at <= before + g.length + 1e-9) R = g.type === 'arc' ? g.radius : Infinity;
    before += g.length; const points = [g.a, g.b];
    if (g.type === 'line') { if ((g.a[0]-ring.r)*(g.b[0]-ring.r) < 0) { const f=(ring.r-g.a[0])/(g.b[0]-g.a[0]); points.push([ring.r,g.a[1]+f*(g.b[1]-g.a[1])]); } }
    else {
      const theta = [Math.PI/2, 3*Math.PI/2], q = (ring.r-g.c[0])/g.radius;
      if (Math.abs(q) <= 1) theta.push(Math.acos(q), -Math.acos(q));
      for (const t of theta) for (let k=-2;k<=2;k++) { const a=t+k*2*Math.PI, f=(a-g.t0)/g.sweep; if (f>=0 && f<=1) points.push([g.c[0]+g.radius*Math.cos(a),g.c[1]+g.radius*Math.sin(a)]); }
    }
    for (const p of points) if (p[0] <= ring.r + 1e-9) departure = Math.max(departure, Math.abs(p[1]-crown.cap.disc.centre[2]));
  }
  const sagitta = Number.isFinite(R) && ring.r < R ? R-Math.sqrt(R*R-ring.r*ring.r) : 0, allowance = sagitta + ctx.lim('cladding.surface_tolerance_m');
  return { score: ramp(departure/allowance, ctx.params.bad_ratio, 1), evidence: { departure_m: departure, allowance_m: allowance, meridian_radius_m: Number.isFinite(R) ? R : null, radius_m: ring.r }, fix: departure > allowance ? 'retain the requested crown surface instead of covering it with a flat cap' : '' };
} };
