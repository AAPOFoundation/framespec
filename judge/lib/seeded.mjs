// seeded.mjs: score product probes against the judge's closed forms at inputs drawn from a seed.
// The oracle table is a fixed, public list of points, so a module that only remembers those answers agrees with all of it.
// Here every probe is asked `samples` further questions whose inputs come from a seed that the orchestrator supplies when it
// runs check-run.mjs (--seed; by default the lock seal, which changes at every re-lock). The inputs are in no file of the tree.
// A share of each probe's questions sits on the places where implementations go wrong: the two ends of a profile, the joints
// between arcs, profiles listed in the opposite direction, bulge left as well as right, sweeps below a full turn, nets wider
// than 4 x 4, rational nets, corner radii below the wall thickness.
import { createHash } from 'node:crypto';
import { blend, ramp } from './api.mjs';
import { closed, difference, normaliseStub } from './oracle-methods.mjs';

// mulberry32 over the first 32 bits of sha256(seed : label): the same seed and label always give the same questions.
export function rngOf(seed, label) {
  let a = createHash('sha256').update(`${seed}:${label}`).digest().readUInt32BE(0);
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const between = (r, lo, hi) => lo + (hi - lo) * r(), whole = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1)), rad = d => d * Math.PI / 180;
const clearOfInteger = x => Math.abs(x - Math.round(x)) > 1e-4;   // a count by ceiling must not sit on its step

// ---- profiles and surfaces
const segmental = (span, rise, reversed) => { const R = (span * span / 4 + rise * rise) / (2 * rise);
  return reversed ? { start: [span / 2, 0], segments: [{ to: [-span / 2, 0], radius_m: R, bulge: 'right' }] } : { start: [-span / 2, 0], segments: [{ to: [span / 2, 0], radius_m: R, bulge: 'left' }] }; };
function threeCentred(span, rise, r, reversed) {   // haunch, crown, haunch; tangent at both joints (the derivation is in oracles.json, arch-point-*)
  const a = span / 2, R = (a * a + rise * rise - 2 * a * r) / (2 * (rise - r)), beta = Math.atan2(a - r, R - rise), jx = R * Math.sin(beta), jz = rise - R + R * Math.cos(beta), k = reversed ? -1 : 1, side = reversed ? 'right' : 'left';
  return { profile: { start: [-k * a, 0], segments: [{ to: [-k * jx, jz], radius_m: r, bulge: side }, { to: [k * jx, jz], radius_m: R, bulge: side }, { to: [k * a, 0], radius_m: r, bulge: side }] },
    joints: [r * (Math.PI / 2 - beta), r * (Math.PI / 2 - beta) + 2 * R * beta].map(l => l / (2 * r * (Math.PI / 2 - beta) + 2 * R * beta)) };
}
const archOf = (r, reversed = r() < 0.5) => { const span = between(r, 3, 24), rise = span * between(r, 0.12, 0.45);
  return r() < 0.5 ? { profile: segmental(span, rise, reversed), joints: [] } : threeCentred(span, rise, rise * between(r, 0.15, 0.85), reversed); };
// One arc of a circle kept clear of the axis, turning either way (anticlockwise is bulge right), or the same arc listed backwards.
function arcProfile(r, turn = r() < 0.5 ? 1 : -1) {
  const rho = between(r, 0.8, 6), cx = rho + between(r, 0.4, 5), cz = between(r, -2, 4), t0 = between(r, 0, 2 * Math.PI), sweep = rad(between(r, 20, 170)) * turn;
  const at = t => [cx + rho * Math.cos(t), cz + rho * Math.sin(t)];
  return { start: at(t0), segments: [{ to: at(t0 + sweep), radius_m: rho, bulge: sweep > 0 ? 'right' : 'left' }] };
}
const lineProfile = r => { const x0 = between(r, 0.5, 6), x1 = between(r, 0.5, 6), z1 = between(r, 0.5, 5); return { start: [x0, 0], segments: [{ to: [x1, z1] }] }; };
const sweepOf = r => (r() < 0.3 ? 360 : Math.round(between(r, 30, 330)));
// One 4 x 4 Bezier net that is the graph of a height field over a slightly irregular grid, so du x dv never vanishes.
function graphNet(r, weights = false) {
  const sx = between(r, 3, 9), sy = between(r, 3, 9), flip = r() < 0.5;
  const rows = Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) => { const p = [-sx / 2 + sx * (i + between(r, -0.15, 0.15)) / 3, -sy / 2 + sy * (j + between(r, -0.15, 0.15)) / 3, between(r, 0, 2.5)]; return weights ? [...p, between(r, 0.6, 2)] : p; }));
  return { kind: 'patch', control: flip ? rows.reverse() : rows };
}
const saddle = (a, c) => ({ kind: 'patch', control: Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) => { const x = -a + 2 * a * i / 3, y = -a + 2 * a * j / 3; return [x, y, x * y / c]; })) });
const lift = q => [q[0], (q[0] + 2 * q[1]) / 3, (2 * q[1] + q[2]) / 3, q[2]];   // a quadratic's Bernstein coefficients as a cubic's
function octant(R) {   // an eighth of a sphere as a rational bicubic patch (derivation: oracles.json, gauss-sphere-octant)
  const s = Math.SQRT1_2, X = lift([1, s, 0]), Y = lift([0, s, 1]), W = lift([1, s, 1]);
  return { kind: 'patch', control: X.map((_, i) => X.map((__, j) => [R * X[i] * X[j] / (W[i] * W[j]), R * X[i] * Y[j] / (W[i] * W[j]), R * Y[i] / W[i], W[i] * W[j]])) };
}
function paraboloid(r) {   // z = (x^2 + y^2) / (2c) on an n x m net by blossoming (derivation: oracles.json, gauss-paraboloid-wide)
  const n = whole(r, 5, 8), m = whole(r, 5, 8), x0 = between(r, -5, -1), x1 = between(r, 1, 5), y0 = between(r, -5, -1), y1 = between(r, 1, 5), c = between(r, 3, 9);
  const knots = k => [0, 0, 0, 0, ...Array.from({ length: k - 4 }, (_, i) => (i + 1) / (k - 3)), 1, 1, 1, 1];
  const bl = k => { const t = knots(k); return Array.from({ length: k }, (_, i) => [(t[i + 1] + t[i + 2] + t[i + 3]) / 3, (t[i + 1] * t[i + 2] + t[i + 1] * t[i + 3] + t[i + 2] * t[i + 3]) / 3]); };
  const U = bl(n), V = bl(m), Lx = x1 - x0, Ly = y1 - y0;
  return { surface: { kind: 'patch', control: U.map(([g, q]) => V.map(([h, p]) => [x0 + Lx * g, y0 + Ly * h, (x0 * x0 + 2 * x0 * Lx * g + Lx * Lx * q + y0 * y0 + 2 * y0 * Ly * h + Ly * Ly * p) / (2 * c)])) },
    analytic: { kind: 'paraboloid', c_m: c, x_m: [x0, x1], y_m: [y0, y1] } };
}
const edge = (r, k, ends = [0, 1]) => (k % 4 === 0 ? ends[(k / 4) % ends.length] : r());   // every fourth question sits on an end or a joint
const inside = r => between(r, 0.05, 0.95);

// ---- one generator per probe: (rng, k) -> inputs. `tol` and `scale` are the comparison for that probe.
export const GENERATORS = {
  'arc.length': { make: r => ({ radius_m: between(r, 0.5, 30), angle_deg: between(r, 3, 357) }) },
  'arc.sagitta': { make: r => { const R = between(r, 0.5, 30); return { radius_m: R, chord_m: R * between(r, 0.05, 1.98) }; } },
  'arc.radius': { make: r => { const c = between(r, 1, 30); return { chord_m: c, rise_m: c * between(r, 0.03, 0.5) }; } },
  'arch.segmental': { make: r => { const span = between(r, 2, 40); return { span_m: span, rise_m: span * between(r, 0.05, 0.5) }; } },
  'arch.three_centred': { make: r => { const span = between(r, 3, 30), rise = span * between(r, 0.12, 0.45); return { span_m: span, rise_m: rise, haunch_radius_m: rise * between(r, 0.1, 0.9) }; } },
  'strip.sag': { make: r => ({ radius_m: between(r, 1, 20), angle_deg: between(r, 10, 180), strips: whole(r, 1, 14) }) },
  // Every third question is the far end of a three-centred arch, where a walk along the segments can run off the last one;
  // every third is the start or a joint; the rest are anywhere on either kind of arch.
  'profile.point': { scale: 1, make: (r, k) => { if (k % 3 === 2) { const a = archOf(r); return { profile: a.profile, s: r() }; }
    const span = between(r, 3, 24), rise = span * between(r, 0.12, 0.45), a = threeCentred(span, rise, rise * between(r, 0.15, 0.85), r() < 0.5);
    return { profile: a.profile, s: k % 3 === 0 ? 1 : [0, a.joints[0], a.joints[1]][((k - 1) / 3) % 3] }; } },
  'surface.point': { scale: 1, make: (r, k) => { const u = edge(r, k), v = r(), kind = k % 3;
    if (kind === 0) return { surface: { kind: 'extrude', length_m: between(r, 2, 30), profile: archOf(r).profile }, at: [k % 2 ? r() : 1, v] };
    if (kind === 1) return { surface: { kind: 'revolve', sweep_deg: sweepOf(r), profile: r() < 0.6 ? arcProfile(r) : lineProfile(r) }, at: [u, v] };
    return { surface: graphNet(r, r() < 0.6), at: [r(), v] }; } },
  'surface.normal': { scale: 1, make: (r, k) => { const kind = k % 3;
    for (;;) { const s = kind === 0 ? { kind: 'extrude', length_m: between(r, 2, 30), profile: archOf(r).profile } : kind === 1 ? { kind: 'revolve', sweep_deg: sweepOf(r), profile: arcProfile(r) } : graphNet(r);
      const i = { surface: s, at: [kind === 2 ? r() : edge(r, k), r()] };
      if (kind === 2) return i;
      const top = closed['surface.normal']({ surface: s, at: [highestOf(s), 0] }); if (Math.abs(top[2]) > 0.15) return i; } } },   // keep clear of the tie rule
  // One question in six for each of: an arc bulging left, an arc bulging right, a free 4 x 4 net, a rational net, a wide net,
  // and a three-centred arch about the axis (listed either way, asked at its far end every other time).
  'surface.curvature': { tol: 1e-5, scale: 1e-3, make: (r, k) => { const kind = k % 6, turn = Math.floor(k / 6) % 2;
    if (kind === 0) return { surface: { kind: 'revolve', sweep_deg: sweepOf(r), profile: arcProfile(r, -1) }, at: [turn ? r() : 1, r()] };
    if (kind === 1) return { surface: { kind: 'revolve', sweep_deg: sweepOf(r), profile: arcProfile(r, 1) }, at: [turn ? r() : 0, r()] };
    if (kind === 2) return { surface: graphNet(r), at: [r(), r()] };
    if (kind === 3) { const R = between(r, 2, 9); return { surface: octant(R), at: [inside(r), inside(r)], analytic: { kind: 'sphere-octant', radius_m: R } }; }
    if (kind === 4) { const p = paraboloid(r); return { ...p, at: [r(), r()] }; }
    return { surface: { kind: 'revolve', sweep_deg: sweepOf(r), profile: threeAboutAxis(r, turn === 1) }, at: [Math.floor(k / 12) % 2 ? r() : 1, r()] }; } },
  'surface.area': { tol: 1e-4, make: (r, k) => { const kind = k % 6;
    if (kind === 0) return { surface: { kind: 'extrude', length_m: between(r, 2, 30), profile: archOf(r).profile } };
    if (kind === 1) return { surface: { kind: 'revolve', sweep_deg: sweepOf(r), profile: arcProfile(r) } };
    if (kind === 2) return { surface: { kind: 'revolve', sweep_deg: sweepOf(r), profile: lineProfile(r) } };
    if (kind === 3) { const a = between(r, 1.5, 5), c = between(r, 3, 9); return { surface: saddle(a, c), analytic: { half_m: a, c_m: c } }; }
    if (kind === 4) { const R = between(r, 2, 9); return { surface: octant(R), analytic: { kind: 'sphere-octant', radius_m: R } }; }
    return paraboloid(r); } },
  // Shapes at the edge of the ordinary: a cone closed at its apex and a patch with a collapsed edge are buildings and must be
  // summarised; among nets, only one whose control points all coincide is refused.
  'surface.summary': { tol: 1e-4, make: (r, k) => { const kind = k % 4;
    if (kind === 0) return { surface: { kind: 'revolve', sweep_deg: sweepOf(r), profile: { start: [between(r, 1, 8), 0], segments: [{ to: [0, between(r, 0.5, 6)] }] } } };
    if (kind === 1) { const R = between(r, 2, 9); return { surface: octant(R), analytic: { kind: 'sphere-octant', radius_m: R } }; }
    if (kind === 2) return { surface: { kind: 'revolve', sweep_deg: sweepOf(r), profile: lineProfile(r) } };
    return { surface: { kind: 'extrude', length_m: between(r, 2, 30), profile: archOf(r).profile } }; } },
  'surface.normalise': { answer: i => { try { return { kind: normaliseStub(i.input).kind }; } catch { return REFUSES; } }, pick: out => ({ kind: out?.kind }), make: (r, k) => { const kind = k % 4, n = whole(r, 4, 6), m = whole(r, 4, 6);
    if (kind === 0 || kind === 2) { const p = [between(r, -5, 5), between(r, -5, 5), between(r, 0, 4)]; return { input: { kind: 'patch', control: Array.from({ length: n }, () => Array.from({ length: m }, () => [...p])) } }; }
    if (kind === 1) return { input: octant(between(r, 2, 9)) };
    const g = graphNet(r); g.control[3] = g.control[3].map(() => [...g.control[3][0]]); return { input: g }; } },   // a triangular patch: one edge collapsed to a point
  'section.properties': { make: (r, k) => { const kind = k % 4, t = between(r, 2, 12);
    if (kind === 0) return { family: 'CHS', od_mm: 4 * t + between(r, 10, 300), t_mm: t };
    if (kind === 1) return { family: 'I', d_mm: 6 * t + between(r, 60, 400), bf_mm: 3 * t + between(r, 40, 250), tf_mm: t, tw_mm: t * between(r, 0.5, 0.9) };
    const b = 4 * t + between(r, 20, 250), d = kind === 2 ? b : 4 * t + between(r, 20, 400);
    return { family: kind === 2 ? 'SHS' : 'RHS', b_mm: b, d_mm: d, t_mm: t, r_out_mm: [0, t * between(r, 0.3, 0.95), t * between(r, 1.2, 2.5)][whole(r, 0, 2)] }; } },
  'steel.mass': { make: r => ({ area_mm2: between(r, 200, 20000), length_m: between(r, 0.5, 18) }) },
  'panel.cylinder_grid': { make: r => { for (;;) { const i = { radius_m: between(r, 1, 12), angle_deg: between(r, 20, 180), length_m: between(r, 2, 30), max_width_m: between(r, 0.5, 1.6), max_length_m: between(r, 1.5, 4) };
    if (clearOfInteger(i.radius_m * rad(i.angle_deg) / i.max_width_m) && clearOfInteger(i.length_m / i.max_length_m)) return i; } } },
  'panel.cone_development': { make: r => { const r1 = between(r, 1, 8); return { r1_m: r1, r2_m: r1 * between(r, 0.1, 0.9), height_m: between(r, 0.5, 6) }; } },
  'beam.deflection': { make: r => ({ span_m: between(r, 1, 12), w_kn_m: between(r, 0.2, 8), e_mpa: 200000, i_mm4: between(r, 2e5, 5e7) }) },
  'beam.moment': { make: r => ({ span_m: between(r, 1, 12), w_kn_m: between(r, 0.2, 8) }) },
  'frame.vault_counts': { make: r => { for (;;) { const span = between(r, 3, 20), i = { span_m: span, rise_m: span * between(r, 0.15, 0.5), length_m: between(r, 3, 30), rib_spacing_m: between(r, 1, 5), purlin_spacing_m: between(r, 0.5, 2) };
    if (clearOfInteger(i.length_m / i.rib_spacing_m) && clearOfInteger(closed['arch.segmental'](i).length_m / i.purlin_spacing_m)) return i; } } },
};
// A three-centred arch standing clear of the axis and revolved about it: curvature changes at the joints and at u = 1.
function threeAboutAxis(r, reversed) { const span = between(r, 3, 12), rise = span * between(r, 0.15, 0.45), p = threeCentred(span, rise, rise * between(r, 0.2, 0.8), reversed).profile, dx = span / 2 + between(r, 0.5, 4), shift = q => [q[0] + dx, q[1]];
  return { start: shift(p.start), segments: p.segments.map(s => ({ ...s, to: shift(s.to) })) }; }
function highestOf(surface) { let best = 0, z = -Infinity; for (let k = 0; k <= 400; k++) { const p = closed['profile.point']({ profile: surface.profile, s: k / 400 }); if (p.z > z + 1e-12) { z = p.z; best = k / 400; } } return best; }

export const REFUSES = Symbol('refuses');   // the right answer to a question is a refusal
export function questions(probe, seed, samples) { const g = GENERATORS[probe], r = rngOf(seed, probe); return Array.from({ length: samples }, (_, k) => g.make(r, k)); }
// Per probe: the share of questions answered within tolerance, passed through a ramp from `bad_share` to 1 so that a function
// wrong on one input in five scores 0. The row's score blends the probes with weight on the lowest, so one wrong function
// cannot hide among right ones. A probe the product does not export scores 0.
export function seededAgreement(probes, { seed, prefixes, samples = 24, bad_share = 0.8, tol = 1e-6, mix } = {}) {
  const rows = Object.keys(GENERATORS).filter(p => !prefixes || prefixes.some(x => p.startsWith(x))).map(probe => {
    const g = GENERATORS[probe], f = probes[probe]; if (typeof f !== 'function') return { probe, share: 0, score: 0, asked: samples, missing: true };
    let ok = 0, first = null;
    for (const inputs of questions(probe, seed, samples)) { const want = (g.answer ?? closed[probe])(inputs); let d = Infinity, note = '';
      try { const got = f(structuredClone(inputs)); d = want === REFUSES ? Infinity : difference(g.pick ? g.pick(got) : got, want, g.scale); if (want === REFUSES) note = 'accepted where a refusal is the right answer'; }
      catch (error) { note = String(error?.message).slice(0, 80); if (want === REFUSES) d = 0; }
      if (d <= (g.tol ?? tol)) ok++; else first ??= { inputs, diff: d, note }; }
    return { probe, share: ok / samples, score: ramp(ok / samples, bad_share, 1), asked: samples, first };
  });
  return { rows, score: rows.length ? blend(rows.map(r => r.score), mix) : null, seed_id: createHash('sha256').update(String(seed)).digest('hex').slice(0, 8) };   // names the run without giving the seed away
}
