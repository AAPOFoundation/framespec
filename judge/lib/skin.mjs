// skin.mjs: questions about the skin that the frame and panel rows of hardening 3 ask: how far a point is from it, where
// its edges run, whether it crosses or folds over itself, where a panel sits in its parameters, and the crown opening of a
// roof of revolution whose frame ends in a ring. Extrude and revolve are read from the profile; a patch through patch.mjs.
import { cross, dist, dot, len, memberGeom, panelGeom, pointLineDist, profileSegments, sub, surfaceDist } from './geom.mjs';
import { patchPoint } from './patch.mjs';
import { segSeg } from './frame.mjs';
import { netCrossings } from './intersections.mjs';
import { cageClosest, cageCreaseLines, cageCrossing, cageEdgeLoops, cageSkin } from './cage.mjs';
const TAU = 2 * Math.PI, OFF = (3 - Math.sqrt(5)) / 2;
// Points [x, z] along the profile, n chords to an arc; and the profile point at length s from its start.
export function profilePoints(segments, n = 24) {
  const out = [segments[0].a];
  for (const s of segments) { if (s.type === 'line') out.push(s.b); else for (let k = 1; k <= n; k++) { const t = s.t0 + s.sweep * k / n; out.push(k === n ? s.b : [s.c[0] + s.radius * Math.cos(t), s.c[1] + s.radius * Math.sin(t)]); } }
  return out;
}
export function profileAt(segments, s) {
  let left = s; for (const g of segments) { if (left <= g.length || g === segments.at(-1)) { const f = Math.max(0, Math.min(1, left / g.length));
    if (g.type === 'line') return [g.a[0] + (g.b[0] - g.a[0]) * f, g.a[1] + (g.b[1] - g.a[1]) * f]; const t = g.t0 + g.sweep * f; return [g.c[0] + g.radius * Math.cos(t), g.c[1] + g.radius * Math.sin(t)]; } left -= g.length; }
}
// Length along the profile at the profile point nearest to q = [x, z], and the distance to it.
export function profileParam(q, segments) {
  let best = { dist: Infinity, s: 0 }, before = 0;
  for (const g of segments) { let f, d;
    if (g.type === 'line') { const ab = [g.b[0] - g.a[0], g.b[1] - g.a[1]]; f = Math.max(0, Math.min(1, ((q[0] - g.a[0]) * ab[0] + (q[1] - g.a[1]) * ab[1]) / (g.length * g.length))); d = Math.hypot(q[0] - g.a[0] - ab[0] * f, q[1] - g.a[1] - ab[1] * f); }
    else { const sign = Math.sign(g.sweep) || 1, span = Math.abs(g.sweep); let delta = (Math.atan2(q[1] - g.c[1], q[0] - g.c[0]) - g.t0) * sign; delta = ((delta % TAU) + TAU) % TAU;
      if (delta > span) delta = delta - span < TAU - delta ? span : 0;   // beyond the arc: its nearer end
      f = delta / span; const t = g.t0 + g.sweep * f; d = Math.hypot(q[0] - g.c[0] - g.radius * Math.cos(t), q[1] - g.c[1] - g.radius * Math.sin(t)); }
    if (d < best.dist) best = { dist: d, s: before + g.length * f }; before += g.length; }
  return best;
}
// Nearest point of a patch to p: the nearest node of a 25 x 25 lattice, then a 5 x 5 pattern search around the best found.
const lattices = new WeakMap();
export function patchNearest(surface, p) {
  let grid = lattices.get(surface); if (!grid) { grid = []; for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) grid.push({ u: i / 24, v: j / 24, at: patchPoint(surface, i / 24, j / 24) }); lattices.set(surface, grid); }
  let best = { d: Infinity }; for (const g of grid) { const d = dist(p, g.at); if (d < best.d) best = { d, u: g.u, v: g.v }; }
  let step = 1 / 48;   // pattern search: keep the step while it finds a nearer point, halve it when it does not
  for (let round = 0; round < 200 && step > 1e-6; round++) { const c = best;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const u = Math.max(0, Math.min(1, c.u + i * step / 2)), v = Math.max(0, Math.min(1, c.v + j * step / 2)), d = dist(p, patchPoint(surface, u, v)); if (d < best.d) best = { d, u, v }; }
    if (best === c) step /= 2; }
  return best;
}
export const skinDist = (surface, p, segments) => (surface.kind === 'patch' ? patchNearest(surface, p).d : surface.kind === 'cage' ? cageClosest(surface, p).d : surfaceDist(surface, p, segments).dist);
// The edges of the skin as polylines: the two ends and the two eaves of an extrusion; the first and last parallels of a
// roof of revolution (and its two end meridians when it does not close); the four sides of a patch.
export function edgeLines(surface) {
  if (surface.kind === 'cage') return cageEdgeLoops(surface).flat();   // fs-judge20: the boundary edges of the cage, as limit polylines
  if (surface.kind === 'patch') { const n = 48, side = f => Array.from({ length: n + 1 }, (_, k) => patchPoint(surface, ...f(k / n))); return [side(t => [0, t]), side(t => [1, t]), side(t => [t, 0]), side(t => [t, 1])]; }
  const segments = profileSegments(surface), pts = profilePoints(segments), a = pts[0], b = pts.at(-1);
  if (surface.kind === 'extrude') { const L = surface.length_m; return [pts.map(q => [q[0], 0, q[1]]), pts.map(q => [q[0], L, q[1]]), [[a[0], 0, a[1]], [a[0], L, a[1]]], [[b[0], 0, b[1]], [b[0], L, b[1]]]]; }
  const turn = (surface.sweep_deg ?? 360) * Math.PI / 180, ring = q => Array.from({ length: 97 }, (_, k) => [q[0] * Math.cos(turn * k / 96), q[0] * Math.sin(turn * k / 96), q[1]]), out = [a, b].filter(q => q[0] > 1e-9).map(ring);
  if (turn < TAU - 1e-9) out.push(pts.map(q => [q[0], 0, q[1]]), pts.map(q => [q[0] * Math.cos(turn), q[0] * Math.sin(turn), q[1]]));
  return out;
}
// fs-judge31 (review s19 finding 2): the folds the surface itself defines, as polylines: on a cage its declared creases
// (lib/cage.mjs cageCreaseLines); on a profile surface every joint of the profile at which the tangent turns by more than
// `kinkDeg` (frame.kink_deg, the angle past which the judge already reads two members as two lines), carried round the axis
// as a parallel of 97 points (a revolve) or along y as a straight line (an extrusion); a patch has none (it is smooth). Never
// the dihedral between panels' mean planes: an honest cage's rounded corners turn up to 36 degrees between neighbouring
// panels and are not folds, and honest smooth skins carry bare seams of 9 to 10 degrees (review s19 section 3a).
export function foldLines(surface, kinkDeg) {
  if (surface.kind === 'cage') return cageCreaseLines(surface);
  if (surface.kind !== 'revolve' && surface.kind !== 'extrude') return [];
  const segments = profileSegments(surface), cosK = Math.cos(kinkDeg * Math.PI / 180), out = [];
  const tangent = (g, end) => { if (g.type === 'line') { const l = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]); return [(g.b[0] - g.a[0]) / l, (g.b[1] - g.a[1]) / l]; }
    const t = g.t0 + (end ? g.sweep : 0), sg = Math.sign(g.sweep) || 1; return [-Math.sin(t) * sg, Math.cos(t) * sg]; };
  const joints = []; for (let i = 1; i < segments.length; i++) joints.push([segments[i - 1], segments[i]]);
  const first = segments[0], last = segments.at(-1); if (segments.length > 1 && Math.hypot(first.a[0] - last.b[0], first.a[1] - last.b[1]) < 1e-9) joints.push([last, first]);
  const turn = (surface.sweep_deg ?? 360) * Math.PI / 180;
  for (const [g, h] of joints) { const u = tangent(g, true), v = tangent(h, false); if (u[0] * v[0] + u[1] * v[1] >= cosK) continue; const q = h.a;
    if (surface.kind === 'extrude') out.push([[q[0], 0, q[1]], [q[0], surface.length_m, q[1]]]);
    else if (q[0] > 1e-9) out.push(Array.from({ length: 97 }, (_, k) => [q[0] * Math.cos(turn * k / 96), q[0] * Math.sin(turn * k / 96), q[1]])); }
  return out;
}
export const edgeDist = (surface, p, lines = edgeLines(surface)) => Math.min(...lines.map(l => pointLineDist(p, l)));
// A profile is tested chord against chord (arcs in 24 chords); a revolve also against its axis. A patch is
// tested at eight subdivisions per cubic knot span, at least 16 in each axis. Its control net is tested too: intersecting net faces are a reversal of
// orientation, even when B-spline averaging hides the fold (the validator's fold). Negative z normals and
// backwards steps alone are not faults: a lip or curled edge rotates continuously without crossing itself.
// net_back is retained as a descriptive measure for existing callers; it no longer controls the score.
export function selfCrossing(surface) {
  if (surface.kind === 'cage') return cageCrossing(surface);   // fs-judge20: the level-3 limit mesh, and the recorded cage's orientation
  if (surface.kind === 'patch') { const nu = Math.max(16, 8 * (surface.control.length - 3)), nv = Math.max(16, 8 * (surface.control[0].length - 3)), P = Array.from({ length: nu + 1 }, (_, i) => Array.from({ length: nv + 1 }, (_, j) => patchPoint(surface, i / nu, j / nv)));
    const { crossings, at } = netCrossings(P), net = netCrossings(surface.control);
    // the control net itself: a step along a row or column that runs against that row's or column's overall direction
    const c = surface.control, xyz = p => [p[0], p[1], p[2]]; let steps = 0, back = 0;
    const run = pts => { const whole = sub(pts.at(-1), pts[0]); for (let k = 1; k < pts.length; k++) { steps++; if (dot(sub(pts[k], pts[k - 1]), whole) < 0) back++; } };
    for (const row of c) run(row.map(xyz)); for (let j = 0; j < c[0].length; j++) run(c.map(row => xyz(row[j])));
    return { crossings, net_crossings: net.crossings, net_back: steps ? back / steps : 0, at: at ?? net.at }; }
  const pts = profilePoints(profileSegments(surface)), P = pts.map(q => [q[0], 0, q[1]]), closed = dist(P[0], P.at(-1)) < 1e-9; let crossings = 0, at = null;
  for (let i = 1; i < P.length; i++) for (let j = i + 2; j < P.length; j++) { if (closed && i === 1 && j === P.length - 1) continue; const r = segSeg(P[i - 1], P[i], P[j - 1], P[j]); if (r.d < 1e-9) { crossings++; at ??= [+(P[i - 1][0] + (P[i][0] - P[i - 1][0]) * r.s).toFixed(3), +(P[i - 1][2] + (P[i][2] - P[i - 1][2]) * r.s).toFixed(3)]; } }
  if (surface.kind === 'revolve' && pts.some(q => q[0] < -1e-9)) { crossings++; at ??= [0, +pts.find(q => q[0] < -1e-9)[1].toFixed(3)]; }
  return { crossings, net_crossings: 0, net_back: 0, at };
}
// A panel as a rectangle in the skin's parameters [a0, b0, a1, b1]: a is the length along the profile (u on a patch), b is y on
// an extrusion, the angle about the axis on a roof of revolution (v on a patch). The angle runs the short way from c0 to c1.
export function panelRect(surface, panel, segments) {
  if (surface.kind === 'cage') { const uv = panel.uv; if (!Array.isArray(uv) || uv.length !== 4) throw Error(`panel ${panel.id}: on a cage a panel needs uv`); return [Math.min(uv[0], uv[2]), Math.min(uv[1], uv[3]), Math.max(uv[0], uv[2]), Math.max(uv[1], uv[3])]; }
  if (surface.kind === 'patch') { const uv = panel.uv; if (!Array.isArray(uv) || uv.length !== 4) throw Error(`panel ${panel.id}: on a patch a panel needs uv`); return [Math.min(uv[0], uv[2]), Math.min(uv[1], uv[3]), Math.max(uv[0], uv[2]), Math.max(uv[1], uv[3])]; }
  const c = panel.kind === 'double' && Array.isArray(panel.grid) ? [panel.grid[0][0], panel.grid.at(-1)[0], panel.grid.at(-1).at(-1), panel.grid[0].at(-1)] : panel.corners;
  if (surface.kind === 'extrude') { const s = c.map(p => profileParam([p[0], p[2]], segments).s), y = c.map(p => p[1]); return [Math.min(...s), Math.min(...y), Math.max(...s), Math.max(...y)]; }
  const s = c.map(p => profileParam([Math.hypot(p[0], p[1]), p[2]], segments).s), wide = c.reduce((a, p) => (Math.hypot(p[0], p[1]) > Math.hypot(a[0], a[1]) ? p : a)), t0 = Math.atan2(wide[1], wide[0]);
  const rel = c.filter(p => Math.hypot(p[0], p[1]) > 1e-9).map(p => { let t = Math.atan2(p[1], p[0]) - t0; while (t > Math.PI) t -= TAU; while (t < -Math.PI) t += TAU; return t; });
  return [Math.min(...s), t0 + Math.min(...rel), Math.max(...s), t0 + Math.max(...rel)];
}
// Census: the skin's parameter rectangle in n x n cells; each cell centre is counted in every panel rectangle that holds it.
// Returns the shares of cells with no panel and with more than one. Cells are equal in the parameters, not in area. Centres sit
// at an irrational fraction of each cell (the golden section), so that a seam between panels at a round figure never passes
// through one, and a rectangle owns its lower sides and not its upper ones. A crown opening leaves out the rows whose profile
// radius is below `opening` and, when `stations` [lo, hi] is given (crownOf), only those between the crown ring and the axis end.
export function census(surface, panels, n = 97, opening = 0, stations = null) {
  // fs-judge20: on a cage the census runs per live face over that face's parameter square, n x n cells per face, and a panel counts
  // only on the face it names: equal uv on two faces is two places on the skin, not an overlap.
  if (surface.kind === 'cage') { const K = cageSkin(surface), byFace = new Map(); for (const p of panels) { const r = panelRect(surface, p); if (!byFace.has(p.face)) byFace.set(p.face, []); byFace.get(p.face).push(r); }
    let bare = 0, doubled = 0, cells = 0;
    for (const face of K.cage.faces) { const rects = byFace.get(face.id) ?? []; for (let i = 0; i < n; i++) { const a = (i + OFF) / n; for (let j = 0; j < n; j++) { const b = (j + OFF) / n; let count = 0;
      for (const r of rects) if (a >= r[0] && a < r[2] && b >= r[1] && b < r[3]) count++; cells++; if (count === 0) bare++; else if (count > 1) doubled++; } } }
    return { cells, bare: cells ? bare / cells : 0, doubled: cells ? doubled / cells : 0 }; }
  const segments = surface.kind === 'patch' ? null : profileSegments(surface), rects = panels.map(p => panelRect(surface, p, segments));
  const A = surface.kind === 'patch' ? 1 : segments.reduce((sum, g) => sum + g.length, 0), turn = (surface.sweep_deg ?? 360) * Math.PI / 180, B = surface.kind === 'patch' ? 1 : surface.kind === 'extrude' ? surface.length_m : turn;
  let bare = 0, doubled = 0, cells = 0;
  for (let i = 0; i < n; i++) { const a = A * (i + OFF) / n; if (opening > 0 && profileAt(segments, a)[0] < opening && within(a, stations)) continue;
    for (let j = 0; j < n; j++) { const b = B * (j + OFF) / n; let count = 0;
      for (const r of rects) { if (a < r[0] || a >= r[2]) continue; if (surface.kind === 'revolve') { let t = b - r[1]; t = ((t % TAU) + TAU) % TAU; if (t < r[3] - r[1]) count++; } else if (b >= r[1] && b < r[3]) count++; }
      cells++; if (count === 0) bare++; else if (count > 1) doubled++; } }
  return { cells, bare: cells ? bare / cells : 0, doubled: cells ? doubled / cells : 0 };
}
// Crown ring: on a full roof of revolution whose profile reaches the axis, the frame may end in a closed ring of arcs about
// the axis. Choose the ring nearest an axis endpoint along the meridian, not
// the smallest radius anywhere (a vase can have a narrower base).
export function crownRing(doc, tol = 0.01) {
  const surface = doc.surface; if (surface?.kind !== 'revolve' || (surface.sweep_deg ?? 360) < 360) return null;
  let segments; try { segments = profileSegments(surface); } catch { return null; }
  if (Math.min(segments[0].a[0], segments.at(-1).b[0]) > tol) return null;
  const rings = new Map();
  for (const m of doc.frame?.members ?? []) { if (m.shape !== 'arc') continue; let g; try { g = memberGeom(m, 8); } catch { continue; }
    const z = m.start[2], r = Math.hypot(m.start[0], m.start[1]); if (![m.mid, m.end].every(p => Math.abs(p[2] - z) <= tol && Math.abs(Math.hypot(p[0], p[1]) - r) <= tol) || Math.abs(g.radius - r) > tol) continue;
    const key = `${Math.round(r / tol)}:${Math.round(z / tol)}`, ring = rings.get(key) ?? { r, z, length: 0 }; ring.length += g.length; rings.set(key, ring); }
  const total=segments.reduce((a,g)=>a+g.length,0), ends=[];
  if(Math.abs(segments[0].a[0])<=tol)ends.push(0);
  if(Math.abs(segments.at(-1).b[0])<=tol)ends.push(total);
  const distance=g=>Math.min(...ends.map(s=>Math.abs(profileParam([g.r,g.z],segments).s-s)));
  const closed = [...rings.values()].filter(g => Math.abs(g.length - TAU * g.r) <= 0.01 * TAU * g.r).sort((a,b)=>distance(a)-distance(b)||a.r-b.r);
  return closed.length ? { r: closed[0].r, z: closed[0].z } : null;
}
// Crown cap: the flat disc that closes the crown ring. It is the one panel that carries `disc`, is flat, is centred on the axis
// at the ring's height with the ring's radius, and whose corners are the square around that circle. Two discs, or a disc that
// does not sit on the ring, are not a cap and are judged as ordinary panels.
export function crownCap(doc, tol = 0.01) {
  const ring = crownRing(doc, tol), discs = (doc.panels?.items ?? []).filter(p => p?.disc); if (!ring || discs.length !== 1) return null;
  const p = discs[0], c = p.disc.centre, near = (x, y) => Math.abs(x - y) <= tol;
  if (p.kind !== 'flat' || !near(p.disc.radius_m, ring.r) || !Array.isArray(c) || !near(c[0], 0) || !near(c[1], 0) || !near(c[2], ring.z)) return null;
  if (!Array.isArray(p.corners) || p.corners.length !== 4 || !p.corners.every(q => Array.isArray(q) && near(q[2], ring.z) && near(Math.abs(q[0]), ring.r) && near(Math.abs(q[1]), ring.r))) return null;
  return p;
}
// Crown opening: the radius of the crown ring when no panel has a corner inside it, otherwise 0 (the cap's corners are those of
// the square around the ring, outside it). The skin inside it is left out of the coverage figures and reported, up to the
// radius the thresholds allow.
export function crownOpening(doc, tol = 0.01) {
  const ring = crownRing(doc, tol); if (!ring) return 0;
  const segments=profileSegments(doc.surface),total=segments.reduce((n,g)=>n+g.length,0),at=profileParam([ring.r,ring.z],segments).s;
  const ends=[];if(Math.abs(segments[0].a[0])<=tol)ends.push(0);if(Math.abs(segments.at(-1).b[0])<=tol)ends.push(total);
  const end=ends.sort((a,b)=>Math.abs(a-at)-Math.abs(b-at))[0];
  const inside = (doc.panels?.items ?? []).some(p => (p.corners ?? []).some(c => {
    const r=Math.hypot(c[0],c[1]),s=profileParam([r,c[2]],segments).s;
    return r<ring.r-tol && (end<at?s<at-tol:s>at+tol);
  }));
  return inside ? 0 : ring.r;
}
// The crown as the panel rows read it: `ring` is the radius of an allowed opening (0 when there is none or the ring is wider
// than thresholds frame.crown_opening_max_radius_m), `cap` the disc that closes it, and `items` the panels that lie on the
// design surface, which is every panel but the cap. The cap sits on the ring, below the surface by the sagitta of the opening.
// `stations` is the meridian interval that opening closes (crownStations); the coverage rows exempt skin only inside it.
export function crownOf(doc, frame) {
  const r = crownOpening(doc, frame.node_tol_m), ring = r > 0 && r <= frame.crown_opening_max_radius_m ? r : 0, cap = ring ? crownCap(doc, frame.node_tol_m) : null;
  return { ring: cap ? ring : 0, candidate: ring, cap, stations: cap ? crownStations(doc.surface, crownRing(doc, frame.node_tol_m), frame.node_tol_m) : null, items: (doc.panels?.items ?? []).filter(p => p !== cap) };
}
// The crown interval: the meridian stations [lo, hi] between the crown ring's own station and the axis end of the profile
// nearest to it along the meridian, the same interval crownRing chose the ring by and crown-cap measures. Only the closing
// ring at a profile end that reaches the axis exempts skin: a vase base or an hourglass neck narrower than the ring lies
// outside this interval and is built skin, which the panels must cover like any other (fs-judge8; review s7 judge gap 1).
export function crownStations(surface, ring, tol = 0.01) {
  if (!ring) return null;
  const segments = profileSegments(surface), total = segments.reduce((n, g) => n + g.length, 0), at = profileParam([ring.r, ring.z], segments).s, ends = [];
  if (Math.abs(segments[0].a[0]) <= tol) ends.push(0); if (Math.abs(segments.at(-1).b[0]) <= tol) ends.push(total);
  if (!ends.length) return null;
  const end = ends.sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0];
  return [Math.min(at, end), Math.max(at, end)];
}
const within = (s, stations) => !stations || (s >= stations[0] && s <= stations[1]);
// Area of the part of a roof of revolution within `radius` of its axis (Pappus, by 2000 steps along the profile), and when
// `stations` [lo, hi] is given, only the steps whose meridian station lies in it (the crown interval of crownStations).
export function areaWithin(surface, radius, stations = null) {
  const segments = profileSegments(surface), total = segments.reduce((sum, g) => sum + g.length, 0), n = 2000; let area = 0;
  for (let k = 0; k < n; k++) { const s = total * (k + 0.5) / n, q = profileAt(segments, s); if (q[0] < radius && within(s, stations)) area += TAU * q[0] * total / n; }
  return area;
}
// What makes two panels the same pattern: kind, flat size and, for rolled pieces, the roll radius of a cylinder or the radii
// and angle of a cone's sector, all in millimetres (the angle in hundredths of a degree). Two pieces of one size rolled to
// different radii are two patterns. patternKey rounds to whole units for counting; samePattern allows one unit of difference.
export function patternDims(panel) {
  const g = panelGeom(panel), dims = [g.box[0] * 1000, g.box[1] * 1000];
  if (panel.kind === 'cylinder') dims.push(panel.radius_m * 1000); else if (g.sector) dims.push(g.sector.inner_radius_m * 1000, g.sector.outer_radius_m * 1000, g.sector.angle_deg * 100);
  return dims;
}
export const patternKey = panel => `${panel.kind}:${patternDims(panel).map(Math.round).join('x')}`;
export const samePattern = (a, b) => { if (a.kind !== b.kind) return false; const x = patternDims(a), y = patternDims(b); return x.length === y.length && x.every((v, k) => Math.abs(v - y[k]) <= 1); };
