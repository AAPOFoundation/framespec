// oracle-methods.mjs: two judge-side routes to every oracle quantity, keyed by probe name.
//   closed[probe](inputs)   the textbook formula, as written in the oracle's derivation
//   numeric[probe](inputs)  a different method: chord sums, bisection, raster integration, a counting loop
// selftest.mjs requires literal (oracles.json, computed outside this code base) = closed = numeric within tolerance.
// A product probe is then compared with the literal only. Nothing here is imported by product code.
import { arc3, cross, len, profileSegments, surfaceArea } from './geom.mjs';
import { fdCurvature, forms, patchArea, patchCurvature, patchPoint } from './patch.mjs';
import { sectionProps } from './section.mjs';
const rad = deg => deg * Math.PI / 180;
function bisect(f, lo, hi, n = 200) { let flo = f(lo); for (let i = 0; i < n; i++) { const m = (lo + hi) / 2, fm = f(m); if ((fm < 0) === (flo < 0)) { lo = m; flo = fm; } else hi = m; } return (lo + hi) / 2; }
const chordSum = (point, n = 20000) => { let sum = 0, prev = point(0); for (let i = 1; i <= n; i++) { const p = point(i / n); sum += Math.hypot(p[0] - prev[0], p[1] - prev[1]); prev = p; } return sum; };
const threeCentred = ({ span_m, rise_m, haunch_radius_m: r }, R) => {   // curve as points, for a given crown radius R
  const a = span_m / 2, beta = Math.atan2(a - r, R - rise_m), total = 2 * r * (Math.PI / 2 - beta) + 2 * R * beta;
  return { beta, total };
};

// Point, unit tangent in the direction of travel and radius at the fraction s of a profile's length. The walk stops on the
// last segment whatever rounding leaves over, so s = 1 is the end of the last segment and never the start of it.
export function along(profile, s) {
  const segs = profileSegments({ profile }), total = segs.reduce((n, g) => n + g.length, 0); let run = Math.min(Math.max(s, 0), 1) * total, seg = segs[0];
  for (let k = 0; k < segs.length; k++) { seg = segs[k]; if (k === segs.length - 1 || run <= seg.length) break; run -= seg.length; }
  run = Math.min(run, seg.length);
  if (seg.type === 'line') { const tx = (seg.b[0] - seg.a[0]) / seg.length, tz = (seg.b[1] - seg.a[1]) / seg.length; return { x: seg.a[0] + tx * run, z: seg.a[1] + tz * run, tx, tz, radius_m: null, seg, t: null }; }
  const t = seg.t0 + seg.sweep * run / seg.length, d = Math.sign(seg.sweep);
  return { x: seg.c[0] + seg.radius * Math.cos(t), z: seg.c[1] + seg.radius * Math.sin(t), tx: -d * Math.sin(t), tz: d * Math.cos(t), radius_m: seg.radius, seg, t };
}
// The fraction of the profile's length at its highest point: segment ends, and the top of an arc when its sweep passes it.
function highest(profile) {
  const segs = profileSegments({ profile }), total = segs.reduce((n, g) => n + g.length, 0); let best = { z: -Infinity, s: 0 }, before = 0;
  const offer = (z, s) => { if (z > best.z + 1e-12) best = { z, s }; };
  for (const g of segs) { offer(g.a[1], before / total); offer(g.b[1], (before + g.length) / total);
    if (g.type === 'arc') { let d = (Math.PI / 2 - g.t0) * Math.sign(g.sweep); d = ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); if (d < Math.abs(g.sweep)) offer(g.c[1] + g.radius, (before + g.radius * d) / total); }
    before += g.length; }
  return best.s;
}
// Exterior sign for an extrude or a revolve: +1 or -1 applied to the turned tangent (-tz, tx) over the whole surface, chosen so
// that the normal at the profile's highest point has positive z; when that z is zero, away from the axis (revolve) or away from
// the midpoint of the chord between the profile's two ends (extrude). `at` gives { x, z, tx, tz } at a fraction of the length.
function exteriorSign(surface, at) {
  const top = at(highest(surface.profile)), nx = -top.tz, nz = top.tx; if (Math.abs(nz) > 1e-9) return Math.sign(nz);
  if (surface.kind === 'revolve') return Math.sign(nx) || 1;
  const a = at(0), b = at(1); return Math.sign(nx * (top.x - (a.x + b.x) / 2) + nz * (top.z - (a.z + b.z) / 2)) || 1;
}
const unit = v => { const l = len(v); return v.map(x => x / l); };
const sweptNormal = (surface, [u, v], at) => { const p = at(u), k = exteriorSign(surface, at), nx = -p.tz * k, nz = p.tx * k;
  if (surface.kind === 'extrude') return [nx, 0, nz]; const phi = v * rad(surface.sweep_deg ?? 360); return [nx * Math.cos(phi), nx * Math.sin(phi), nz]; };
const sweptPoint = (surface, [u, v], at) => { const p = at(u); if (surface.kind === 'extrude') return [p.x, v * surface.length_m, p.z];
  const phi = v * rad(surface.sweep_deg ?? 360); return [p.x * Math.cos(phi), p.x * Math.sin(phi), p.z]; };
// One 4 x 4 Bezier patch from its Bernstein polynomials (weights allowed for the point): derivatives are exact.
const B = t => [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3], B1 = t => [-3 * (1 - t) ** 2, 3 * (1 - t) ** 2 - 6 * t * (1 - t), 6 * t * (1 - t) - 3 * t * t, 3 * t * t],
  B2 = t => [6 * (1 - t), -12 * (1 - t) + 6 * t, 6 * (1 - t) - 12 * t, 6 * t];
const single = (s, rational) => { const P = s.control; if (P.length !== 4 || P[0].length !== 4 || (!rational && P.flat().some(q => q.length > 3))) throw Error('this closed form is written for one 4 x 4 Bezier patch'); return P; };
const bez = (P, bu, bv) => [0, 1, 2].map(k => { let n = 0; for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) n += bu[a] * bv[b] * P[a][b][k]; return n; });
const bezNormal = (s, u, v) => { const P = single(s), at = (a, b) => unit(cross(bez(P, B1(a), B(b)), bez(P, B(a), B1(b)))), n = at(u, v); return at(0.5, 0.5)[2] < 0 ? n.map(x => -x) : n; };
// Area of a graph z(x, y) with z_x^2 + z_y^2 = (x^2 + y^2) / c^2 over a rectangle (the saddle x y / c and the paraboloid
// (x^2 + y^2) / (2 c) share this integrand), by Simpson's rule.
function graphArea(x0, x1, y0, y1, c, n = 400) {
  const hx = (x1 - x0) / n, hy = (y1 - y0) / n, w = k => (k === 0 || k === n ? 1 : k % 2 ? 4 : 2); let sum = 0;
  for (let p = 0; p <= n; p++) for (let q = 0; q <= n; q++) sum += w(p) * w(q) * Math.sqrt(1 + ((x0 + p * hx) ** 2 + (y0 + q * hy) ** 2) / (c * c));
  return sum * hx * hy / 9;
}
// Curvature class over an interior 9 x 9 lattice of a Gaussian-curvature function: double when any sample is curved both ways.
const classOf = (surface, K) => { for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) if (Math.abs(K((a + 0.5) / 9, (b + 0.5) / 9)) > 1e-7) return 'double';
  const flat = surface.kind !== 'patch' && profileSegments(surface).every(g => g.type === 'line' && (surface.kind === 'revolve' ? g.a[1] === g.b[1] : profileSegments(surface).length === 1));
  return flat ? 'flat' : 'single'; };
// A net whose control points all coincide has no area; any other net is accepted (a collapsed edge is an ordinary pole).
export function normaliseStub(input) {
  if (input?.kind === 'patch') { const pts = (input.control ?? []).flat(); if (!(input.control?.length >= 4 && input.control.every(r => r.length >= 4)))
    throw Error('surface.control: a patch needs 4 x 4 or more control points; add rows and columns');
    if (pts.every(q => q[0] === pts[0][0] && q[1] === pts[0][1] && q[2] === pts[0][2])) throw Error('surface.control: all control points coincide, so the patch has zero area; spread the control rows'); }
  return input;
}

export const closed = {
  'arc.length': i => i.radius_m * rad(i.angle_deg),
  'arc.sagitta': i => i.radius_m - Math.sqrt(i.radius_m ** 2 - i.chord_m ** 2 / 4),
  'arc.radius': i => (i.chord_m ** 2 / 4 + i.rise_m ** 2) / (2 * i.rise_m),
  'arch.segmental': i => { const R = (i.span_m ** 2 / 4 + i.rise_m ** 2) / (2 * i.rise_m); return { radius_m: R, length_m: 2 * R * Math.asin(i.span_m / 2 / R) }; },
  'arch.three_centred': i => { const a = i.span_m / 2, b = i.rise_m, r = i.haunch_radius_m, R = (a * a + b * b - 2 * a * r) / (2 * (b - r));
    return { crown_radius_m: R, length_m: threeCentred(i, R).total }; },
  'surface.area': i => { if (i.surface.kind !== 'patch') return surfaceArea(i.surface);
    const an = i.analytic ?? {};   // a patch has no closed-form area in general: the case names the surface it stands for
    if (an.kind === 'sphere-octant') return Math.PI * an.radius_m ** 2 / 2;
    if (an.kind === 'paraboloid') return graphArea(an.x_m[0], an.x_m[1], an.y_m[0], an.y_m[1], an.c_m);
    return graphArea(-an.half_m, an.half_m, -an.half_m, an.half_m, an.c_m); },   // the saddle z = x y / c over a square
  'surface.curvature': i => { const s = i.surface, [u, v] = i.at;
    if (s.kind === 'extrude') return { gauss_per_m2: 0 };
    if (s.kind === 'revolve') {   // K = n_x / (r x): meridian curvature 1/r times parallel curvature n_x / x, n the unit normal away from the arc centre
      const p = along(s.profile, u); if (p.seg.type === 'line') return { gauss_per_m2: 0 };
      return { gauss_per_m2: Math.cos(p.t) / (p.seg.radius * p.x) };
    }
    const an = i.analytic ?? {};
    if (an.kind === 'sphere-octant') return { gauss_per_m2: 1 / an.radius_m ** 2 };
    if (an.kind === 'paraboloid') { const x = an.x_m[0] + (an.x_m[1] - an.x_m[0]) * u, y = an.y_m[0] + (an.y_m[1] - an.y_m[0]) * v; return { gauss_per_m2: 1 / an.c_m ** 2 / (1 + (x * x + y * y) / an.c_m ** 2) ** 2 }; }
    const P = single(s);   // one non-rational 4 x 4 Bezier patch: exact Bernstein derivatives
    return { gauss_per_m2: forms(bez(P, B1(u), B(v)), bez(P, B(u), B1(v)), bez(P, B2(u), B(v)), bez(P, B1(u), B1(v)), bez(P, B(u), B2(v))).gauss_per_m2 }; },
  'surface.normal': i => (i.surface.kind !== 'patch' ? sweptNormal(i.surface, i.at, w => along(i.surface.profile, w))
    : i.analytic?.kind === 'sphere-octant' ? closed['surface.point'](i).map(x => x / i.analytic.radius_m)   // centred on the origin, upper half: the exterior is the outward radial
    : bezNormal(i.surface, i.at[0], i.at[1])),
  'surface.point': i => { const s = i.surface, [u, v] = i.at; if (s.kind !== 'patch') return sweptPoint(s, i.at, w => along(s.profile, w));
    const P = single(s, true), bu = B(u), bv = B(v); let x = 0, y = 0, z = 0, w = 0;   // rational: weighted Bernstein sum over the sum of weights
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { const q = P[a][b], k = bu[a] * bv[b] * (q[3] ?? 1); x += k * q[0]; y += k * q[1]; z += k * q[2]; w += k; }
    return [x / w, y / w, z / w]; },
  'surface.summary': i => ({ area_m2: closed['surface.area'](i), curvature: classOf(i.surface, (u, v) => closed['surface.curvature']({ ...i, at: [u, v] }).gauss_per_m2) }),
  'profile.point': i => { const p = along(i.profile, i.s); return { x: p.x, z: p.z, tx: p.tx, tz: p.tz }; },
  'strip.sag': i => i.radius_m * (1 - Math.cos(rad(i.angle_deg) / i.strips / 2)),
  'section.properties': i => { const p = sectionProps(i); return { area_mm2: p.area_mm2, ix_mm4: p.ix_mm4, iy_mm4: p.iy_mm4, zx_mm3: p.zx_mm3, mass_kg_m: p.mass_kg_m }; },
  'steel.mass': i => i.area_mm2 * 1e-6 * i.length_m * 7850,
  'panel.cylinder_grid': i => { const arc = i.radius_m * rad(i.angle_deg), across = Math.ceil(arc / i.max_width_m - 1e-9), along = Math.ceil(i.length_m / i.max_length_m - 1e-9);
    return { count: across * along, across, along, width_m: arc / across, length_m: i.length_m / along }; },
  'panel.cone_development': i => { const big = Math.max(i.r1_m, i.r2_m), small = Math.min(i.r1_m, i.r2_m), s = Math.hypot(big - small, i.height_m), outer = big * s / (big - small);
    return { outer_radius_m: outer, inner_radius_m: outer - s, angle_deg: 360 * big / outer, area_m2: Math.PI * (big + small) * s }; },
  'beam.deflection': i => 5 * i.w_kn_m * (i.span_m * 1000) ** 4 / (384 * i.e_mpa * i.i_mm4),
  'beam.moment': i => i.w_kn_m * i.span_m ** 2 / 8,
  'frame.vault_counts': i => { const s = closed['arch.segmental'](i);
    return { ribs: Math.ceil(i.length_m / i.rib_spacing_m - 1e-9) + 1, purlin_lines: Math.ceil(s.length_m / i.purlin_spacing_m - 1e-9) + 1, rib_length_m: s.length_m }; },
};

function raster(inside, w, h, n = 900) {   // midpoint grid over [-w/2, w/2] x [-h/2, h/2]: area and second moment about y = 0
  const dx = w / n, dy = h / n; let area = 0, ix = 0, iy = 0;
  for (let j = 0; j < n; j++) { const y = -h / 2 + (j + 0.5) * dy; let row = 0; for (let k = 0; k < n; k++) { const x = -w / 2 + (k + 0.5) * dx; if (inside(x, y)) { row++; iy += x * x; } } area += row; ix += row * y * y; }
  return { area: area * dx * dy, ix: ix * dx * dy, iy: iy * dx * dy };
}
const inRounded = (b, d, r) => (x, y) => { const ax = Math.abs(x), ay = Math.abs(y); if (ax > b / 2 || ay > d / 2) return false;
  const cx = ax - (b / 2 - r), cy = ay - (d / 2 - r); return !(cx > 0 && cy > 0 && cx * cx + cy * cy > r * r); };

// A profile as a dense polyline with accumulated chord lengths: position at a fraction of the length by interpolation, tangent
// by a difference of two such positions. It shares the segment list with the closed forms and nothing else.
const lines = new Map();
function polyline(profile) {
  const key = JSON.stringify(profile); if (lines.has(key)) return lines.get(key);
  const pts = [], cum = [0];
  for (const s of profileSegments({ profile })) for (let k = pts.length ? 1 : 0; k <= 4000; k++) { const t = k / 4000;
    pts.push(s.type === 'line' ? [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t] : [s.c[0] + s.radius * Math.cos(s.t0 + s.sweep * t), s.c[1] + s.radius * Math.sin(s.t0 + s.sweep * t)]); }
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  const out = { pts, cum }; lines.set(key, out); return out;
}
function onLine(profile, s) {
  const { pts, cum } = polyline(profile), pos = w => { const d = Math.min(Math.max(w, 0), 1) * cum.at(-1); let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
    const f = (d - cum[lo]) / (cum[hi] - cum[lo]); return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * f, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * f]; };
  const h = 2e-4, a = pos(s - h), b = pos(s + h), p = pos(s), l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { x: p[0], z: p[1], tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l };
}
function highestOnLine(profile) { const { pts, cum } = polyline(profile); let best = 0; for (let k = 1; k < pts.length; k++) if (pts[k][1] > pts[best][1] + 1e-12) best = k; return cum[best] / cum.at(-1); }
const fdNormal = (S, u, v, h = 1e-4) => { const cu = Math.min(Math.max(u, h), 1 - h), cv = Math.min(Math.max(v, h), 1 - h), d = (a, b) => a.map((x, k) => x - b[k]);
  return unit(cross(d(S(cu + h, cv), S(cu - h, cv)), d(S(cu, cv + h), S(cu, cv - h)))); };

export const numeric = {
  'arc.length': i => chordSum(t => [i.radius_m * Math.cos(t * rad(i.angle_deg)), i.radius_m * Math.sin(t * rad(i.angle_deg))]),
  'arc.sagitta': i => { const half = bisect(a => 2 * i.radius_m * Math.sin(a) - i.chord_m, 0, Math.PI / 2); return i.radius_m * (1 - Math.cos(half)); },
  'arc.radius': i => arc3([-i.chord_m / 2, 0, 0], [0, 0, i.rise_m], [i.chord_m / 2, 0, 0]).radius,
  'arch.segmental': i => { const a = arc3([-i.span_m / 2, 0, 0], [0, 0, i.rise_m], [i.span_m / 2, 0, 0]); return { radius_m: a.radius, length_m: a.length }; },
  'arch.three_centred': i => {   // crown radius by bisection on tangency |c_crown - c_haunch| = R - r, length by chord sum over the built curve
    const a = i.span_m / 2, b = i.rise_m, r = i.haunch_radius_m;
    const R = bisect(x => Math.hypot(a - r, x - b) - (x - r), b, 1e4), { beta } = threeCentred(i, R);
    const half = chordSum(t => { const ang = t * Math.PI / 2;   // angle from the vertical, crown to springing
      return ang <= beta ? [R * Math.sin(ang), b - R + R * Math.cos(ang)] : [a - r + r * Math.sin(ang), r * Math.cos(ang)]; });
    return { crown_radius_m: R, length_m: 2 * half };
  },
  'surface.curvature': i => { const s = i.surface, [u, v] = i.at;
    if (s.kind === 'patch') return { gauss_per_m2: patchCurvature(s, u, v).gauss_per_m2 };
    const segs = profileSegments(s), total = segs.reduce((n, g) => n + g.length, 0), turn = (s.sweep_deg ?? 360) * Math.PI / 180;
    const xz = a => { let run = Math.min(Math.max(a, 0), 1) * total, seg = segs[0]; for (let k = 0; k < segs.length; k++) { seg = segs[k]; if (k === segs.length - 1 || run <= seg.length) break; run -= seg.length; } const f = run / seg.length;
      return seg.type === 'line' ? [seg.a[0] + (seg.b[0] - seg.a[0]) * f, seg.a[1] + (seg.b[1] - seg.a[1]) * f] : [seg.c[0] + seg.radius * Math.cos(seg.t0 + seg.sweep * f), seg.c[1] + seg.radius * Math.sin(seg.t0 + seg.sweep * f)]; };
    const S = s.kind === 'extrude' ? (a, b) => { const p = xz(a); return [p[0], b * s.length_m, p[1]]; } : (a, b) => { const p = xz(a); return [p[0] * Math.cos(b * turn), p[0] * Math.sin(b * turn), p[1]]; };
    return { gauss_per_m2: fdCurvature(S, u, v).gauss_per_m2 }; },
  'surface.area': i => { if (i.surface.kind === 'patch') return patchArea(i.surface, 96);
    const segs = profileSegments(i.surface), pts = [];   // fine polyline of the profile, then a sum of thin strips or frusta
    for (const s of segs) for (let k = 0; k <= 4000; k++) { const t = k / 4000;
      pts.push(s.type === 'line' ? [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t] : [s.c[0] + s.radius * Math.cos(s.t0 + s.sweep * t), s.c[1] + s.radius * Math.sin(s.t0 + s.sweep * t)]); }
    let sum = 0; for (let k = 1; k < pts.length; k++) { const ds = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      sum += i.surface.kind === 'extrude' ? ds * i.surface.length_m : rad(i.surface.sweep_deg ?? 360) * (pts[k][0] + pts[k - 1][0]) / 2 * ds; }
    return sum; },
  'surface.normal': i => { const s = i.surface, [u, v] = i.at;
    if (s.kind === 'patch') { const S = (a, b) => patchPoint(s, a, b), n = fdNormal(S, u, v); return fdNormal(S, 0.5, 0.5)[2] < 0 ? n.map(x => -x) : n; }
    const S = (a, b) => sweptPoint(s, [a, b], w => onLine(s.profile, w)), n = fdNormal(S, u, v), top = fdNormal(S, highestOnLine(s.profile), v);
    let k = Math.abs(top[2]) > 1e-6 ? Math.sign(top[2]) : 0;   // the tie rules, measured: away from the axis, or away from the chord midpoint
    if (!k) { const p = S(highestOnLine(s.profile), v), a = S(0, v), b = S(1, v), from = s.kind === 'revolve' ? [0, 0, p[2]] : [(a[0] + b[0]) / 2, p[1], (a[2] + b[2]) / 2];
      k = Math.sign(top[0] * (p[0] - from[0]) + top[1] * (p[1] - from[1]) + top[2] * (p[2] - from[2])) || 1; }
    return n.map(x => x * k); },
  'surface.point': i => (i.surface.kind === 'patch' ? patchPoint(i.surface, i.at[0], i.at[1]) : sweptPoint(i.surface, i.at, w => onLine(i.surface.profile, w))),
  'surface.summary': i => ({ area_m2: numeric['surface.area'](i), curvature: classOf(i.surface, (u, v) => numeric['surface.curvature']({ ...i, at: [u, v] }).gauss_per_m2) }),
  'profile.point': i => onLine(i.profile, i.s),
  'strip.sag': i => { const d = rad(i.angle_deg) / i.strips, R = i.radius_m, a = [R, 0], b = [R * Math.cos(d), R * Math.sin(d)]; let worst = 0;
    for (let k = 0; k <= 2000; k++) { const t = d * k / 2000, p = [R * Math.cos(t), R * Math.sin(t)];
      worst = Math.max(worst, Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / Math.hypot(b[0] - a[0], b[1] - a[1])); }
    return worst; },
  'section.properties': i => { let shape, w, h;
    if (i.family === 'CHS') { const R = i.od_mm / 2, r = R - i.t_mm; shape = (x, y) => { const q = x * x + y * y; return q <= R * R && q >= r * r; }; w = h = i.od_mm; }
    else if (i.family === 'I') { shape = (x, y) => (Math.abs(y) >= i.d_mm / 2 - i.tf_mm ? Math.abs(x) <= i.bf_mm / 2 : Math.abs(x) <= i.tw_mm / 2); w = i.bf_mm; h = i.d_mm; }
    else { const ro = i.r_out_mm ?? 0, out = inRounded(i.b_mm, i.d_mm, ro), inn = inRounded(i.b_mm - 2 * i.t_mm, i.d_mm - 2 * i.t_mm, Math.max(0, ro - i.t_mm));
      shape = (x, y) => out(x, y) && !inn(x, y); w = i.b_mm; h = i.d_mm; }
    const r = raster(shape, w, h); return { area_mm2: r.area, ix_mm4: r.ix, iy_mm4: r.iy, zx_mm3: r.ix / (h / 2), mass_kg_m: r.area * 1e-6 * 7850 }; },
  'steel.mass': null,
  'panel.cylinder_grid': i => { const arc = numeric['arc.length'](i); let across = 1, along = 1;
    while (across * i.max_width_m < arc - 1e-9) across++; while (along * i.max_length_m < i.length_m - 1e-9) along++;
    return { count: across * along, across, along, width_m: arc / across, length_m: i.length_m / along }; },
  'panel.cone_development': i => {   // an isometry keeps both ring lengths: angle x outer = 2 pi big and angle x (outer - slant) = 2 pi small
    const big = Math.max(i.r1_m, i.r2_m), small = Math.min(i.r1_m, i.r2_m), s = Math.hypot(big - small, i.height_m);
    const outer = bisect(o => 2 * Math.PI * big / o * (o - s) - 2 * Math.PI * small, s * (1 + 1e-9), 1e6); let area = 0;
    for (let k = 0; k < 20000; k++) area += 2 * Math.PI * (small + (big - small) * (k + 0.5) / 20000) * s / 20000;
    return { outer_radius_m: outer, inner_radius_m: outer - s, angle_deg: 360 * big / outer, area_m2: area }; },
  'beam.deflection': i => {   // integrate curvature M / EI twice by the trapezium rule, then remove the rigid rotation so both ends sit at 0
    const L = i.span_m * 1000, n = 4000, h = L / n, EI = i.e_mpa * i.i_mm4, k = x => i.w_kn_m * x * (L - x) / 2 / EI;
    let slope = 0, y = 0, yMid = 0; for (let j = 1; j <= n; j++) { const s2 = slope + (k((j - 1) * h) + k(j * h)) / 2 * h; y += (slope + s2) / 2 * h; slope = s2; if (j === n / 2) yMid = y; }
    return Math.abs(yMid - y / 2); },
  'beam.moment': i => { let worst = 0; for (let j = 0; j <= 4000; j++) { const x = i.span_m * j / 4000; worst = Math.max(worst, i.w_kn_m * i.span_m / 2 * x - i.w_kn_m * x * x / 2); } return worst; },
  'frame.vault_counts': i => { const s = numeric['arch.segmental'](i); let ribs = 1, lines = 1;
    while ((ribs - 1) * i.rib_spacing_m < i.length_m - 1e-9) ribs++; while ((lines - 1) * i.purlin_spacing_m < s.length_m - 1e-9) lines++;
    return { ribs, purlin_lines: lines, rib_length_m: s.length_m }; },
};

// Largest relative difference between two values of the same shape (numbers, or arrays or flat objects of numbers and text).
// `scale` is the floor of the denominator: 1 makes the comparison absolute, for unit vectors and points with zero components.
// A text value (a curvature class) must be equal.
export function difference(got, want, scale = 1e-12) {
  if (typeof want === 'number') return typeof got === 'number' && Number.isFinite(got) ? Math.abs(got - want) / Math.max(Math.abs(want), scale) : Infinity;
  if (typeof want === 'string') return got === want ? 0 : Infinity;
  if (!got || typeof got !== 'object') return Infinity;
  return Math.max(0, ...Object.keys(want).map(k => difference(got[k], want[k], scale)));
}
