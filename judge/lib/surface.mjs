// surface.mjs: one entry for the three surface kinds. extrude and revolve are measured exactly from their profile (geom.mjs);
// patch is the free-form kind, measured through the judge's B-spline evaluator (patch.mjs).
import { add, dist, mul, panelGeom, profileSegments, sagitta, surfaceArea, surfaceDist } from './geom.mjs';
import { patchArea, patchPoint } from './patch.mjs';
export const areaOf = surface => (surface?.kind === 'patch' ? patchArea(surface) : surfaceArea(surface));
export function readSurface(surface) {   // throws when the surface cannot be read; returns what deviationOf needs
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
export function deviationOf(surface, panel, segments) {
  if (surface.kind === 'patch') {   // compared at matching parameters across the panel's uv rectangle
    const uv = panel.uv; if (!Array.isArray(uv) || uv.length !== 4) throw Error(`panel ${panel.id}: on a patch surface a panel needs uv [u0, v0, u1, v1]`);
    const at = (s, t) => patchPoint(surface, uv[0] + (uv[2] - uv[0]) * s, uv[1] + (uv[3] - uv[1]) * t); let worst = 0;
    if (panel.kind === 'double') { const g = panel.grid, n = g.length - 1, m = g[0].length - 1; for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) worst = Math.max(worst, dist(g[i][j], at(i / n, j / m))); }
    else { const c = panel.corners; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) { const s = i / 4, t = j / 4;
      const flat = add(add(mul(c[0], (1 - s) * (1 - t)), mul(c[1], s * (1 - t))), add(mul(c[2], s * t), mul(c[3], (1 - s) * t))); worst = Math.max(worst, dist(flat, at(s, t))); } }
    return worst;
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
