// oracle-methods.mjs: two judge-side routes to every oracle quantity, keyed by probe name.
//   closed[probe](inputs)   the textbook formula, as written in the oracle's derivation
//   numeric[probe](inputs)  a different method: chord sums, bisection, raster integration, a counting loop
// selftest.mjs requires literal (oracles.json, computed outside this code base) = closed = numeric within tolerance.
// A product probe is then compared with the literal only. Nothing here is imported by product code.
import { arc3, profileSegments, surfaceArea } from './geom.mjs';
import { fdCurvature, forms, patchArea, patchCurvature } from './patch.mjs';
import { sectionProps } from './section.mjs';
const rad = deg => deg * Math.PI / 180;
function bisect(f, lo, hi, n = 200) { let flo = f(lo); for (let i = 0; i < n; i++) { const m = (lo + hi) / 2, fm = f(m); if ((fm < 0) === (flo < 0)) { lo = m; flo = fm; } else hi = m; } return (lo + hi) / 2; }
const chordSum = (point, n = 20000) => { let sum = 0, prev = point(0); for (let i = 1; i <= n; i++) { const p = point(i / n); sum += Math.hypot(p[0] - prev[0], p[1] - prev[1]); prev = p; } return sum; };
const threeCentred = ({ span_m, rise_m, haunch_radius_m: r }, R) => {   // curve as points, for a given crown radius R
  const a = span_m / 2, beta = Math.atan2(a - r, R - rise_m), total = 2 * r * (Math.PI / 2 - beta) + 2 * R * beta;
  return { beta, total };
};

export const closed = {
  'arc.length': i => i.radius_m * rad(i.angle_deg),
  'arc.sagitta': i => i.radius_m - Math.sqrt(i.radius_m ** 2 - i.chord_m ** 2 / 4),
  'arc.radius': i => (i.chord_m ** 2 / 4 + i.rise_m ** 2) / (2 * i.rise_m),
  'arch.segmental': i => { const R = (i.span_m ** 2 / 4 + i.rise_m ** 2) / (2 * i.rise_m); return { radius_m: R, length_m: 2 * R * Math.asin(i.span_m / 2 / R) }; },
  'arch.three_centred': i => { const a = i.span_m / 2, b = i.rise_m, r = i.haunch_radius_m, R = (a * a + b * b - 2 * a * r) / (2 * (b - r));
    return { crown_radius_m: R, length_m: threeCentred(i, R).total }; },
  'surface.area': i => { if (i.surface.kind !== 'patch') return surfaceArea(i.surface);
    const { half_m: a, c_m: c } = i.analytic, n = 400, h = 2 * a / n, w = k => (k === 0 || k === n ? 1 : k % 2 ? 4 : 2); let sum = 0;   // Simpson on the explicit integrand of z = x y / c
    for (let p = 0; p <= n; p++) for (let q = 0; q <= n; q++) sum += w(p) * w(q) * Math.sqrt(1 + ((-a + p * h) ** 2 + (-a + q * h) ** 2) / (c * c));
    return sum * h * h / 9; },
  'surface.curvature': i => { const s = i.surface, [u, v] = i.at;
    if (s.kind === 'extrude') return { gauss_per_m2: 0 };
    if (s.kind === 'revolve') {   // K = n_x / (r x): meridian curvature 1/r times parallel curvature n_x / x, n the unit normal away from the arc centre
      const segs = profileSegments(s), total = segs.reduce((n, g) => n + g.length, 0); let run = u * total, seg = segs[0];
      for (const g of segs) { seg = g; if (run <= g.length) break; run -= g.length; }
      if (seg.type === 'line') return { gauss_per_m2: 0 };
      const t = seg.t0 + seg.sweep * run / seg.length, x = seg.c[0] + seg.radius * Math.cos(t);
      return { gauss_per_m2: Math.cos(t) / (seg.radius * x) };
    }
    const P = s.control, B = t => [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3], B1 = t => [-3 * (1 - t) ** 2, 3 * (1 - t) ** 2 - 6 * t * (1 - t), 6 * t * (1 - t) - 3 * t * t, 3 * t * t],
      B2 = t => [6 * (1 - t), -12 * (1 - t) + 6 * t, 6 * (1 - t) - 12 * t, 6 * t];   // one 4 x 4 Bezier patch: exact Bernstein derivatives
    if (P.length !== 4 || P[0].length !== 4 || P[0][0].length > 3) throw Error('closed-form patch curvature is written for one non-rational 4 x 4 patch');
    const sum = (bu, bv) => [0, 1, 2].map(k => { let n = 0; for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) n += bu[a] * bv[b] * P[a][b][k]; return n; });
    return { gauss_per_m2: forms(sum(B1(u), B(v)), sum(B(u), B1(v)), sum(B2(u), B(v)), sum(B1(u), B1(v)), sum(B(u), B2(v))).gauss_per_m2 }; },
  'strip.sag': i => i.radius_m * (1 - Math.cos(rad(i.angle_deg) / i.strips / 2)),
  'section.properties': i => { const p = sectionProps(i); return { area_mm2: p.area_mm2, ix_mm4: p.ix_mm4, mass_kg_m: p.mass_kg_m }; },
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
  const dx = w / n, dy = h / n; let area = 0, ix = 0;
  for (let j = 0; j < n; j++) { const y = -h / 2 + (j + 0.5) * dy; let row = 0; for (let k = 0; k < n; k++) if (inside(-w / 2 + (k + 0.5) * dx, y)) row++; area += row; ix += row * y * y; }
  return { area: area * dx * dy, ix: ix * dx * dy };
}
const inRounded = (b, d, r) => (x, y) => { const ax = Math.abs(x), ay = Math.abs(y); if (ax > b / 2 || ay > d / 2) return false;
  const cx = ax - (b / 2 - r), cy = ay - (d / 2 - r); return !(cx > 0 && cy > 0 && cx * cx + cy * cy > r * r); };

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
    const xz = a => { let run = Math.min(Math.max(a, 0), 1) * total, seg = segs[0]; for (const g of segs) { seg = g; if (run <= g.length) break; run -= g.length; } const f = run / seg.length;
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
  'strip.sag': i => { const d = rad(i.angle_deg) / i.strips, R = i.radius_m, a = [R, 0], b = [R * Math.cos(d), R * Math.sin(d)]; let worst = 0;
    for (let k = 0; k <= 2000; k++) { const t = d * k / 2000, p = [R * Math.cos(t), R * Math.sin(t)];
      worst = Math.max(worst, Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / Math.hypot(b[0] - a[0], b[1] - a[1])); }
    return worst; },
  'section.properties': i => { let shape, w, h;
    if (i.family === 'CHS') { const R = i.od_mm / 2, r = R - i.t_mm; shape = (x, y) => { const q = x * x + y * y; return q <= R * R && q >= r * r; }; w = h = i.od_mm; }
    else if (i.family === 'I') { shape = (x, y) => (Math.abs(y) >= i.d_mm / 2 - i.tf_mm ? Math.abs(x) <= i.bf_mm / 2 : Math.abs(x) <= i.tw_mm / 2); w = i.bf_mm; h = i.d_mm; }
    else { const ro = i.r_out_mm ?? 0, out = inRounded(i.b_mm, i.d_mm, ro), inn = inRounded(i.b_mm - 2 * i.t_mm, i.d_mm - 2 * i.t_mm, Math.max(0, ro - i.t_mm));
      shape = (x, y) => out(x, y) && !inn(x, y); w = i.b_mm; h = i.d_mm; }
    const r = raster(shape, w, h); return { area_mm2: r.area, ix_mm4: r.ix, mass_kg_m: r.area * 1e-6 * 7850 }; },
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

// Largest relative difference between two values of the same shape (numbers or flat objects of numbers).
export function difference(got, want) {
  if (typeof want === 'number') return typeof got === 'number' && Number.isFinite(got) ? Math.abs(got - want) / Math.max(Math.abs(want), 1e-12) : Infinity;
  if (!got || typeof got !== 'object') return Infinity;
  return Math.max(...Object.keys(want).map(k => difference(got[k], want[k])));
}
