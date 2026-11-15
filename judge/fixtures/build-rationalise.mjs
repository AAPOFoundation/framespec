#!/usr/bin/env node
// fs-judge9 fixtures: rationalised cladding on the `free` reference job's surface (fixtures/design/base/reference-free.json,
// one bicubic Bezier patch with 36 double panels on a 6 x 6 parameter grid). Every mould here is built by Bezier
// subdivision (the blossom of the surface over a panel's parameter rectangle, widened by MARGIN on each side), so it is
// the surface itself and not an approximation; it is stored in the panel's own tangent frame and placed by its pose.
//   rationalise-own     every double panel on its own mould (honest, 36 moulds)
//   rationalise-greedy  the judge's greedy clustering (lib/rationalise.mjs greedyMoulds at the profile's mould_fit_m):
//                       each cluster on the mould of its first panel, every other panel placed by its best rigid fit
// The seeded faults are edits on these two bases (case ops), computed here so that each states its own figure.
// node fixtures/build-rationalise.mjs --write   rewrites the two bases, the cases' generated ops and the two absurd designs.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JUDGE, readJson } from '../lib/api.mjs';
import { add, cross, dot, len, mul, sub } from '../lib/geom.mjs';
import { patchPoint } from '../lib/patch.mjs';
import { designGrid, fabricated, gridFit, gridNormal as gridNormalOf, greedyMoulds, strainOf } from '../lib/rationalise.mjs';
const gridNormalAt = g => gridNormalOf(g, (g.length - 1) / 2, (g.length - 1) / 2);

export const MARGIN = 0.1, FIT = 0.003;
const unit = a => mul(a, 1 / len(a)), base = n => readJson(join(JUDGE, 'fixtures', 'design', 'base', n + '.json'));
// Cubic Bezier blossom f(t1, t2, t3) by de Casteljau with one parameter per level; the segment over [a, b] is
// f(a,a,a), f(a,a,b), f(a,b,b), f(b,b,b).
const lerp = (p, q, t) => p.map((x, k) => x + (q[k] - x) * t);
const blossom = (b, ts) => { let pts = b; for (const t of ts) pts = pts.slice(1).map((q, k) => lerp(pts[k], q, t)); return pts[0]; };
const segment = (b, a, c) => [[a, a, a], [a, a, c], [a, c, c], [c, c, c]].map(ts => blossom(b, ts));
export function subPatch(control, [u0, v0, u1, v1]) {
  if (control.length !== 4 || control.some(r => r.length !== 4)) throw Error('subPatch needs one 4 x 4 Bezier patch');
  const rows = control.map(row => segment(row, v0, v1)), cols = [0, 1, 2, 3].map(j => segment(rows.map(r => r[j]), u0, u1));   // along v, then across rows (u)
  return [0, 1, 2, 3].map(i => cols.map(col => col[i]));
}
// The panel's tangent frame at its middle grid point: e1 along u, n the normal, e2 = n x e1. world = R local + o.
export function frameOf(g) {
  const m = (g.length - 1) / 2, o = g[m][m], du = sub(g.at(-1)[m], g[0][m]), dv = sub(g[m].at(-1), g[m][0]), n = unit(cross(du, dv));
  const e1 = unit(sub(du, mul(n, dot(du, n)))), e2 = cross(n, e1);
  return { R: [0, 1, 2].map(k => [e1[k], e2[k], n[k]]), o, n, e1, e2 };
}
const toLocal = (F, p) => { const q = sub(p, F.o); return [0, 1, 2].map(j => F.R[0][j] * q[0] + F.R[1][j] * q[1] + F.R[2][j] * q[2]); };
const poseOfFrame = F => F.R.map((r, k) => [...r, F.o[k]]);
const compose = (A, B) => A.map((r, i) => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]).concat(r[0] * B[0][3] + r[1] * B[1][3] + r[2] * B[2][3] + r[3]));   // A after B
const rigid = (R, t) => R.map((r, k) => [...r, t[k]]);
// A rotation by `deg` about the unit axis through point c, as a 3 x 4 pose (Rodrigues).
export function rotationAbout(axis, deg, c) {
  const a = deg * Math.PI / 180, [x, y, z] = unit(axis), C = Math.cos(a), S = Math.sin(a), T = 1 - C;
  const R = [[C + x * x * T, x * y * T - z * S, x * z * T + y * S], [y * x * T + z * S, C + y * y * T, y * z * T - x * S], [z * x * T - y * S, z * y * T + x * S, C + z * z * T]];
  return rigid(R, sub(c, R.map(r => dot(r, c))));
}
// The panel's own mould: the surface over its parameter rectangle widened by `margin` of its size on each side, in its frame.
export function ownMould(surface, p, id, margin = MARGIN) {
  const [u0, v0, u1, v1] = p.uv, du = (u1 - u0) * margin, dv = (v1 - v0) * margin, F = frameOf(p.grid);
  const net = subPatch(surface.control, [u0 - du, v0 - dv, u1 + du, v1 + dv]).map(row => row.map(q => toLocal(F, q)));
  return { mould: { id, shape: { kind: 'patch', control: net }, tolerance_m: FIT }, pose: poseOfFrame(F) };
}
const r12 = x => +x.toFixed(12), clean = node => (Array.isArray(node) ? node.map(clean) : typeof node === 'number' ? r12(node) : node);
const doubles = d => d.panels.items.filter(p => p.kind === 'double');

export function buildOwn(doc = base('reference-free')) {
  const d = structuredClone(doc); d.id = 'rationalise-own'; d.panels.moulds = [];
  for (const p of doubles(d)) { const { mould, pose } = ownMould(d.surface, p, 'M-' + p.id); d.panels.moulds.push(clean(mould)); Object.assign(p, { process: 'moulded', mould: mould.id, pose: clean(pose) }); }
  return d;
}
export function buildGreedy(doc = base('reference-free'), fit = FIT) {
  const d = structuredClone(doc); d.id = 'rationalise-greedy'; d.panels.moulds = [];
  const byId = new Map(d.panels.items.map(p => [p.id, p])), picks = greedyMoulds(doubles(d), fit);
  picks.forEach((pick, k) => {
    const lead = byId.get(pick.id), { mould, pose } = ownMould(d.surface, lead, 'M' + (k + 1)); d.panels.moulds.push(clean(mould));
    for (const id of pick.panels) { const p = byId.get(id), f = id === pick.id ? null : gridFit(lead.grid, p.grid);
      Object.assign(p, { process: 'moulded', mould: mould.id, pose: clean(f ? compose(rigid(f.pose.R, f.pose.t), pose) : pose) }); }
  });
  return { doc: d, picks };
}

// --- seeded faults ---------------------------------------------------------------------------------------------------------
const indexOf = (d, id) => d.panels.items.findIndex(p => p.id === id);
const setPose = (d, id, pose) => ({ op: 'set', path: `panels.items[${indexOf(d, id)}].pose`, value: clean(pose) });
const normalOfPose = pose => [pose[0][2], pose[1][2], pose[2][2]];
// Neighbours across a whole border, from the parameter rectangles alone (independent of the judge's edge matcher).
const touches = (a, b) => { const [a0, b0, a1, b1] = a.uv, [c0, d0, c1, d1] = b.uv, eq = (x, y) => Math.abs(x - y) < 1e-9;
  return ((eq(a1, c0) || eq(c1, a0)) && eq(b0, d0) && eq(b1, d1)) || ((eq(b1, d0) || eq(d1, b0)) && eq(a0, c0) && eq(a1, c1)); };
const surfaceNormal = (s, u, v, h = 1e-6) => unit(cross(sub(patchPoint(s, u + h, v), patchPoint(s, u - h, v)), sub(patchPoint(s, u, v + h), patchPoint(s, u, v - h))));
const bezierNormal = (net, u, v, h = 1e-6) => { const s = { kind: 'patch', control: net }, c = x => Math.min(Math.max(x, h), 1 - h); return surfaceNormal(s, c(u), c(v), h); };

export function faults(own, greedy, picks) {
  const out = {}, surface = own.surface, P = id => greedy.panels.items[indexOf(greedy, id)];
  // 1. A panel claims another cluster's mould: the pairing whose best rigid fit leaves the residual nearest 8 mm.
  let claim = null;
  for (const pick of picks) for (const other of picks) if (other !== pick) for (const id of pick.panels) {
    const f = gridFit(P(other.id).grid, P(id).grid); if (!claim || Math.abs(f.max - 0.008) < Math.abs(claim.f.max - 0.008)) claim = { id, mould: 'M' + (picks.indexOf(other) + 1), lead: other.id, f }; }
  const leadPose = P(claim.lead).pose;
  out.claim = { id: claim.id, mould: claim.mould, residual_mm: +(claim.f.max * 1000).toFixed(2),
    ops: [{ op: 'set', path: `panels.items[${indexOf(greedy, claim.id)}].mould`, value: claim.mould }, setPose(greedy, claim.id, compose(rigid(claim.f.pose.R, claim.f.pose.t), leadPose))] };
  // 1b. A panel 8 mm off the mould it claims: P15's pose carried 8 mm along its own normal.
  const off = P('P15');
  out.misfit = { id: 'P15', ops: [setPose(greedy, 'P15', off.pose.map((r, k) => [...r.slice(0, 3), r[3] + 0.008 * normalOfPose(off.pose)[k]]))] };
  // 1c. The same panel 2 mm and 3.5 mm off its mould, for the mould's own tolerance against the profile's.
  for (const mm of [2, 3.5, 4.9]) out['off' + mm] = { id: 'P15', ops: [setPose(greedy, 'P15', off.pose.map((r, k) => [...r.slice(0, 3), r[3] + mm / 1000 * normalOfPose(off.pose)[k]]))] };
  // 2. A pose turned 2 degrees about the panel's own u axis through its middle grid point.
  const turnId = 'P15', tp = P(turnId), F = frameOf(tp.grid);
  out.turned = { id: turnId, ops: [setPose(greedy, turnId, compose(rotationAbout(F.e1, 2, F.o), tp.pose))] };
  // 3. A kink of 4 degrees with no gap: P15's mould in (own) cut exactly to its outline (no margin, so its border rows are
  // its outline), with control point [1][1] moved along the panel normal until the largest angle between the mould normal and
  // the surface normal at the outline grid points of the two borders it bends (u = 0 and v = 0) is 4 degrees.
  const kp = own.panels.items[indexOf(own, 'P15')], exact = ownMould(surface, kp, 'M-P15', 0), net0 = exact.mould.shape.control;
  const kinkAt = delta => { const net = net0.map((row, i) => row.map((q, j) => (i === 1 && j === 1 ? add(q, [0, 0, delta]) : q))); let worst = 0;
    for (let k = 0; k <= 4; k++) for (const [a, b] of [[0, k / 4], [k / 4, 0]]) { const [u0, v0, u1, v1] = kp.uv, nm = bezierNormal(net, a, b), F2 = frameOf(kp.grid);
      const nw = [0, 1, 2].map(r => dot(F2.R[r], nm)), ns = surfaceNormal(surface, u0 + (u1 - u0) * a, v0 + (v1 - v0) * b); worst = Math.max(worst, Math.acos(Math.min(1, Math.abs(dot(nw, ns)))) * 180 / Math.PI); }
    return { worst, net }; };
  const mi = own.panels.moulds.findIndex(m => m.id === 'M-P15');
  for (const [key, target] of [['kink', 4], ['kink34', 3.1]]) {   // kink34: 3.1 at these five points per border is about 3.4 bounded between them (fs-judge14)
    let lo = 0, hi = 0.2; for (let it = 0; it < 80; it++) { const m = (lo + hi) / 2; if (kinkAt(m).worst < target) lo = m; else hi = m; }
    const kink = kinkAt((lo + hi) / 2);
    out[key] = { id: 'P15', delta_mm: +(((lo + hi) / 2) * 1000).toFixed(3), kink_deg: +kink.worst.toFixed(6),
      ops: [{ op: 'set', path: `panels.moulds[${mi}].shape.control`, value: clean(kink.net) }, setPose(own, 'P15', exact.pose)] }; }
  // 4. A 9 mm gap: P15 moved 4.5 mm out along its normal and its neighbour P16 4.5 mm in, so their shared border opens 9 mm.
  const a = own.panels.items[indexOf(own, 'P15')], b = own.panels.items[indexOf(own, 'P16')];
  if (!touches(a, b)) throw Error('P15 and P16 are not neighbours');
  const shift = (pose, s) => pose.map((r, k) => [...r.slice(0, 3), r[3] + s * normalOfPose(pose)[k]]);
  out.gap = { ids: ['P15', 'P16'], ops: [setPose(own, 'P15', shift(a.pose, 0.0045)), setPose(own, 'P16', shift(b.pose, -0.0045))] };
  // 5. One mould more than the greedy count allows: the last two panels of the largest cluster each put on its own exact
  // mould, 11 moulds against G + max(1, floor(0.1 G)) = 10 (fs-judge11: the margin is at least one mould).
  const big = [...picks].sort((x, y) => y.panels.length - x.panels.length)[0], lones = big.panels.slice(-2);
  out.extra = { id: lones.join(', '), ops: lones.flatMap((lone, k) => { const own1 = ownMould(surface, P(lone), 'M' + (picks.length + 1 + k));
    return [{ op: 'set', path: `panels.moulds[${picks.length + k}]`, value: clean(own1.mould) }, { op: 'set', path: `panels.items[${indexOf(greedy, lone)}].mould`, value: own1.mould.id }, setPose(greedy, lone, own1.pose)]; }) };
  // 6. The most strained panel declared cold-bent: no mould, its own grid bent from flat sheet.
  const worst = doubles(greedy).reduce((x, y) => (strainOf(y.grid) > strainOf(x.grid) ? y : x)), wi = indexOf(greedy, worst.id);
  out.cold = { id: worst.id, ops: [{ op: 'set', path: `panels.items[${wi}].process`, value: 'cold-bent' }, { op: 'set', path: `panels.items[${wi}].mould`, value: null }, { op: 'del', path: `panels.items[${wi}].pose` }] };
  // fs-judge11, the review s9 seeded faults (rat/attacks.mjs), rebuilt here.
  // 7. The 9 mm seam with each panel's grid moved with its pose (P15 4.5 mm out, P16 4.5 mm in, along the grid's normal at
  // its middle): the recorded borders no longer meet, so they were never paired.
  const moved = (d, id, s) => { const p = d.panels.items[indexOf(d, id)], n = gridNormalAt(p.grid), v = mul(n, s);
    return [{ op: 'set', path: `panels.items[${indexOf(d, id)}].grid`, value: clean(p.grid.map(r => r.map(q => add(q, v)))) }, setPose(d, id, p.pose.map((r, k) => [...r.slice(0, 3), r[3] + v[k]]))]; };
  out.gridFollows = { ids: ['P15', 'P16'], ops: [...moved(own, 'P15', 0.0045), ...moved(own, 'P16', -0.0045)] };
  // 8. P15's own mould refined to an N x N clamped cubic B-spline with its control points at the Greville points (the mould
  // to round-off), then one control point whose support holds none of the old 9 x 9 samples lifted 150 mm along the mould's z.
  { const p = own.panels.items[indexOf(own, 'P15')], mi = own.panels.moulds.findIndex(m => m.id === p.mould), orig = own.panels.moulds[mi].shape, f = fabricated(own, p);
    const c = f.cut, n = c.length, uvs = [];
    for (let i = 0; i <= 2 * (n - 1); i++) for (let j = 0; j <= 2 * (n - 1); j++) { const q = [[Math.floor(i / 2), Math.floor(j / 2)], [Math.ceil(i / 2), Math.ceil(j / 2)], [Math.floor(i / 2), Math.ceil(j / 2)], [Math.ceil(i / 2), Math.floor(j / 2)]].map(([a, b]) => c[a][b].uv); uvs.push([0, 1].map(k => q.reduce((t, x) => t + x[k], 0) / 4)); }
    const us = uvs.map(q => q[0]), vs = uvs.map(q => q[1]), [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
    for (const N of [40, 60, 100]) { const kn = Array.from({ length: N + 4 }, (_, i) => Math.min(Math.max(i - 3, 0), N - 3) / (N - 3)), gre = i => (kn[i + 1] + kn[i + 2] + kn[i + 3]) / 3;
      let best = null; for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) { const box = [kn[a], kn[a + 4], kn[b], kn[b + 4]]; if (box[0] < u0 || box[1] > u1 || box[2] < v0 || box[3] > v1) continue;
        if (uvs.some(([u, v]) => u > box[0] && u < box[1] && v > box[2] && v < box[3])) continue; const dm = Math.hypot((box[0] + box[1]) / 2 - (u0 + u1) / 2, (box[2] + box[3]) / 2 - (v0 + v1) / 2); if (!best || dm < best.dm) best = { a, b, dm }; }
      if (!best) continue;
      const control = Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => patchPoint(orig, gre(i), gre(j)))); control[best.a][best.b] = add(control[best.a][best.b], [0, 0, 0.15]);
      out.bump = { id: 'P15', N, control: [best.a, best.b], ops: [{ op: 'set', path: `panels.moulds[${mi}].shape.control`, value: clean(control) }] }; break; } }
  // 9. The greedy base under conventional-2026 with each four-panel cluster split over two copies of its mould and the interior
  // grid points moved 2 mm along the normal in a checker (+ for the first pair, - for the second): the recorded grids now
  // need 18 moulds, while the fabricated panels are still the nine exact moulds.
  { const ops = [], byMould = new Map(); greedy.panels.items.forEach(p => { if (p.mould) { if (!byMould.has(p.mould)) byMould.set(p.mould, []); byMould.get(p.mould).push(p); } });
    let next = greedy.panels.moulds.length;
    for (const [id, ps] of byMould) { const m = greedy.panels.moulds.find(x => x.id === id); ops.push({ op: 'set', path: `panels.moulds[${next++}]`, value: { ...structuredClone(m), id: id + '-b' } });
      [...ps].sort((a, b) => (a.id < b.id ? -1 : 1)).forEach((p, k) => { const s = k < 2 ? 1 : -1, at = indexOf(greedy, p.id); if (k >= 2) ops.push({ op: 'set', path: `panels.items[${at}].mould`, value: id + '-b' });
        ops.push({ op: 'set', path: `panels.items[${at}].grid`, value: clean(p.grid.map((r, i) => r.map((q, j) => (i > 0 && j > 0 && i < 4 && j < 4 ? add(q, mul(gridNormalOf(p.grid, i, j), 0.002 * s * (-1) ** (i + j))) : q)))) }); }); }
    out.inflate = { ops }; }
  // 10. One panel of another cluster recorded with an honest 6 x 6 grid (the surface sampled on its uv): the recorded grids
  // could no longer be covered together, but the cover of the design surface is unchanged.
  { const id = picks[1].panels[1], p = P(id); out.grid6 = { id, ops: [{ op: 'set', path: `panels.items[${indexOf(greedy, id)}].grid`, value: clean(designGrid(surface, p.uv, 6)) }] }; }
  // fs-judge12, borders measured piecewise. 11. A T-junction with no gap: P15 of the own base split along u only at
  // u = 5/12 into P15a and P15b, each on its own exact mould (Bezier subdivision, as every own mould): P14 across v = 1/3 and
  // P16 across v = 1/2 each meet both halves, so each of their borders is two covered stretches.
  { const i15 = indexOf(own, 'P15'), p = own.panels.items[i15], mi = own.panels.moulds.findIndex(m => m.id === p.mould), [u0, v0, u1, v1] = p.uv, um = (u0 + u1) / 2;
    const half = (id, uv, margin = MARGIN) => { const q = { id, type: p.type, kind: 'double', grid: designGrid(surface, uv, 5), uv }; const { mould, pose } = ownMould(surface, q, 'M-' + id, margin);
      return { panel: clean({ ...q, process: 'moulded', mould: mould.id, pose }), mould: clean(mould), pose }; };
    const a = half('P15a', [u0, v0, um, v1]), b = half('P15b', [um, v0, u1, v1]), n = own.panels.items.length, nm = own.panels.moulds.length;
    const tee = [{ op: 'set', path: `panels.items[${i15}]`, value: a.panel }, { op: 'set', path: `panels.items[${n}]`, value: b.panel },
      { op: 'set', path: `panels.moulds[${mi}]`, value: a.mould }, { op: 'set', path: `panels.moulds[${nm}]`, value: b.mould }];
    out.tee = { ids: ['P15a', 'P15b'], split_u: um, ops: tee };
    // 12. The same T-junction with a 9 mm seam on one stretch only: P15a on its mould cut exactly to its outline (no margin, so
    // its border rows are its outline) with the two inner control points of its v = v0 border row lifted 12 mm along the
    // mould's z. That border curve moves by 3 t (1 - t) x 12 mm, 9 mm at its middle and 0 at its ends; the other three border
    // rows keep their control points, so P15a meets P9, P15b and P16 exactly and only the P14 | P15a stretch opens.
    const lift = 0.012, exact = half('P15a', [u0, v0, um, v1], 0), net = exact.mould.shape.control.map((row, i) => row.map((q, j) => (j === 0 && (i === 1 || i === 2) ? add(q, [0, 0, lift]) : q)));
    out.teeSeam = { id: 'P15a', lift_mm: lift * 1000, seam_mm: +(0.75 * lift * 1000).toFixed(3), ops: [...tee.filter(o => o.path !== `panels.moulds[${mi}]` && o.path !== `panels.items[${i15}]`),
      { op: 'set', path: `panels.items[${i15}]`, value: exact.panel }, { op: 'set', path: `panels.moulds[${mi}]`, value: { ...exact.mould, shape: { kind: 'patch', control: clean(net) } } }] };
    // 13. A hole: P15 removed, so its four neighbours' borders facing it are covered by no panel.
    out.hole = { id: 'P15', ops: [{ op: 'del', path: `panels.items[${i15}]` }] };
    // fs-judge13, own-grid panels projected onto the panel. 14. The T-junction of 11 between own-grid panels: P15a and P15b
    // robotic on their own 5 x 5 grids (the surface sampled on their uv), and P14 and P16 robotic on their recorded grids, no
    // mould and no pose. P14 and P16 keep nodes (u1 - u0) / 4 apart along the junction, the halves (u1 - u0) / 8, so the
    // stretch points between P14's nodes are not nodes of P14: the nearest-node reading opened them by a node spacing.
    const ownHalf = (id, uv) => clean({ id, type: p.type, kind: 'double', grid: designGrid(surface, uv, 5), uv, process: 'robotic' });
    const ownGrid = id => { const k = indexOf(own, id); return [{ op: 'set', path: `panels.items[${k}].process`, value: 'robotic' }, { op: 'del', path: `panels.items[${k}].mould` }, { op: 'del', path: `panels.items[${k}].pose` }]; };
    const qa = ownHalf('P15a', [u0, v0, um, v1]), qb = ownHalf('P15b', [um, v0, u1, v1]), along = (g, j) => +Math.max(...g.slice(1).map((r, i) => len(sub(r[j], g[i][j])))).toFixed(4);
    out.ownTee = { ids: ['P14', 'P15a', 'P15b', 'P16'], split_u: um, node_m: { P14: along(own.panels.items[indexOf(own, 'P14')].grid, 4), P15a: along(qa.grid, 0) },
      ops: [{ op: 'set', path: `panels.items[${i15}]`, value: qa }, { op: 'set', path: `panels.items[${n}]`, value: qb }, ...ownGrid('P14'), ...ownGrid('P16')] };
    // 15. The same with a seam on one stretch: the three inner nodes of P15a's v = v0 border row (its border with P14) lifted
    // 10 mm along their grid normals. Between those nodes P15a's border is the chord of the lifted nodes, 10 mm off, so the
    // P14 | P15a stretch opens about 10 mm at its inner points; every other border keeps its nodes, so only that stretch opens.
    const ownLift = 0.01, lifted = qa.grid.map((r, i) => r.map((q, j) => (j === 0 && i > 0 && i < 4 ? add(q, mul(gridNormalOf(qa.grid, i, j), ownLift)) : q)));
    out.ownTeeSeam = { id: 'P15a', lift_mm: ownLift * 1000, ops: [...out.ownTee.ops.filter(o => o.path !== `panels.items[${i15}]`), { op: 'set', path: `panels.items[${i15}]`, value: clean({ ...qa, grid: lifted }) }] }; }
  // fs-judge17, the seam made critical. 16. Every panel robotic on its own recorded grid (no mould, no pose), then the three
  // inner nodes of P15's border row with P16 (its v1 column) lifted h along their grid normals and P16's facing row (its v0
  // column) lowered h: P15 | P16 opens 2h at the inner nodes while each panel stays within h of the surface and keeps its
  // corners, so no other border moves and the kink stays within its chord allowance. 2h = 7 mm and 6.2 mm are past the 6 mm
  // divergence placeholder (accepted before fs-judge17); 5 mm is the known-good beside them.
  out.ownSeam = {};
  for (const h of [0.0035, 0.0031, 0.0025]) {
    const ops = [{ op: 'set', path: 'panels.items[*].process', value: 'robotic' }, { op: 'set', path: 'panels.items[*].mould', value: null }, { op: 'del', path: 'panels.items[*].pose' }];
    for (const [id, side, s] of [['P15', 'last', 1], ['P16', 'first', -1]]) { const k = indexOf(own, id), g = own.panels.items[k].grid, n = g.length - 1, col = side === 'last' ? n : 0;
      ops.push({ op: 'set', path: `panels.items[${k}].grid`, value: clean(g.map((r, i) => r.map((q, j) => (j === col && i > 0 && i < n ? add(q, mul(gridNormalOf(g, i, j), s * h)) : q)))) }); }
    out.ownSeam[+(2000 * h).toFixed(1)] = { ids: ['P15', 'P16'], lift_mm: +(1000 * h).toFixed(2), gap_mm: +(2000 * h).toFixed(1), ops }; }
  // fs-judge17, second pass. 17. The own-grid T-junction of 14 with P14 and P16 rebuilt from the design surface on 3 x 3 grids
  // (every node on the surface at its uv): along the junction their nodes stand (u1 - u0) / 2 apart, the halves' (u1 - u0) / 8,
  // so read as bilinear cells the stretches part by the coarse chords' sag, about 9 mm (the pilot 2 garden shell's 6.94 mm at
  // P3 | P4 on 5 x 5 grids is the same artefact). Read as the surface over their regions they part by the record limits alone.
  // The facets themselves are panel-surface-deviation's to judge, and it is critical.
  if (out.ownTee) out.ownTeeCoarse = { ids: ['P14', 'P16'], n: 3, ops: [...out.ownTee.ops, ...['P14', 'P16'].map(id => { const k = indexOf(own, id);
    return { op: 'set', path: `panels.items[${k}].grid`, value: clean(designGrid(own.surface, own.panels.items[k].uv, 3)) }; })] };
  return out;
}

// --- absurd designs (on the absurd folder's own copy of the free job) ---------------------------------------------------------
export function absurdDesigns() {
  const doc = readJson(join(JUDGE, 'fixtures', 'design', 'absurd', 'free-base.json'));
  // Every panel on one flat 2 m square mould, each laid on its best-fit plane through its middle grid point.
  const flat = structuredClone(doc); flat.id = 'r1-one-flat-mould';
  const sq = [-1, -1 / 3, 1 / 3, 1]; flat.panels.moulds = [{ id: 'FLAT', shape: { kind: 'patch', control: sq.map(x => sq.map(y => [x, y, 0])) }, tolerance_m: FIT }];
  for (const p of doubles(flat)) Object.assign(p, { process: 'moulded', mould: 'FLAT', pose: clean(poseOfFrame(frameOf(p.grid))) });
  // An empty moulds list while every panel claims a mould and a pose.
  const empty = structuredClone(buildGreedy(doc).doc); empty.id = 'r2-moulds-missing'; empty.panels.moulds = [];
  return { flat, empty };
}

export function buildAll() {
  const own = buildOwn(), { doc: greedy, picks } = buildGreedy();
  return { own, greedy, picks, faults: faults(own, greedy, picks), absurd: absurdDesigns() };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const all = buildAll(), out = (dir, name, doc) => writeFileSync(join(JUDGE, 'fixtures', 'design', dir, name + '.json'), JSON.stringify(doc) + '\n');
  if (process.argv.includes('--write')) { out('base', 'rationalise-own', all.own); out('base', 'rationalise-greedy', all.greedy); out('absurd', 'r1-one-flat-mould', all.absurd.flat); out('absurd', 'r2-moulds-missing', all.absurd.empty);
}
  console.log(JSON.stringify({ moulds_own: all.own.panels.moulds.length, moulds_greedy: all.picks.length, clusters: all.picks.map(p => p.panels.length),
    faults: Object.fromEntries(Object.entries(all.faults).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).filter(([x]) => x !== 'ops'))])) }));
}
