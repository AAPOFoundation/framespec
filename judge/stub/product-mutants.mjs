// PRODUCT MUTANTS: deliberately wrong products, each with one fault a real build can contain. The judge must reject every
// one: selftest.mjs scores each with the package arithmetic of thresholds.json, taking the builder's own tests, lint and the
// type check at 1 (their most favourable), and requires the total to fall below the package's bar. A mutant that is accepted
// is a hole in the judge. The kinds follow the stage 1 validator's nineteen copies (review/s1-validator.md, 12 Nov 2026):
// a lookup table of the oracle answers, a flipped normal, bulge left mishandled, weights ignored, wide nets wrong, iy and zx
// wrong, and the end-tangent fault that review found in the product. These are test doubles for the judge, built on the
// judge's own closed forms; nothing here is product code.
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { JUDGE, readJson } from '../lib/api.mjs';
import { profileSegments } from '../lib/geom.mjs';
import { along, closed, numeric, normaliseStub } from '../lib/oracle-methods.mjs';
import { forms, patchPoint } from '../lib/patch.mjs';
import { roundedRect } from '../lib/section.mjs';
import { add, mul } from '../lib/geom.mjs';
import { RULES, adjacency, buildCage, cageProbes, maskAfter, meshOf, ringOf, refineTo, vertexInfo, windowOf } from '../lib/cage.mjs';

const good = { ...closed, 'surface.normalise': i => normaliseStub(i.input) }, rad = d => d * Math.PI / 180;
const mapArcs = (surface, f) => ({ ...surface, profile: { ...surface.profile, segments: surface.profile.segments.map(s => (s.radius_m === undefined ? s : f(s))) } });
// Answers remembered for the public oracle inputs and for nothing else.
const table = new Map(readJson(join(JUDGE, 'oracles.json')).oracles.map(o => [JSON.stringify([o.probe, o.inputs]), o]));
const lookup = Object.fromEntries(Object.keys(good).map(probe => [probe, i => { const o = table.get(JSON.stringify([probe, i]));
  if (!o) return typeof closed[probe]?.(i) === 'number' ? 1 : {}; if (o.refuses !== undefined) throw Error('surface.control: all control points coincide'); return o.value; }]));
// Patch routes that work on any net (the judge's evaluator with finite differences), for mutants that alter the net itself.
const viaNet = change => ({
  'surface.curvature': i => (i.surface.kind === 'patch' ? numeric['surface.curvature']({ surface: change(i.surface), at: i.at }) : closed['surface.curvature'](i)),
  'surface.area': i => (i.surface.kind === 'patch' ? numeric['surface.area']({ surface: change(i.surface) }) : closed['surface.area'](i)),
  'surface.point': i => (i.surface.kind === 'patch' ? patchPoint(change(i.surface), i.at[0], i.at[1]) : closed['surface.point'](i)),
  'surface.normal': i => (i.surface.kind === 'patch' ? numeric['surface.normal']({ surface: change(i.surface), at: i.at }) : closed['surface.normal'](i)),
  'surface.summary': i => (i.surface.kind === 'patch' ? numeric['surface.summary']({ surface: change(i.surface) }) : closed['surface.summary'](i)),
});
// The stage 1 fault: the walk along the profile runs off the last segment at s = 1 and reports the tangent of that segment's start.
const lastStart = profile => { const segs = profileSegments({ profile }), total = segs.reduce((n, g) => n + g.length, 0); return (total - segs.at(-1).length) / total + 1e-12; };
const runOff = (profile, s) => { const p = along(profile, s); if (s < 1 || profile.segments.length < 2) return p; const q = along(profile, lastStart(profile)); return { ...p, tx: q.tx, tz: q.tz, t: q.t }; };
// u taken as an equal share per segment instead of a share of the length.
const bySegment = (profile, s) => { const segs = profileSegments({ profile }), total = segs.reduce((n, g) => n + g.length, 0), k = Math.min(segs.length - 1, Math.floor(s * segs.length)), f = s * segs.length - k;
  return along(profile, (segs.slice(0, k).reduce((n, g) => n + g.length, 0) + f * segs[k].length) / total); };
const swept = (i, at, y = (v, s) => v * s.length_m) => { const s = i.surface, [u, v] = i.at, p = at(s.profile, u); if (s.kind === 'extrude') return [p.x, y(v, s), p.z];
  const phi = v * rad(s.sweep_deg ?? 360); return [p.x * Math.cos(phi), p.x * Math.sin(phi), p.z]; };
const rawNormal = i => { const s = i.surface; if (s.kind === 'patch') { const n = closed['surface.normal'](i); return bezRaw(s, 0.5, 0.5) < 0 ? n.map(x => -x) : n; }   // undo the one reversal the convention applies
  const p = along(s.profile, i.at[0]), phi = i.at[1] * rad(s.sweep_deg ?? 360); return s.kind === 'extrude' ? [-p.tz, 0, p.tx] : [-p.tz * Math.cos(phi), -p.tz * Math.sin(phi), p.tx]; };
const bezRaw = (s, u, v) => { const h = 1e-5, P = (a, b) => patchPoint(s, a, b), du = P(u + h, v).map((x, k) => x - P(u - h, v)[k]), dv = P(u, v + h).map((x, k) => x - P(u, v - h)[k]); return du[0] * dv[1] - du[1] * dv[0]; };
const B = t => [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3], B1 = t => [-3 * (1 - t) ** 2, 3 * (1 - t) ** 2 - 6 * t * (1 - t), 6 * t * (1 - t) - 3 * t * t, 3 * t * t], B2 = t => [6 * (1 - t), -12 * (1 - t) + 6 * t, 6 * (1 - t) - 12 * t, 6 * t];
const bez = (P, bu, bv) => [0, 1, 2].map(k => { let n = 0; for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) n += bu[a] * bv[b] * P[a][b][k]; return n; });
const section = change => i => { const p = closed['section.properties'](i); return { ...p, ...change(p, i) }; };

// Each mutant: { id, pkg, what, probes } or { id, pkg, what, contract } (a wrong catalogue or model behind right probes).
export const MUTANTS = [
  ...['fs-core', 'fs-curve', 'fs-frame', 'fs-panel'].map(pkg => ({ id: `lookup-table:${pkg}`, pkg, what: 'answers the oracle inputs from a table of the literals and nothing else', probes: lookup })),
  { id: 'normal-flipped', pkg: 'fs-curve', what: 'the normal points to the interior', probes: { ...good, 'surface.normal': i => closed['surface.normal'](i).map(x => -x) } },
  { id: 'normal-follows-listing', pkg: 'fs-curve', what: 'the normal is du x dv as listed, so reversing a profile or a net reverses it', probes: { ...good, 'surface.normal': rawNormal } },
  { id: 'bulge-left-as-right', pkg: 'fs-curve', what: 'revolve curvature reads every arc as bulging right', probes: { ...good, 'surface.curvature': i => closed['surface.curvature'](i.surface.kind === 'revolve' ? { ...i, surface: mapArcs(i.surface, s => ({ ...s, bulge: 'right' })) } : i) } },
  { id: 'weights-ignored', pkg: 'fs-curve', what: 'a rational net is evaluated as if every weight were 1', probes: { ...good, ...viaNet(s => ({ ...s, control: s.control.map(r => r.map(q => q.slice(0, 3))) })) } },
  { id: 'wide-net-as-one-patch', pkg: 'fs-curve', what: 'only the first 4 x 4 control points of a wider net are read', probes: { ...good, ...viaNet(s => ({ ...s, control: s.control.slice(0, 4).map(r => r.slice(0, 4)) })) } },
  { id: 'end-tangent-of-last-arc-start', pkg: 'fs-curve', what: 'at s = 1 the tangent of the start of the last arc is returned (the stage 1 fault)',
    probes: { ...good, 'profile.point': i => { const p = runOff(i.profile, i.s); return { x: p.x, z: p.z, tx: p.tx, tz: p.tz }; },
      'surface.normal': i => { const s = i.surface; if (s.kind === 'patch' || i.at[0] < 1 || s.profile.segments.length < 2) return closed['surface.normal'](i);
        const m = along(s.profile, 0.5), ref = closed['surface.normal']({ surface: s, at: [0.5, 0] }), k = Math.sign(ref[0] * -m.tz + ref[2] * m.tx) || 1;   // the exterior sign, read where the walk is right
        const q = runOff(s.profile, 1), phi = i.at[1] * rad(s.sweep_deg ?? 360), nx = -q.tz * k, nz = q.tx * k; return s.kind === 'extrude' ? [nx, 0, nz] : [nx * Math.cos(phi), nx * Math.sin(phi), nz]; } } },
  { id: 'sweep-ignored', pkg: 'fs-curve', what: 'a revolve is always measured as a full turn', probes: { ...good, 'surface.area': i => closed['surface.area'](i.surface.kind === 'revolve' ? { ...i, surface: { ...i.surface, sweep_deg: 360 } } : i),
    'surface.point': i => closed['surface.point'](i.surface.kind === 'revolve' ? { ...i, surface: { ...i.surface, sweep_deg: 360 } } : i) } },
  { id: 'extrude-v-unscaled', pkg: 'fs-curve', what: 'a point on an extrude has y = v, not v x length', probes: { ...good, 'surface.point': i => (i.surface.kind === 'extrude' ? swept(i, along, v => v) : closed['surface.point'](i)) } },
  { id: 'u-by-segment', pkg: 'fs-curve', what: 'u is shared equally between segments instead of following length', probes: { ...good, 'profile.point': i => { const p = bySegment(i.profile, i.s); return { x: p.x, z: p.z, tx: p.tx, tz: p.tz }; },
    'surface.point': i => (i.surface.kind === 'patch' ? closed['surface.point'](i) : swept(i, bySegment)) } },
  { id: 'patch-curvature-no-mixed-term', pkg: 'fs-curve', what: 'the mixed second derivative is dropped, which is right only at the centre of a symmetric saddle',
    probes: { ...good, 'surface.curvature': i => { const s = i.surface, [u, v] = i.at; if (s.kind !== 'patch' || i.analytic || s.control.length !== 4 || s.control[0].length !== 4) return closed['surface.curvature'](i);
      return { gauss_per_m2: forms(bez(s.control, B1(u), B(v)), bez(s.control, B(u), B1(v)), bez(s.control, B2(u), B(v)), [0, 0, 0], bez(s.control, B(u), B2(v))).gauss_per_m2 }; } } },
  { id: 'curvature-sign-lost', pkg: 'fs-curve', what: 'Gaussian curvature is reported without its sign', probes: { ...good, 'surface.curvature': i => ({ gauss_per_m2: Math.abs(closed['surface.curvature'](i).gauss_per_m2) }) } },
  { id: 'chord-for-arc-length', pkg: 'fs-curve', what: 'an arc is measured by its chord', probes: { ...good, 'arc.length': i => 2 * i.radius_m * Math.sin(rad(i.angle_deg) / 2) } },
  { id: 'apex-cone-throws', pkg: 'fs-curve', what: 'a summary fails on a cone that closes at its apex and on a collapsed patch edge', probes: { ...good, 'surface.summary': i => { const s = i.surface;
    if ((s.kind === 'revolve' && [s.profile.start, ...s.profile.segments.map(g => g.to)].some(p => p[0] === 0)) || (s.kind === 'patch' && s.control.some(r => r.every(q => q[0] === r[0][0] && q[1] === r[0][1] && q[2] === r[0][2])))) throw Error('surface.normal: singular surface point');
    return closed['surface.summary'](i); } } },
  { id: 'identical-net-accepted', pkg: 'fs-curve', what: 'sixteen identical control points pass normalise', probes: { ...good, 'surface.normalise': i => i.input } },
  { id: 'iy-equals-ix', pkg: 'fs-core', what: 'the minor-axis second moment repeats the major-axis one', probes: { ...good, 'section.properties': section(p => ({ iy_mm4: p.ix_mm4 })) } },
  { id: 'zx-over-full-depth', pkg: 'fs-core', what: 'the section modulus divides by the depth instead of half of it', probes: { ...good, 'section.properties': section(p => ({ zx_mm3: p.zx_mm3 / 2 })) } },
  { id: 'inner-radius-unclamped', pkg: 'fs-core', what: 'the inner corner radius is r_out - t even when that is negative',
    probes: { ...good, 'section.properties': i => { if (!(i.family === 'SHS' || i.family === 'RHS') || (i.r_out_mm ?? 0) >= i.t_mm) return closed['section.properties'](i);
      const ro = i.r_out_mm ?? 0, ri = ro - i.t_mm, o = roundedRect(i.b_mm, i.d_mm, ro), n = roundedRect(i.b_mm - 2 * i.t_mm, i.d_mm - 2 * i.t_mm, ri), oy = roundedRect(i.d_mm, i.b_mm, ro), ny = roundedRect(i.d_mm - 2 * i.t_mm, i.b_mm - 2 * i.t_mm, ri);
      return { area_mm2: o.area - n.area, ix_mm4: o.ix - n.ix, iy_mm4: oy.ix - ny.ix, zx_mm3: (o.ix - n.ix) / (i.d_mm / 2), mass_kg_m: (o.area - n.area) * 1e-6 * 7850 }; } } },
  { id: 'i-section-web-full-depth', pkg: 'fs-core', what: 'the web of an I-section is counted over the full depth', probes: { ...good, 'section.properties': section((p, i) => (i.family === 'I' ? { area_mm2: p.area_mm2 + 2 * i.tf_mm * i.tw_mm, mass_kg_m: (p.area_mm2 + 2 * i.tf_mm * i.tw_mm) * 1e-6 * 7850 } : {})) } },
  { id: 'corners-ignored', pkg: 'fs-core', what: 'hollow sections are computed with sharp corners', probes: { ...good, 'section.properties': i => closed['section.properties']({ ...i, r_out_mm: 0 }) } },
  { id: 'density-7800', pkg: 'fs-core', what: 'steel mass uses 7,800 kg/m3', probes: { ...good, 'steel.mass': i => i.area_mm2 * 1e-6 * i.length_m * 7800 } },
  { id: 'deflection-without-5', pkg: 'fs-frame', what: 'the 5 is dropped from 5 w L^4 / (384 E I)', probes: { ...good, 'beam.deflection': i => closed['beam.deflection'](i) / 5 } },
  { id: 'moment-fixed-ends', pkg: 'fs-frame', what: 'the span moment is w L^2 / 12', probes: { ...good, 'beam.moment': i => i.w_kn_m * i.span_m ** 2 / 12 } },
  { id: 'ribs-one-short', pkg: 'fs-frame', what: 'the last rib is left out', probes: { ...good, 'frame.vault_counts': i => { const c = closed['frame.vault_counts'](i); return { ...c, ribs: c.ribs - 1 }; } } },
  { id: 'panels-rounded-down', pkg: 'fs-panel', what: 'the panel count across the curve is rounded down, so panels exceed the sheet', probes: { ...good, 'panel.cylinder_grid': i => { const g = closed['panel.cylinder_grid'](i), across = Math.max(1, Math.floor(i.radius_m * rad(i.angle_deg) / i.max_width_m)); return { ...g, across, count: across * g.along, width_m: i.radius_m * rad(i.angle_deg) / across }; } } },
  { id: 'cone-angle-in-radians', pkg: 'fs-panel', what: 'the sector angle is reported in radians under a _deg key', probes: { ...good, 'panel.cone_development': i => { const c = closed['panel.cone_development'](i); return { ...c, angle_deg: rad(c.angle_deg) }; } } },
  { id: 'cone-height-for-slant', pkg: 'fs-panel', what: 'the cone pattern uses the height where the slant length belongs', probes: { ...good, 'panel.cone_development': i => { const big = Math.max(i.r1_m, i.r2_m), small = Math.min(i.r1_m, i.r2_m), outer = big * i.height_m / (big - small);
    return { outer_radius_m: outer, inner_radius_m: outer - i.height_m, angle_deg: 360 * big / outer, area_m2: Math.PI * (big + small) * i.height_m }; } } },
];

// A catalogue and a spec hash that behave as the contract asks, over the fixture data; and three that do not.
export function contractStub(fault) {
  const data = join(JUDGE, 'fixtures', 'data'), limits = readJson(join(data, 'limits.json')), pick = (tree, path) => path.split('.').reduce((o, k) => o?.[k], tree);
  const stamp = (file, row) => (row.source !== undefined || row.verified !== undefined ? { source: row.source, verified: row.verified } : { source: file.source, verified: file.verified });
  const read = (sub, key) => loadFiles(data, sub).flatMap(file => file[key].map(r => ({ name: r.name, ...stamp(file, r), ...(fault === 'verified-always-true' ? { verified: true } : {}) })));
  const canon = v => (Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v));
  return { dataDir: data,
    catalog: { sections: () => read('catalog', 'sections'), sheets: () => read('cladding', 'sheets'), limit: (path, profile) => ((fault === 'limit-ignores-profile' ? undefined : pick(profile?.limits, path)) ?? pick(limits, path)).value },
    specHash: ({ id, ...rest }) => createHash('sha256').update(canon(fault === 'hash-includes-id' ? { id, ...rest } : rest)).digest('hex').slice(0, 16) };
}
const loadFiles = (data, sub) => readdirSync(join(data, sub)).filter(n => n.endsWith('.json')).sort().map(n => readJson(join(data, sub, n)));
export const CONTRACT_MUTANTS = [
  { id: 'verified-always-true', pkg: 'fs-core', what: 'every catalogue row is reported as verified' },
  { id: 'limit-ignores-profile', pkg: 'fs-core', what: 'a fabrication profile cannot override a limit' },
  { id: 'hash-includes-id', pkg: 'fs-core', what: 'renaming a design changes its hash' },
];
export const goodProbes = good;

// Cage mutants (fs-judge18): wrong cage products, each with one fault a build of the contract can contain, built on the
// judge's own kernel (lib/cage.mjs). `row` names the stage row that must score the mutant at or below fixtures.bad_max.
// Each mutant carries the right stub's other probes, so that the package arithmetic of selftest part 7 sees only its cage fault.
const cageGood = cageProbes();
const memoOf = f => { const m = new Map(); return i => { const k = JSON.stringify(i.surface); if (!m.has(k)) m.set(k, f(i.surface)); return m.get(k); }; };
const sumOf = (P, list) => list.reduce((s, x) => add(s, P[x]), [0, 0, 0]);
// A product built on rules of its own: its points by local refinement on those rules, its vertex positions as the mask read
// after two steps of each vertex's ring on those rules (what a product that refines before masking returns).
const onRules = rules => { const p = cageProbes({ rules }), mesh = memoOf(s => meshOf(buildCage(s)));
  return { ...p, 'cage.vertex': i => ({ ...p['cage.vertex'](i), p: maskAfter(mesh(i), i.vertex, 2, rules) }) }; };
const nMinus2 = { ...RULES, vertex: x => (x.k <= 1 ? mul(add(add(x.Q, mul(x.M, 2)), mul(x.P, x.n - 2)), 1 / x.n) : RULES.vertex(x)) };
// fs-judge20 (review s14 finding 6): the corner rule (three or more sharp edges: P unchanged) replaced by the crease rule on the
// first two sharp neighbours.
const cornerAsCrease = { ...RULES, vertex: x => (x.k >= 3 ? mul(add(add(x.A, x.B), mul(x.P, 6)), 1 / 8) : RULES.vertex(x)) };
// cage.point exact on the 1/8 lattice of each face and bilinear between its four nearest lattice values.
function eighthsPoint(i) {
  const [s, t] = i.at, at = (a, b) => cageGood['cage.point']({ ...i, at: [a / 8, b / 8] }); if (Number.isInteger(s * 8) && Number.isInteger(t * 8)) return cageGood['cage.point'](i);
  const a = Math.min(7, Math.floor(s * 8)), b = Math.min(7, Math.floor(t * 8)), u = s * 8 - a, v = t * 8 - b;
  return add(add(mul(at(a, b), (1 - u) * (1 - v)), mul(at(a + 1, b), u * (1 - v))), add(mul(at(a + 1, b + 1), u * v), mul(at(a, b + 1), (1 - u) * v)));
}
const nearCorner = at => Math.min(...[[0, 0], [1, 0], [1, 1], [0, 1]].map(c => Math.max(Math.abs(at[0] - c[0]), Math.abs(at[1] - c[1])))) < 1e-3;
const boundarySmooth = { ...RULES, edge: x => (x.boundary ? mul(add(add(x.a, x.b), x.faces[0]), 1 / 3) : RULES.edge(x)) };
// Two whole-cage steps, then the level-2 square holding (s, t) read bilinearly from its raw corners.
const bilinear = memoOf(s => { const L = refineTo(meshOf(buildCage(s)), 2)[2], ids = buildCage(s).faces.map(f => f.id); return { L, ids }; });
function bilinearPoint(i) {
  const { L, ids } = bilinear(i), f = ids.indexOf(i.face), [s, t] = i.at; if (f < 0) throw Error(`cage.point: no face ${i.face}`);
  for (let q = 0; q < L.F.length; q++) { const o = L.origin[q]; if (o.face !== f) continue; const xs = o.corners.map(c => c[0]), ys = o.corners.map(c => c[1]), s0 = Math.min(...xs), t0 = Math.min(...ys);
    if (s < s0 || s > s0 + 0.25 || t < t0 || t > t0 + 0.25) continue; const a = (s - s0) / 0.25, b = (t - t0) / 0.25, at = (x, y) => L.P[L.F[q][o.corners.findIndex(c => c[0] === x && c[1] === y)]];
    return add(add(mul(at(s0, t0), (1 - a) * (1 - b)), mul(at(s0 + 0.25, t0), a * (1 - b))), add(mul(at(s0 + 0.25, t0 + 0.25), a * b), mul(at(s0, t0 + 0.25), (1 - a) * b))); }
  throw Error('cage.point: parameter outside the face');
}
const CAGED = [
  { id: 'cage-vertex-rule-n-2', pkg: 'fs-cage-core', row: 'cage-limit-mask', what: "the vertex rule's (n - 3) written as (n - 2)", probes: onRules(nMinus2) },
  { id: 'cage-mask-4-1-swapped', pkg: 'fs-cage-core', row: 'cage-limit-mask', what: 'the position mask with the edge weight 4 and the diagonal weight 1 swapped',
    probes: { ...cageGood, 'cage.vertex': (() => { const mesh = memoOf(s => { const m = meshOf(buildCage(s)); return { m, adj: adjacency(m) }; });
      return i => { const r = cageGood['cage.vertex'](i), { m, adj } = mesh(i), info = vertexInfo(m, adj, i.vertex); if (info.k !== 0) return r; const g = ringOf(m, adj, i.vertex), n = info.n;
        return { ...r, p: mul(add(add(mul(m.P[i.vertex], n * n), sumOf(m.P, g.e)), mul(sumOf(m.P, g.f), 4)), 1 / (n * (n + 5))) }; }; })() } },
  { id: 'cage-boundary-edge-smooth', pkg: 'fs-cage-core', row: 'cage-convergence', what: 'a boundary edge point made by the smooth rule over its one face', probes: cageProbes({ rules: boundarySmooth }) },
  { id: 'cage-reflected-row-omitted', pkg: 'fs-cage-core', row: 'cage-regular-bicubic', what: 'on a sharp side the window repeats the edge row instead of reflecting it',
    probes: cageProbes({ window: (m, a, f, reg) => windowOf(m, a, f, reg, { reflect: false }) }) },
  { id: 'cage-window-transposed', pkg: 'fs-cage-core', row: 'cage-regular-bicubic', what: 'the window read with s and t exchanged',
    probes: cageProbes({ window: (m, a, f, reg) => { const W = windowOf(m, a, f, reg); return W && W.map((row, i) => row.map((_, j) => W[j][i])); } }) },
  { id: 'cage-normal-flipped-one-face', pkg: 'fs-cage-core', row: 'cage-normal-agreement', what: 'the normal of face top-0-0 points inwards',
    probes: { ...cageGood, 'cage.normal': i => { const n = cageGood['cage.normal'](i); return i.face === 'top-0-0' ? n.map(x => -x) : n; } } },
  { id: 'cage-bilinear-after-two', pkg: 'fs-cage-core', row: 'cage-convergence', what: 'evaluation stopped after two refinements and read bilinearly', probes: { ...cageGood, 'cage.point': bilinearPoint } },
  { id: 'cage-cycle-reversed-one-face', pkg: 'fs-cage-core', row: 'cage-watertight', what: 'the first face of the built cage listed clockwise',
    probes: { ...cageGood, 'cage.build': i => { const c = cageGood['cage.build'](i); c.faces[0].v.reverse(); return c; } } },
  { id: 'cage-face-missing', pkg: 'fs-cage-core', row: 'cage-watertight', what: 'the last face left out of the built cage',
    probes: { ...cageGood, 'cage.build': i => { const c = cageGood['cage.build'](i); c.faces.pop(); return c; } } },
  { id: 'cage-corner-rule-as-crease', pkg: 'fs-cage-ops', row: 'cage-convergence', what: 'a vertex of three or more sharp edges moved by the crease rule instead of kept', probes: onRules(cornerAsCrease) },
  { id: 'cage-point-bilinear-between-eighths', pkg: 'fs-cage-core', row: 'cage-regular-bicubic', what: 'cage.point exact on the 1/8 lattice and bilinear between it', probes: { ...cageGood, 'cage.point': eighthsPoint } },
  { id: 'cage-normal-flipped-away-from-corners', pkg: 'fs-cage-core', row: 'cage-normal-agreement', what: 'the normal points inwards everywhere farther than 1e-3 from a face corner',
    probes: { ...cageGood, 'cage.normal': i => { const n = cageGood['cage.normal'](i); return nearCorner(i.at) ? n : n.map(x => -x); } } },
  { id: 'cage-extrude-suffix', pkg: 'fs-cage-ops', row: 'cage-convergence', what: 'extrusion side faces numbered from entry 0 (F.e0.k for the first entry)',
    probes: (() => { const rename = id => id.replace(/\.e(\d+)\./g, (_, n) => `.e${n - 1}.`), back = id => String(id).replace(/\.e(\d+)\./g, (_, n) => `.e${+n + 1}.`);
      const wrap = name => i => (i.face?.includes?.('.e0.') ? cageGood[name]({ ...i, face: back(i.face) }) : !i.face?.includes?.('.e') ? cageGood[name](i) : (() => { throw Error(`cage.point: no live face ${i.face}`); })());
      return { ...cageGood, 'cage.point': wrap('cage.point'), 'cage.normal': wrap('cage.normal'), 'cage.curvature': wrap('cage.curvature'),
        'cage.build': i => { const c = cageGood['cage.build'](i); c.faces.forEach(f => { f.id = rename(f.id); }); return c; } }; })() },
];
export const CAGE_MUTANTS = CAGED.map(m => ({ ...m, probes: { ...good, ...cageGood, ...m.probes } }));
