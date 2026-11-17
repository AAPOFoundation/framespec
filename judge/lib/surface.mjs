// surface.mjs: one entry for the three surface kinds. extrude and revolve are measured exactly from their profile (geom.mjs);
// patch is the free-form kind, measured through the judge's B-spline evaluator (patch.mjs).
// Patch cylinder contract (owner, 14 Nov 2026): arc_mid is the half-arc-length
// point on corner 0 -> corner 1. Their circumcircle fixes both radius and arc
// side, including major arcs; the opposite edge is translated along rulings.
// radius_m must agree within surface tolerance. Without arc_mid the fallback
// is the flat chord, conservatively. Revolve/extrude measurements are unchanged.
import { add, arc3, dist, dot, len, mul, sub, panelCorners, panelGeom, profileSegments, sagitta, surfaceArea, surfaceDist } from './geom.mjs';
import { patchArea, patchPoint } from './patch.mjs';
import { closestPatch } from './patch-search.mjs';
import { cageClosestNear, cageMeasure, cageSkin, panelFace } from './cage.mjs';
// fs-judge20: a cage is read as the limit surface of its replayed inputs (lib/cage.mjs cageSkin), its area by the judge's
// quadrature (cageMeasure), and a panel on it inside its own face's parameter rectangle (contract section 6: face and uv);
// fs-judge22: a point found on that rectangle's edge is searched on over its face and the face's one-ring (cageClosestNear).
export const areaOf = surface => (surface?.kind === 'patch' ? patchArea(surface) : surface?.kind === 'cage' ? cageMeasure(surface).area_m2 : surfaceArea(surface));
export function readSurface(surface) {   // throws when the surface cannot be read; returns what deviationOf needs
  if (surface?.kind === 'cage') { cageSkin(surface); return null; }
  if (surface?.kind === 'patch') { if (!(surface.control?.length >= 4 && surface.control.every(r => r.length >= 4 && r.length === surface.control[0].length))) throw Error('a patch needs control: 4 x 4 or more points'); return null; }
  return profileSegments(surface);
}
// The profile segment a panel lies on: the one that keeps all four of its corners nearest, judged by the corner farthest from
// it. One corner cannot decide this: a corner on a joint between two segments belongs to both, and which of the two is nearer
// is then a matter of rounding. (Found by the fs-panel builder, 12 Nov 2026: a haunch piece starting on a tangent joint was
// compared with the crown's radius.)
export function segmentOf(surface, corners, segments) {
  let best = null, least = Infinity;
  for (const s of segments) { const far = Math.max(...corners.map(p => surfaceDist(surface, p, [s]).dist)); if (far < least) { least = far; best = s; } }
  return best;
}
// Largest distance between a panel and the surface it stands for.
// On a cage, `beyond` (default 0: every point) is the reading past which a point is searched beyond its own rectangle (cageClosestNear).
export function deviationOf(surface, panel, segments, beyond = 0) {
  if (surface.kind === 'cage') {
    const { K, f, uv } = panelFace(surface, panel), domain = [Math.max(0, uv[0] - 1e-6), Math.max(0, uv[1] - 1e-6), Math.min(1, uv[2] + 1e-6), Math.min(1, uv[3] + 1e-6)];
    const target = [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]];
    let worst = Math.max(...panelCorners(panel).map((p, k) => dist(p, K.point(f, ...target[k]))));
    const c = panel.corners, grid = panel.kind === 'double' ? panel.grid : [[c[0], c[3]], [c[1], c[2]]], n = grid.length - 1, m = grid[0].length - 1, divisions = panel.kind === 'double' ? 2 : 4;
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) for (let a = 0; a <= divisions; a++) for (let b = 0; b <= divisions; b++) { const s = a / divisions, t = b / divisions;
      const p = add(add(mul(grid[i][j], (1 - s) * (1 - t)), mul(grid[i + 1][j], s * (1 - t))), add(mul(grid[i + 1][j + 1], s * t), mul(grid[i][j + 1], (1 - s) * t)));
      worst = Math.max(worst, cageClosestNear(surface, p, f, domain, [uv[0] + (uv[2] - uv[0]) * (i + s) / n, uv[1] + (uv[3] - uv[1]) * (j + t) / m], beyond).d); }
    return worst < 1e-10 ? 0 : worst;
  }
  if (surface.kind === 'patch') {
    const uv = panel.uv; if (!Array.isArray(uv) || uv.length !== 4) throw Error(`panel ${panel.id}: on a patch surface a panel needs uv [u0, v0, u1, v1]`);
    if (!uv.every(Number.isFinite) || uv[0] < 0 || uv[1] < 0 || uv[2] > 1 || uv[3] > 1 || uv[0] >= uv[2] || uv[1] >= uv[3]) throw Error('invalid panel uv rectangle');
    // A 1e-6 parameter margin admits roundoff, not a neighbouring cell. Pin
    // corners separately to their own uv corners so claims cannot fake coverage.
    const domain = [Math.max(0,uv[0]-1e-6),Math.max(0,uv[1]-1e-6),Math.min(1,uv[2]+1e-6),Math.min(1,uv[3]+1e-6)];
    const corners = panelCorners(panel), target = [[uv[0],uv[1]],[uv[2],uv[1]],[uv[2],uv[3]],[uv[0],uv[3]]];
    let worst = Math.max(...corners.map((p,k)=>dist(p,patchPoint(surface,...target[k]))));
    const cylinder = panel.kind === 'cylinder' && panel.arc_mid ? patchCylinder(panel) : panel.kind === 'cone' ? patchCone(panel) : null;
    if (cylinder) worst = Math.max(worst, cylinder.error);
    const c = panel.corners, grid = panel.kind === 'double' ? panel.grid : [[c[0],c[3]],[c[1],c[2]]];
    const n = grid.length-1, m = grid[0].length-1, divisions = panel.kind === 'double' ? 2 : 4;
    for (let i=0;i<n;i++) for(let j=0;j<m;j++) for(let a=0;a<=divisions;a++) for(let b=0;b<=divisions;b++) {
      const s=a/divisions,t=b/divisions;
      const p = cylinder ? cylinder.point(s,t) : add(add(mul(grid[i][j],(1-s)*(1-t)),mul(grid[i+1][j],s*(1-t))),add(mul(grid[i+1][j+1],s*t),mul(grid[i][j+1],(1-s)*t)));
      const hint=[uv[0]+(uv[2]-uv[0])*(i+s)/n,uv[1]+(uv[3]-uv[1])*(j+t)/m];
      worst=Math.max(worst,closestPatch(surface,p,hint,1e-7,domain).d);
    }
    return worst < 1e-10 ? 0 : worst;
  }
  const points = panel.kind === 'double' ? panel.grid.flat() : panelGeom(panel).samples; let worst = 0;
  for (const p of points) worst = Math.max(worst, surfaceDist(surface, p, segments).dist);
  if (panel.kind === 'cylinder') { const chord = dist(panel.corners[0], panel.corners[1]), near = segmentOf(surface, panel.corners, segments);
    // A vertical profile line revolved about z is a cylinder: its rulings are vertical and its curved edges are
    // circles in plan, of radius |profile.x|. An extrusion instead curves in the profile plane. For chord c the
    // departure is the difference of sagittas R - sqrt(R^2 - c^2/4), zero when the two radii agree.
    const radius = surface.kind === 'revolve' && near?.type === 'line' && Math.abs(near.a[0] - near.b[0]) < 1e-9
      ? Math.abs(near.a[0]) : near?.type === 'arc' ? near.radius : Infinity;
    worst = Math.max(worst, Math.abs(sagitta(panel.radius_m, chord) - sagitta(radius, chord))); }
  return worst;
}

// Circle geometry, including a check that arc_mid really bisects the arc and
// rulings translate it without shear. The radius claim is a distance error in
// the surface-deviation row, measured against the same fabrication tolerance.
export function patchCylinder(panel) {
  const [a,b,c,d] = panel.corners, g = arc3(a,panel.arc_mid,b);
  if (!g.centre || !(panel.radius_m > 0)) throw Error('patch cylinder needs a noncollinear arc_mid and positive radius_m');
  const ruling = sub(d,a), other = sub(c,b);
  const point=(s,t)=>add(add(g.centre,add(mul(g.u,g.radius*Math.cos(g.angle*s)),mul(g.v,g.radius*Math.sin(g.angle*s)))),mul(ruling,t));
  const error=Math.max(Math.abs(g.radius-panel.radius_m),dist(point(.5,0),panel.arc_mid),dist(ruling,other),Math.abs(dot(ruling,g.u)),Math.abs(dot(ruling,g.v)));
  return {point,error,radius:g.radius};
}

export function patchCornerDeviation(surface,panel) {
  try {
    if(surface?.kind==='cage'){const {K,f,uv}=panelFace(surface,panel);return Math.max(...panelCorners(panel).map((p,k)=>dist(p,K.point(f,...[[uv[0],uv[1]],[uv[2],uv[1]],[uv[2],uv[3]],[uv[0],uv[3]]][k]))));}
    const uv=panel.uv;if(!Array.isArray(uv)||uv.length!==4||!uv.every(Number.isFinite)||uv[0]<0||uv[1]<0||uv[2]>1||uv[3]>1||uv[0]>=uv[2]||uv[1]>=uv[3])return Infinity;
    return Math.max(...panelCorners(panel).map((p,k)=>dist(p,patchPoint(surface,...[[uv[0],uv[1]],[uv[2],uv[1]],[uv[2],uv[3]],[uv[0],uv[3]]][k]))));
  } catch {return Infinity;}
}

// Existing cone records use the z axis and the short angular sweep, as in
// panelGeom's development. Heights/radii interpolate along straight rulings;
// this representation therefore fixes the curved edges without another field.
export function patchCone(panel) {
  const [a,b,c,d]=panel.corners,r0=Math.hypot(a[0],a[1]),r1=Math.hypot(d[0],d[1]),theta=Math.atan2(a[1],a[0]);
  let turn=Math.atan2(b[1],b[0])-theta;while(turn>Math.PI)turn-=2*Math.PI;while(turn< -Math.PI)turn+=2*Math.PI;
  const point=(u,v)=>{const r=r0*(1-v)+r1*v,t=theta+turn*u;return [r*Math.cos(t),r*Math.sin(t),a[2]*(1-v)+d[2]*v];};
  return {point,error:Math.max(dist(point(1,0),b),dist(point(1,1),c))};
}
