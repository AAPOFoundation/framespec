// geom.mjs: the judge's own geometry, written to recompute what a design document claims from its raw points.
// It shares no code with the product. Points are [x, y, z] in metres, z up. A profile lives in the x-z plane;
// an extrude runs along +y from 0 to length_m; a revolve turns about the z axis, so profile x is the radius.
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const dist = (a, b) => len(sub(a, b));
export const mid = (a, b) => mul(add(a, b), 0.5);
const isPoint = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);

// Circle through three points: centre from the circumcentre formula, angle swept from start through mid to end.
export function arc3(start, through, end) {
  const a = sub(start, end), b = sub(through, end), axb = cross(a, b), d = dot(axb, axb);
  if (d < 1e-18) return { radius: Infinity, angle: 0, length: dist(start, end), centre: null };
  const centre = add(end, mul(cross(sub(mul(b, dot(a, a)), mul(a, dot(b, b))), axb), 1 / (2 * d)));
  const radius = dist(start, centre), u = mul(sub(start, centre), 1 / radius);
  const n = cross(sub(through, start), sub(end, start)), v = cross(mul(n, 1 / len(n)), u);
  const at = p => { const q = sub(p, centre), t = Math.atan2(dot(q, v), dot(q, u)); return t < 0 ? t + 2 * Math.PI : t; };
  const angle = at(end);
  return { radius, angle, length: radius * angle, centre, u, v };
}

// A frame member as measured from its points: length, radius (Infinity when straight) and a polyline for distance tests.
export function memberGeom(m, samples = 48) {
  if (!isPoint(m.start) || !isPoint(m.end)) throw Error(`member ${m.id}: start and end must be [x,y,z]`);
  if (m.shape === 'spline') {   // a free 3D path given as points: length along the points, radius from the tightest three in a row
    if (!Array.isArray(m.path) || m.path.length < 3 || !m.path.every(isPoint)) throw Error(`member ${m.id}: a spline needs path, three or more [x,y,z] points`);
    let length = 0, radius = Infinity;
    for (let i = 1; i < m.path.length; i++) { length += dist(m.path[i - 1], m.path[i]); if (i > 1) radius = Math.min(radius, arc3(m.path[i - 2], m.path[i - 1], m.path[i]).radius); }
    return { length, radius, line: m.path };
  }
  if (m.shape !== 'arc') return { length: dist(m.start, m.end), radius: Infinity, line: [m.start, m.end] };
  if (!isPoint(m.mid)) throw Error(`member ${m.id}: an arc needs mid, a point on the arc`);
  const arc = arc3(m.start, m.mid, m.end);
  if (!arc.centre) return { length: arc.length, radius: Infinity, line: [m.start, m.end] };
  const line = [];
  for (let i = 0; i <= samples; i++) { const t = arc.angle * i / samples; line.push(add(arc.centre, add(mul(arc.u, arc.radius * Math.cos(t)), mul(arc.v, arc.radius * Math.sin(t))))); }
  return { length: arc.length, radius: arc.radius, line };
}
export function pointSegDist(p, a, b) {
  const ab = sub(b, a), l2 = dot(ab, ab), t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0;
  return dist(p, add(a, mul(ab, t)));
}
export const pointLineDist = (p, line) => { let best = Infinity; for (let i = 1; i < line.length; i++) best = Math.min(best, pointSegDist(p, line[i - 1], line[i])); return best; };

// Profile segments from { start: [x,z], segments: [{ to: [x,z], radius_m?, bulge?: 'left'|'right' }] }.
// An arc is the minor arc of radius_m from the previous point to `to`, bulging to the left or right of the direction of travel.
export function profileSegments(surface) {
  const p = surface?.profile;
  if (!p || !Array.isArray(p.start) || !Array.isArray(p.segments) || !p.segments.length) throw Error('surface.profile needs start and segments');
  const out = []; let a = p.start;
  for (const s of p.segments) {
    const b = s.to, chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(chord > 0)) throw Error('profile segment of zero length');
    if (s.radius_m === undefined) out.push({ type: 'line', a, b, length: chord });
    else {
      const R = s.radius_m, h = chord / 2;
      if (!(R >= h * (1 - 1e-9))) throw Error(`profile arc radius ${R} is below half its chord ${chord}`);
      const ux = (b[0] - a[0]) / chord, uz = (b[1] - a[1]) / chord, d = Math.sqrt(Math.max(0, R * R - h * h)), side = s.bulge === 'right' ? 1 : -1;
      const c = [(a[0] + b[0]) / 2 + side * -uz * d, (a[1] + b[1]) / 2 + side * ux * d];
      const sweep = side * 2 * Math.asin(Math.min(1, h / R));
      out.push({ type: 'arc', a, b, c, radius: R, t0: Math.atan2(a[1] - c[1], a[0] - c[0]), sweep, length: R * Math.abs(sweep) });
    }
    a = b;
  }
  return out;
}
function pointProfile(q, segments) {
  let best = { dist: Infinity, seg: null };
  for (const s of segments) {
    let d;
    if (s.type === 'line') d = pointSegDist([q[0], 0, q[1]], [s.a[0], 0, s.a[1]], [s.b[0], 0, s.b[1]]);
    else {
      const sign = Math.sign(s.sweep) || 1;
      let delta = (Math.atan2(q[1] - s.c[1], q[0] - s.c[0]) - s.t0) * sign;
      delta = ((delta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      d = delta <= Math.abs(s.sweep) + 1e-12 ? Math.abs(Math.hypot(q[0] - s.c[0], q[1] - s.c[1]) - s.radius)
        : Math.min(Math.hypot(q[0] - s.a[0], q[1] - s.a[1]), Math.hypot(q[0] - s.b[0], q[1] - s.b[1]));
    }
    if (d < best.dist) best = { dist: d, seg: s };
  }
  return best;
}
// Distance from a 3D point to the surface, and the profile segment nearest to it.
export function surfaceDist(surface, p, segments = profileSegments(surface)) {
  if (surface.kind === 'extrude') {
    const hit = pointProfile([p[0], p[2]], segments), over = Math.max(0, -p[1], p[1] - surface.length_m);
    return { dist: Math.hypot(hit.dist, over), seg: hit.seg };
  }
  if (surface.kind === 'revolve') return pointProfile([Math.hypot(p[0], p[1]), p[2]], segments);
  throw Error(`unknown surface kind ${surface.kind}`);
}
// Area: extrude = profile length x length_m; revolve = sweep x integral of x ds (Pappus), exact for lines and arcs.
export function surfaceArea(surface, segments = profileSegments(surface)) {
  if (surface.kind === 'extrude') return surface.length_m * segments.reduce((n, s) => n + s.length, 0);
  const turn = (surface.sweep_deg ?? 360) * Math.PI / 180;
  return turn * segments.reduce((n, s) => n + (s.type === 'line' ? (s.a[0] + s.b[0]) / 2 * s.length
    : s.radius * Math.abs(s.c[0] * s.sweep + s.radius * (Math.sin(s.t0 + s.sweep) - Math.sin(s.t0)))), 0);
}
export const sagitta = (radius, chord) => Number.isFinite(radius) ? radius - Math.sqrt(Math.max(0, radius * radius - chord * chord / 4)) : 0;

// A panel as measured from its four corners. Corner order: c0-c1 and c3-c2 run across the curve (arcs on a cylinder,
// ring edges on a cone); c1-c2 and c0-c3 are straight rulings. Returns the nominal area, the bounding rectangle of the
// flat pattern [short, long], the smallest radius the sheet is rolled to, and sample points that must lie on the surface.
export function panelGeom(panel) {
  if (panel.kind === 'double' && Array.isArray(panel.grid)) return doubleGeom(panel);
  const c = panel.corners;
  if (!Array.isArray(c) || c.length !== 4 || !c.every(isPoint)) throw Error(`panel ${panel.id}: corners must be four [x,y,z] points`);
  const rulings = [mid(c[1], c[2]), mid(c[0], c[3])];
  let area, w, l, minRadius = Infinity, samples = [...c], sector;
  if (panel.kind === 'flat') {
    area = len(cross(sub(c[2], c[0]), sub(c[3], c[1]))) / 2; if (panel.disc) area *= Math.PI / 4;   // a disc is cut from the square its corners give
    w = Math.max(dist(c[0], c[1]), dist(c[3], c[2])); l = Math.max(dist(c[1], c[2]), dist(c[0], c[3]));
    samples.push(mul(add(add(c[0], c[1]), add(c[2], c[3])), 0.25), mid(c[0], c[1]), mid(c[3], c[2]), ...rulings);
  } else if (panel.kind === 'cylinder') {
    const R = panel.radius_m, chord = dist(c[0], c[1]);
    if (!(R > 0)) throw Error(`panel ${panel.id}: a cylinder panel needs radius_m`);
    // arc_mid fixes major as well as minor arcs on patch cylinders.
    const represented = panel.arc_mid ? arc3(c[0],panel.arc_mid,c[1]) : null;
    w = represented?.centre ? represented.length : 2 * R * Math.asin(Math.min(1, chord / (2 * R))); l = (dist(c[1], c[2]) + dist(c[0], c[3])) / 2;
    area = w * l; minRadius = R; samples.push(...rulings);
  } else if (panel.kind === 'cone') {
    const rA = Math.hypot(c[0][0], c[0][1]), rB = Math.hypot(c[3][0], c[3][1]), slant = dist(c[0], c[3]);
    let turn = Math.abs(Math.atan2(c[1][1], c[1][0]) - Math.atan2(c[0][1], c[0][0]));
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    if (Math.abs(rA - rB) < 1e-9) { w = rA * turn; l = slant; area = w * l; minRadius = rA; }
    else {
      const big = Math.max(rA, rB), small = Math.min(rA, rB), outer = big * slant / (big - small), inner = outer - slant, phi = turn * big / outer;
      area = phi * (outer * outer - inner * inner) / 2;
      w = 2 * outer * Math.sin(phi / 2); l = outer - inner * Math.cos(phi / 2);   // phi <= turn <= pi, since big <= outer
      const rise = Math.abs(c[3][2] - c[0][2]);
      minRadius = rise > 1e-9 ? small * slant / rise : Infinity;
      sector = { inner_radius_m: inner, outer_radius_m: outer, angle_deg: phi * 180 / Math.PI };
    }
    samples.push(...rulings);
  } else if (panel.kind === 'double') throw Error(`panel ${panel.id}: a double panel needs grid`);
  else throw Error(`panel ${panel.id}: kind must be flat, cylinder, cone or double`);
  return { area, box: [Math.min(w, l), Math.max(w, l)], width: w, length: l, minRadius, samples, sector };
}

// A double-curved panel carries grid: rows of points on the panel (rows follow u, columns follow v), at least 3 x 3.
// Area is the sum of the grid's quads; the pattern box is the longer of each pair of opposite edges; the forming radius
// is `bendRadius`, the tightest radius the panel itself bends to.
function doubleGeom(panel) {
  const g = panel.grid, n = g.length - 1, m = g[0]?.length - 1;
  if (!(n >= 2 && m >= 2) || !g.every(row => row.length === m + 1 && row.every(isPoint))) throw Error(`panel ${panel.id}: grid must be at least 3 x 3 points`);
  const along = pts => pts.slice(1).reduce((sum, p, i) => sum + dist(pts[i], p), 0), col = j => g.map(row => row[j]);
  let area = 0, minRadius;
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) area += len(cross(sub(g[i + 1][j + 1], g[i][j]), sub(g[i][j + 1], g[i + 1][j]))) / 2;
  minRadius = bendRadius(g);
  const w = Math.max(along(col(0)), along(col(m))), l = Math.max(along(g[0]), along(g[n]));
  return { area, box: [Math.min(w, l), Math.max(w, l)], width: w, length: l, minRadius, samples: [], corners: [g[0][0], g[n][0], g[n][m], g[0][m]] };
}
// fs-judge24 (review s16 "Bend radius on cages"): the radius a double panel's grid bends to, read against the panel's own normal.
// Until fs-judge24 this was the tightest circle through three neighbours along a row or column, which counts the curve of a grid
// line within the panel (its geodesic curvature) as bending: near an irregular corner of a cage, where grid lines curve within
// the skin, it read fz/14's P242 at 0.207 m where the panel bends to 0.46 m. Now, by Meusnier's theorem, a circle through three
// neighbours bends the panel by its curvature times the cosine between its plane's inward normal and the panel's normal
// (`circleK`); on a circle that lies in a normal plane that is its own radius, as before. At an interior node the normal
// curvatures along the row, the column and both diagonals give the second fundamental form in the grid's tangent basis, and the
// larger principal curvature |H| + sqrt(H^2 - K) is read, so a twisted panel whose rows and columns are straight (a hyperbolic
// paraboloid on its rulings) is read at its true bend and not as flat; on the border, where no node has neighbours across,
// the border line's normal curvature is read. The panel's normal at a node is the cross product of its grid tangents by
// second-order differences (central inside, (-3 g0 + 4 g1 - g2) / 2 on the border). Measured against closed forms
// (.agent-work/fs-judge24/bend-test.mjs, the measure cases `bendRadius`): a sphere on a skewed, in-surface-curved grid reads
// 0.963 / 0.990 / 0.998 of its radius at 3 x 3 / 5 x 5 / 9 x 9, a cylinder on such a grid 1.060 / 1.009 / 1.002, a plane with
// grid lines curved to 0.2 m in it Infinity, a hyperbolic paraboloid on its rulings 1.125 / 1.031 / 1.008 (the 3-point circle
// over a wide chord of a parabola).
export function circleK(a, b, c, n) {   // signed curvature of the circle through a, b, c along unit n: (centre - b) . n / R^2
  const p = sub(a, b), q = sub(c, b), pxq = cross(p, q), d = dot(pxq, pxq); if (!(d > 1e-24 * dot(p, p) * dot(q, q))) return 0;
  const toC = mul(cross(sub(mul(q, dot(p, p)), mul(p, dot(q, q))), pxq), 1 / (2 * d)); return dot(toC, n) / dot(toC, toC);
}
export function bendRadius(g) {
  const n = g.length - 1, m = g[0].length - 1;
  const d2 = (p, q, r, side) => (side === 0 ? mul(sub(r, p), 0.5) : mul(add(add(mul(p, -3), mul(q, 4)), mul(r, -1)), 0.5 * side));
  const tu = (i, j) => (i === 0 ? d2(g[0][j], g[1][j], g[2][j], 1) : i === n ? d2(g[n][j], g[n - 1][j], g[n - 2][j], -1) : d2(g[i - 1][j], null, g[i + 1][j], 0));
  const tv = (i, j) => (j === 0 ? d2(g[i][0], g[i][1], g[i][2], 1) : j === m ? d2(g[i][m], g[i][m - 1], g[i][m - 2], -1) : d2(g[i][j - 1], null, g[i][j + 1], 0));
  let kmax = 0;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    const Tu = tu(i, j), Tv = tv(i, j), x = cross(Tu, Tv), l = len(x); if (!(l > 0)) continue; const N = mul(x, 1 / l);
    const ku = i > 0 && i < n ? circleK(g[i - 1][j], g[i][j], g[i + 1][j], N) : null, kv = j > 0 && j < m ? circleK(g[i][j - 1], g[i][j], g[i][j + 1], N) : null;
    if (ku === null || kv === null) { kmax = Math.max(kmax, Math.abs(ku ?? 0), Math.abs(kv ?? 0)); continue; }
    const E = dot(Tu, Tu), F = dot(Tu, Tv), G = dot(Tv, Tv), det = E * G - F * F, L = ku * E, Nn = kv * G;
    // each diagonal chord D = a Tu + b Tv (projected): II(D) = k(D) I(D) = a^2 L + 2 a b M + b^2 N; M by least squares over both
    let mw = 0, w = 0;
    for (const [D, k] of [[mul(sub(g[i + 1][j + 1], g[i - 1][j - 1]), 0.5), circleK(g[i - 1][j - 1], g[i][j], g[i + 1][j + 1], N)], [mul(sub(g[i + 1][j - 1], g[i - 1][j + 1]), 0.5), circleK(g[i - 1][j + 1], g[i][j], g[i + 1][j - 1], N)]]) {
      const dx = dot(D, Tu), dy = dot(D, Tv), a = (G * dx - F * dy) / det, b = (E * dy - F * dx) / det, I = a * a * E + 2 * a * b * F + b * b * G;
      if (Math.abs(a * b) > 1e-12) { mw += 2 * a * b * (k * I - a * a * L - b * b * Nn); w += 4 * a * a * b * b; } }
    if (!(det > 0) || !(w > 0)) { kmax = Math.max(kmax, Math.abs(ku), Math.abs(kv)); continue; }
    const M = mw / w, H = (E * Nn - 2 * F * M + G * L) / (2 * det), K = (L * Nn - M * M) / det;
    kmax = Math.max(kmax, Math.abs(ku), Math.abs(kv), Math.abs(H) + Math.sqrt(Math.max(0, H * H - K))); }
  return kmax > 0 ? 1 / kmax : Infinity;
}
export const panelCorners = panel => (panel.kind === 'double' && Array.isArray(panel.grid) ? [panel.grid[0][0], panel.grid.at(-1)[0], panel.grid.at(-1).at(-1), panel.grid[0].at(-1)] : panel.corners);
export const curvatureClass = panel => (panel.kind === 'flat' ? 'flat' : panel.kind === 'double' ? 'double' : 'single');
