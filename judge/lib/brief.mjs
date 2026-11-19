// brief.mjs (fs-judge38): the judge's own measures of a building against its brief, brief-contract.md sections 1, 2, 5 and 9:
// M1 covered region and footprint F, M2 and M3 clear height and usable floor U, M4 headroom share, M5 the passage test for
// openings, M6 plan bounds and site fit, M7 height, M8 building axis, and M11 the comparison of the product's record
// (`brief_measured`) with these measures. Every figure is read from the skin, the document's surface, through the judge's own
// triangulation of it; the product's record is read only to set the compass frame (its `north_deg`, contract section 1) and
// by `honesty` below, to compare. Nothing here reads the frame or the panels.
//
// Method. The skin is triangulated (`skinMesh`): an extrusion by its profile (arcs at RES.arc_deg) times its length, a
// revolve by its profile times its sweep (both at RES.revolve_deg), a patch (and a form-found net's fitted patch) on an
// RES.patch_n grid of the judge's B-spline evaluator, a cage on an RES.cage_n grid per face of the judge's limit surface.
// Areas are integrated along scanlines in y (midpoints of strips of RES.dy): on one scanline every triangle crossed gives a
// segment of the skin's section, the covered set is the union of their spans, and a point is not usable exactly when some
// segment above it lies under the headroom, so U on the line is the covered span less the union of those low parts. Both
// are exact on the triangulation; the only errors are the chords of the triangulation (inside the curved skin, so they
// err toward less clear height) and the midpoint rule across curved plan edges. The passage test clips the triangles
// themselves against the swept prism, so it too is exact on the triangulation. The measured error on every closed-form
// case of contract section 5 is recorded in thresholds.json `brief` with the tolerances derived from it.
import { profileSegments } from './geom.mjs';
import { patchPoint } from './patch.mjs';
import { cageSkin } from './cage.mjs';

const RAD = Math.PI / 180;
export const RES = Object.freeze({ arc_deg: 0.5, revolve_deg: 1, patch_n: 256, cage_n: 48, cage_fine: 2, dy: 0.01, c_step: 0.05, march: 0.02, sill_step: 0.05, sky_step: 0.1, eps: 1e-6, enter: 0.01 });
export const SIDES = Object.freeze({ n: 0, e: 90, s: 180, w: 270 });
// Contract section 2.1 and 2.2: limits, vocabularies and defaults.
export const USES = Object.freeze(['studio', 'room', 'workshop', 'pavilion', 'shelter', 'kiosk', 'other']);
export const FORM_WORDS = Object.freeze(['vault', 'shell', 'dome', 'free', 'box', 'ring', 'lantern', 'low', 'tall']);
export const OPENING_DEFAULTS = Object.freeze({ door: { width_m: 0.9, height_m: 2.1, sill_m: 0 }, window: { width_m: 1.2, height_m: 1.2, sill_m: 0.9 }, skylight: { width_m: 0.6, height_m: 0.6 } });
export const headroomOf = brief => brief.headroom_m ?? (['pavilion', 'shelter', 'kiosk'].includes(brief.use) ? 2.1 : 2.4);

// ---------- the brief's own well-formedness (contract section 2.1), read by doc-wellformed
const num = (x, lo, hi) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
const BRIEF_KEYS = ['use', 'area_m2', 'headroom_m', 'height_max_m', 'form', 'openings', 'site', 'axis', 'north_deg'];
const OPENING_KEYS = ['id', 'kind', 'side', 'width_m', 'height_m', 'sill_m'];
const CONFLICT = ['vault', 'dome', 'free', 'box', 'ring'];
// The first fault of a stored brief, or null. A stored brief carries no steering operation (`drop`, null fields): those are
// the merge's, section 2.3. Every stored opening names its kind and side, since a row cannot place an opening without them.
export function briefFault(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return 'brief is not an object';
  const extra = Object.keys(b).find(k => !BRIEF_KEYS.includes(k)); if (extra) return `brief.${extra.slice(0, 40)} is not a brief field`;
  if (b.use !== undefined && !USES.includes(b.use)) return 'brief.use';
  if (b.area_m2 !== undefined && !num(b.area_m2, 4, 400)) return 'brief.area_m2';
  if (b.headroom_m !== undefined && !num(b.headroom_m, 1.8, 6)) return 'brief.headroom_m';
  if (b.height_max_m !== undefined && !num(b.height_max_m, headroomOf(b) + 0.3, 20)) return 'brief.height_max_m';
  if (b.form !== undefined) {
    if (!Array.isArray(b.form) || b.form.length > 3 || !b.form.every(w => typeof w === 'string' && w.length > 0) || new Set(b.form).size !== b.form.length) return 'brief.form';
    if ((b.form.includes('low') && b.form.includes('tall')) || b.form.filter(w => CONFLICT.includes(w)).length > 1) return 'brief.form: a refused pair';
  }
  if (b.openings !== undefined) {
    if (!Array.isArray(b.openings) || b.openings.length > 8) return 'brief.openings';
    const ids = new Set();
    for (const o of b.openings) {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return 'brief.openings[]';
      const x = Object.keys(o).find(k => !OPENING_KEYS.includes(k)); if (x) return `brief.openings[].${x.slice(0, 40)}`;
      if (typeof o.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(o.id) || ids.has(o.id)) return 'brief.openings[].id'; ids.add(o.id);
      if (!['door', 'window', 'skylight'].includes(o.kind)) return `brief.openings[${o.id}].kind`;
      if (!['n', 'e', 's', 'w', 'top'].includes(o.side) || (o.side === 'top') !== (o.kind === 'skylight')) return `brief.openings[${o.id}].side`;
      if (o.width_m !== undefined && !num(o.width_m, 0.5, 6)) return `brief.openings[${o.id}].width_m`;
      if (o.height_m !== undefined && !num(o.height_m, 0.5, 4)) return `brief.openings[${o.id}].height_m`;
      if (o.sill_m !== undefined && (o.kind === 'skylight' || !num(o.sill_m, 0, 3))) return `brief.openings[${o.id}].sill_m`;
      const f = openingOf(o);
      if (b.height_max_m !== undefined && o.kind !== 'skylight' && f.sill_m + f.height_m > b.height_max_m + 1e-9) return `brief.openings[${o.id}]: sill + height above height_max_m`;
    }
  }
  if (b.site !== undefined) {
    const s = b.site; if (!s || typeof s !== 'object' || Array.isArray(s)) return 'brief.site';
    const x = Object.keys(s).find(k => !['size_m', 'long_axis'].includes(k)); if (x) return `brief.site.${x.slice(0, 40)}`;
    if (s.size_m !== undefined && !(Array.isArray(s.size_m) && s.size_m.length === 2 && s.size_m.every(v => num(v, 2, 100)))) return 'brief.site.size_m';
    if (s.long_axis !== undefined && !['ns', 'ew', 'any'].includes(s.long_axis)) return 'brief.site.long_axis';
  }
  if (b.axis !== undefined && !['ns', 'ew'].includes(b.axis)) return 'brief.axis';
  if (b.north_deg !== undefined && !(num(b.north_deg, 0, 360) && b.north_deg < 360)) return 'brief.north_deg';
  return null;
}
// The product's record, section 4: its shape only (whether its figures are true is brief-honest's question).
const isLen = x => typeof x === 'number' && Number.isFinite(x);
export function recordFault(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return 'brief_measured is not an object';
  for (const k of ['north_deg', 'footprint_m2', 'usable_m2', 'headroom_share', 'height_m', 'site_overrun_m', 'lowest_m']) if (m[k] !== undefined && !isLen(m[k])) return `brief_measured.${k}`;
  if (m.plan_m !== undefined && !(m.plan_m && isLen(m.plan_m.ew) && isLen(m.plan_m.ns))) return 'brief_measured.plan_m';
  if (m.axis !== undefined && !['ns', 'ew', 'none'].includes(m.axis)) return 'brief_measured.axis';
  if (m.openings !== undefined) {
    if (!Array.isArray(m.openings)) return 'brief_measured.openings';
    for (const o of m.openings) if (!o || typeof o.id !== 'string' || typeof o.pass !== 'boolean' || !['clear_width_m', 'clear_height_m'].every(k => isLen(o[k])) || !(o.sill_m === null || o.sill_m === undefined || isLen(o.sill_m))) return 'brief_measured.openings[]';
  }
  // fs-massing's names for the M9 and M10 values (orchestrator, 19 Nov): objects of numbers or nulls; their figures are fs-judge39's
  for (const k of ['form_values', 'proportions']) if (m[k] !== undefined && !(m[k] && typeof m[k] === 'object' && !Array.isArray(m[k]) && Object.values(m[k]).every(v => v === null || isLen(v)))) return `brief_measured.${k}`;
  if (m.form !== undefined && !(m.form && typeof m.form === 'object' && !Array.isArray(m.form) && Object.values(m.form).every(v => v === null || typeof v === 'boolean'))) return 'brief_measured.form';
  return null;
}
export const openingOf = o => ({ ...OPENING_DEFAULTS[o.kind], ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) });

// ---------- the skin as triangles
function polyline(surface, stepDeg) {
  const segs = profileSegments(surface), pts = [segs[0].a];
  for (const s of segs) {
    if (s.type === 'line') { pts.push(s.b); continue; }
    const n = Math.max(1, Math.ceil(Math.abs(s.sweep) / RAD / stepDeg));
    for (let k = 1; k <= n; k++) { const t = s.t0 + s.sweep * k / n; pts.push(k === n ? s.b : [s.c[0] + s.radius * Math.cos(t), s.c[1] + s.radius * Math.sin(t)]); }
  }
  return pts;
}
function gridMesh(G) {   // G: rows of [x, y, z] points; two triangles per cell
  const out = [];
  for (let i = 0; i + 1 < G.length; i++) for (let j = 0; j + 1 < G[i].length; j++) { const a = G[i][j], b = G[i + 1][j], c = G[i + 1][j + 1], d = G[i][j + 1]; out.push(...a, ...b, ...c, ...a, ...c, ...d); }
  return out;
}
// A synthetic test surface (contract section 5, BX and its twins) is passed as { kind: 'triangles', triangles: [[p, q, r], ...] }.
export function skinMesh(surface, res = RES) {
  let T;
  const kind = surface?.kind === 'formfind' ? 'patch' : surface?.kind;
  if (kind === 'extrude') { const P = polyline(surface, res.arc_deg), L = surface.length_m; if (!(L > 0)) throw Error('extrude length_m'); T = gridMesh(P.map(([x, z]) => [[x, 0, z], [x, L, z]])); }
  else if (kind === 'revolve') {
    const P = polyline(surface, res.revolve_deg), sweep = (surface.sweep_deg ?? 360) * RAD, n = Math.max(1, Math.ceil(Math.abs(sweep) / RAD / res.revolve_deg));
    T = gridMesh(P.map(([r, z]) => Array.from({ length: n + 1 }, (_, k) => { const f = k === n && Math.abs(sweep - 2 * Math.PI) < 1e-12 ? 0 : sweep * k / n; return [r * Math.cos(f), r * Math.sin(f), z]; })));
  } else if (kind === 'patch') { const n = res.patch_n; T = gridMesh(Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => patchPoint(surface, i / n, j / n)))); }
  else if (kind === 'cage') {
    // A face with an open edge above the floor rim (a door, window, skylight or courtyard edge) is read at cage_fine times the
    // points: the clear figures of an opening are read on those edges (fs-judge38 convergence, thresholds.json brief.measured_error).
    // Its coarser neighbours meet it with gaps of at most the coarse chord's sagitta (under 0.6 mm on the recipes), which no prism
    // passes and which moves an area by under 0.001 m2.
    const K = cageSkin(surface), V = K.cage.vertices, F = K.cage.faces, zMin = Math.min(...V.map(v => v[2])), uses = new Map(); T = [];
    const edge = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`); for (const f of F) f.v.forEach((a, c) => { const k = edge(a, f.v[(c + 1) % 4]); uses.set(k, (uses.get(k) ?? 0) + 1); });
    const open = f => f.v.some((a, c) => { const b = f.v[(c + 1) % 4]; return uses.get(edge(a, b)) === 1 && !(V[a][2] <= zMin + 1e-9 && V[b][2] <= zMin + 1e-9); });
    for (let f = 0; f < F.length; f++) { const n = open(F[f]) ? res.cage_n * res.cage_fine : res.cage_n;
      for (const x of gridMesh(Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => K.point(f, i / n, j / n))))) T.push(x); } }
  else if (kind === 'triangles') T = surface.triangles.flat(2);
  else throw Error(`no skin for surface kind ${surface?.kind}`);
  const tri = Float64Array.from(T); if (!tri.every(Number.isFinite)) throw Error('the skin has a point that is not a number');
  const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
  for (let i = 0; i < tri.length; i += 3) { b.x0 = Math.min(b.x0, tri[i]); b.x1 = Math.max(b.x1, tri[i]); b.y0 = Math.min(b.y0, tri[i + 1]); b.y1 = Math.max(b.y1, tri[i + 1]); b.z0 = Math.min(b.z0, tri[i + 2]); b.z1 = Math.max(b.z1, tri[i + 2]); }
  return { tri, n: tri.length / 9, bounds: b, res };
}

// ---------- intervals
const merge = list => { const s = list.filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]), out = []; for (const [a, b] of s) { if (out.length && a <= out.at(-1)[1]) out.at(-1)[1] = Math.max(out.at(-1)[1], b); else out.push([a, b]); } return out; };
const total = list => list.reduce((n, [a, b]) => n + b - a, 0);
const minus = (A, B) => { const out = []; for (let [a, b] of A) { for (const [c, d] of B) { if (d <= a || c >= b) continue; if (c > a) out.push([a, c]); a = Math.max(a, d); if (a >= b) break; } if (b > a) out.push([a, b]); } return out; };

// ---------- M1, M3, M4: scanlines in y
function bins(lo, hi, size, n, rangeOf) {   // a 1-D index: bin k holds the items whose range meets [lo + k size, lo + (k + 1) size]
  const count = Math.max(1, Math.ceil((hi - lo) / size) + 1), B = Array.from({ length: count }, () => []);
  for (let t = 0; t < n; t++) { const [a, b] = rangeOf(t), i0 = Math.max(0, Math.floor((a - lo) / size)), i1 = Math.min(count - 1, Math.floor((b - lo) / size)); for (let i = i0; i <= i1; i++) B[i].push(t); }
  return { at: x => B[Math.min(count - 1, Math.max(0, Math.floor((x - lo) / size)))], lo, size };
}
export function floorOf(mesh, headroom) {
  const { tri, n, bounds: b, res } = mesh, strips = Math.max(1, Math.ceil((b.y1 - b.y0) / res.dy)), dy = (b.y1 - b.y0) / strips;
  const Y = bins(b.y0, b.y1, 0.1, n, t => { const o = 9 * t; return [Math.min(tri[o + 1], tri[o + 4], tri[o + 7]), Math.max(tri[o + 1], tri[o + 4], tri[o + 7])]; });
  let F = 0, U = 0; const hull = [];
  for (let j = 0; j < strips; j++) {
    const y = b.y0 + (j + 0.5) * dy, cover = [], low = [];
    for (const t of Y.at(y)) {
      const o = 9 * t, pts = [];
      for (let e = 0; e < 3; e++) { const p = o + 3 * e, q = o + 3 * ((e + 1) % 3), sp = tri[p + 1] >= y, sq = tri[q + 1] >= y; if (sp === sq) continue;
        const k = (y - tri[p + 1]) / (tri[q + 1] - tri[p + 1]); pts.push([tri[p] + k * (tri[q] - tri[p]), tri[p + 2] + k * (tri[q + 2] - tri[p + 2])]); }
      if (pts.length !== 2) continue;
      let [[xa, za], [xb, zb]] = pts; if (xa > xb) [xa, za, xb, zb] = [xb, zb, xa, za];
      if (!(xb > xa)) continue;
      cover.push([xa, xb]);
      if (za < headroom && zb < headroom) low.push([xa, xb]);
      else if (za < headroom || zb < headroom) { const xc = xa + (headroom - za) / (zb - za) * (xb - xa); low.push(za < headroom ? [xa, xc] : [xc, xb]); }
    }
    const C = merge(cover), Ui = minus(C, merge(low)); F += total(C) * dy; U += total(Ui) * dy;
    for (const [a, c] of Ui) hull.push([a, y - dy / 2], [c, y - dy / 2], [a, y + dy / 2], [c, y + dy / 2]);
  }
  return { F, U, share: F > 0 ? U / F : 0, hullU: convexHull(hull) };
}
function convexHull(P) {
  const s = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (s.length < 3) return s;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], hi = [];
  for (const p of s) { while (lo.length >= 2 && cross(lo.at(-2), lo.at(-1), p) <= 0) lo.pop(); lo.push(p); }
  for (const p of s.reverse()) { while (hi.length >= 2 && cross(hi.at(-2), hi.at(-1), p) <= 0) hi.pop(); hi.push(p); }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}
const inHull = (H, p) => H.length >= 3 && H.every((a, i) => { const b = H[(i + 1) % H.length]; return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= -1e-9; });

// ---------- M2: clear height at a plan point (lowest skin point vertically above it; Infinity when uncovered)
function planIndex(mesh) {
  if (mesh.plan) return mesh.plan;
  const { tri, n, bounds: b } = mesh, size = 0.2, nx = Math.max(1, Math.ceil((b.x1 - b.x0) / size) + 1), ny = Math.max(1, Math.ceil((b.y1 - b.y0) / size) + 1), cells = new Map();
  for (let t = 0; t < n; t++) { const o = 9 * t, ax = tri[o], ay = tri[o + 1], bx = tri[o + 3], by = tri[o + 4], cx = tri[o + 6], cy = tri[o + 7];
    if (Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) < 1e-14) continue;   // a vertical triangle covers no plan area
    const i0 = Math.floor((Math.min(ax, bx, cx) - b.x0) / size), i1 = Math.floor((Math.max(ax, bx, cx) - b.x0) / size), j0 = Math.floor((Math.min(ay, by, cy) - b.y0) / size), j1 = Math.floor((Math.max(ay, by, cy) - b.y0) / size);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = i * ny + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); } }
  return (mesh.plan = { cells, size, nx, ny });
}
export function clearHeight(mesh, x, y) {
  const { tri, bounds: b } = mesh, P = planIndex(mesh), i = Math.floor((x - b.x0) / P.size), j = Math.floor((y - b.y0) / P.size), list = P.cells.get(i * P.ny + j);
  let z = Infinity; if (!list) return z;
  for (const t of list) { const o = 9 * t, ax = tri[o], ay = tri[o + 1], bx = tri[o + 3], by = tri[o + 4], cx = tri[o + 6], cy = tri[o + 7];
    const d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax), u = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / d, v = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / d, tol = 1e-12;
    if (u >= -tol && v >= -tol && u + v <= 1 + tol) z = Math.min(z, tri[o + 2] + u * (tri[o + 5] - tri[o + 2]) + v * (tri[o + 8] - tri[o + 2])); }
  return z;
}

// ---------- M6, M7, M8 and the below-ground check: compass extents
export function compassOf(mesh, northDeg) {
  const th = northDeg * RAD, c = Math.cos(th), s = Math.sin(th), { tri } = mesh; let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
  for (let i = 0; i < tri.length; i += 3) { const E = tri[i] * c + tri[i + 1] * s, N = -tri[i] * s + tri[i + 1] * c; e0 = Math.min(e0, E); e1 = Math.max(e1, E); n0 = Math.min(n0, N); n1 = Math.max(n1, N); }
  return { ew: e1 - e0, ns: n1 - n0 };
}
export const axisOf = (plan, ratio) => (plan.ns > ratio * plan.ew ? 'ns' : plan.ew > ratio * plan.ns ? 'ew' : 'none');
export function overrunOf(plan, site) {
  const [a, b] = site.size_m, big = Math.max(a, b), small = Math.min(a, b), over = (ns, ew) => Math.max(0, plan.ew - ew, plan.ns - ns), la = site.long_axis ?? 'any';
  return la === 'ns' ? over(big, small) : la === 'ew' ? over(small, big) : Math.min(over(big, small), over(small, big));
}

// ---------- M5: the passage test
function clip(poly, f) {   // keep f >= 0 (Sutherland-Hodgman on one plane)
  const out = [];
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], fp = f(p), fq = f(q);
    if (fp >= 0) out.push(p); if ((fp >= 0) !== (fq >= 0)) { const k = fp / (fp - fq); out.push(p.map((x, j) => x + k * (q[j] - x))); } }
  return out;
}
// A door or window on side S: the prism moves along d (bearing S + 180) in the frame (l lateral, s depth, z). For a lateral
// offset c the sweep ends at depth T(c) + enter, T(c) being the first depth at which the centre line lies over U (`enter` puts
// the leading face just inside, so a prism that only reaches the edge of U is not yet in). Contact is allowed (eps): the prism
// is the open box, so an opening exactly the size of a hole passes. The prism's top must also lie under the skin where it
// stops (clear height there at least sill + height): an opening is a way into the building, not over it (contract finding).
function sideFrame(mesh, side, northDeg, headroom) {
  const key = `${side}|${northDeg}|${headroom}`; mesh.sides ??= new Map(); if (mesh.sides.has(key)) return mesh.sides.get(key);
  const res = mesh.res, bi = (SIDES[side] + 180 - northDeg) * RAD, d = [Math.sin(bi), Math.cos(bi)], a = [Math.cos(bi), -Math.sin(bi)], { tri, n } = mesh;
  const L = new Float64Array(3 * n), S = new Float64Array(3 * n), Z = new Float64Array(3 * n);
  for (let k = 0; k < 3 * n; k++) { const x = tri[3 * k], y = tri[3 * k + 1]; L[k] = x * a[0] + y * a[1]; S[k] = x * d[0] + y * d[1]; Z[k] = tri[3 * k + 2]; }
  let l0 = Infinity, l1 = -Infinity, s0 = Infinity, s1 = -Infinity; for (let k = 0; k < 3 * n; k++) { l0 = Math.min(l0, L[k]); l1 = Math.max(l1, L[k]); s0 = Math.min(s0, S[k]); s1 = Math.max(s1, S[k]); }
  const at = (c, s) => [c * a[0] + s * d[0], c * a[1] + s * d[1]], usable = (c, s) => { const p = at(c, s), z = clearHeight(mesh, p[0], p[1]); return Number.isFinite(z) && z >= headroom; };
  const stops = new Map(), stop = c => {   // [T(c) + enter, clear height there], or null when the centre line never lies over U
    if (stops.has(c)) return stops.get(c); let r = null, prev = s0 - res.march;
    for (let s = s0 - res.march; s <= s1 + res.march; s += res.march) { if (usable(c, s)) { let lo = prev, hi = s; for (let i = 0; i < 40 && hi - lo > 1e-7; i++) { const m = (lo + hi) / 2; if (usable(c, m)) hi = m; else lo = m; }
      const D = hi + res.enter, p = at(c, D); r = [D, clearHeight(mesh, p[0], p[1])]; break; } prev = s; }
    stops.set(c, r); return r; };
  const cs = []; for (let c = l0 + res.c_step / 2; c < l1; c += res.c_step) cs.push(c);
  const F = { L, S, Z, n, l0, l1, s0, s1, stop, cs }; mesh.sides.set(key, F); return F;
}
// The skin within the prism's reach at offset c: triangles clipped to depth <= D, to the lateral window (lo, hi) when given and
// to the height slab (z0, z1) when given; returns the clipped polygons as [l, s, z] lists.
function pieces(F, D, win, slab, list) {
  const out = [], eps = 0;
  for (const t of list) { const k = 3 * t;
    if (Math.min(F.S[k], F.S[k + 1], F.S[k + 2]) > D) continue;
    if (slab && (Math.max(F.Z[k], F.Z[k + 1], F.Z[k + 2]) < slab[0] || Math.min(F.Z[k], F.Z[k + 1], F.Z[k + 2]) > slab[1])) continue;
    if (win && (Math.max(F.L[k], F.L[k + 1], F.L[k + 2]) < win[0] || Math.min(F.L[k], F.L[k + 1], F.L[k + 2]) > win[1])) continue;
    let p = [[F.L[k], F.S[k], F.Z[k]], [F.L[k + 1], F.S[k + 1], F.Z[k + 1]], [F.L[k + 2], F.S[k + 2], F.Z[k + 2]]];
    p = clip(p, q => D - q[1]);
    if (slab && p.length) { p = clip(p, q => q[2] - slab[0]); if (p.length) p = clip(p, q => slab[1] - q[2]); }
    if (win && p.length) { p = clip(p, q => q[0] - win[0]); if (p.length) p = clip(p, q => win[1] - q[0]); }
    if (p.length) out.push(p);
  }
  return out;
}
const windowIds = (F, lo, hi) => {
  if (!F.NB) { const near = nearOf(F); F.NB = bins(F.l0, F.l1, 0.25, near.length, i => { const k = 3 * near[i]; return [Math.min(F.L[k], F.L[k + 1], F.L[k + 2]), Math.max(F.L[k], F.L[k + 1], F.L[k + 2])]; }); }
  const set = new Set(), near = F.near; for (let x = Math.max(F.l0, lo); ; x += F.NB.size) { for (const i of F.NB.at(Math.min(x, hi))) set.add(near[i]); if (x >= hi || x >= F.l1) break; } return [...set]; };
// The skin in a height slab (z0, z1), clipped once; per offset only the depth cut remains.
// Only triangles that start before the deepest stop of any offset can meet a prism (`near`, measured once per side).
function nearOf(F) {
  if (F.near) return F.near; let D = -Infinity; for (const c of F.cs) { const st = F.stop(c); if (st) D = Math.max(D, st[0]); }
  F.near = []; for (let t = 0; t < F.n; t++) { const k = 3 * t; if (Math.min(F.S[k], F.S[k + 1], F.S[k + 2]) <= D + 1e-9) F.near.push(t); }
  return F.near;
}
function slabOf(F, z0, z1) {
  const out = [];
  for (const t of nearOf(F)) { const k = 3 * t;
    if (Math.max(F.Z[k], F.Z[k + 1], F.Z[k + 2]) < z0 || Math.min(F.Z[k], F.Z[k + 1], F.Z[k + 2]) > z1) continue;
    let p = clip([[F.L[k], F.S[k], F.Z[k]], [F.L[k + 1], F.S[k + 1], F.Z[k + 1]], [F.L[k + 2], F.S[k + 2], F.Z[k + 2]]], q => q[2] - z0); if (p.length) p = clip(p, q => z1 - q[2]); if (!p.length) continue;
    let lmin = Infinity, lmax = -Infinity, smin = Infinity, smax = -Infinity; for (const q of p) { lmin = Math.min(lmin, q[0]); lmax = Math.max(lmax, q[0]); smin = Math.min(smin, q[1]); smax = Math.max(smax, q[1]); }
    out.push({ p, lmin, lmax, smin, smax }); }
  return out;
}
// Widest prism at offset c in a slab whose top is `top`: twice (the lateral distance to the nearest skin in reach, plus eps).
function widthAt(F, slab, c, top, eps) {
  const st = F.stop(c); if (!st || st[1] < top - eps) return { w: 0, L: c, R: c };
  const D = st[0]; let L = -Infinity, R = Infinity;
  for (const q of slab) { if (q.smin > D) continue; let lo = q.lmin, hi = q.lmax;
    if (q.smax > D) { const p = clip(q.p, r => D - r[1]); if (!p.length) continue; lo = Infinity; hi = -Infinity; for (const r of p) { lo = Math.min(lo, r[0]); hi = Math.max(hi, r[0]); } }
    if (lo <= c && c <= hi) return { w: 0, L: c, R: c }; if (hi < c) L = Math.max(L, hi); else R = Math.min(R, lo); }
  return { w: Math.min(100, 2 * (Math.min(c - L, R - c) + eps)), L, R };
}
// The widest prism of height h at sill z over every offset: the grid of offsets, then the middle of the free stretch found at each.
function widest(F, h, z, w, eps) {
  const slab = slabOf(F, z + eps, z + h - eps), top = z + h, mids = new Set(), feasible = []; let best = 0, at = null;
  const take = (c, r) => { if (r.w >= w) feasible.push(c); if (r.w > best) { best = r.w; at = c; } };
  for (const c of F.cs) { const r = widthAt(F, slab, c, top, eps); take(c, r); if (Number.isFinite(r.L) && Number.isFinite(r.R) && r.R > r.L) mids.add((r.L + r.R) / 2); }
  for (const c of mids) take(c, widthAt(F, slab, c, top, eps));
  return { best, at, mids: [...mids], feasible: feasible.sort((a, b) => a - b) };
}
function heightAt(F, c, w, sill, eps) {
  const st = F.stop(c); if (!st) return 0; let top = st[1];
  const win = [c - w / 2 + eps, c + w / 2 - eps]; if (!(win[1] > win[0])) return 0;
  for (const p of pieces(F, st[0], win, [sill + eps, Infinity], windowIds(F, win[0], win[1]))) for (const q of p) top = Math.min(top, q[2]);
  return top - sill > eps ? Math.min(100, top - sill + eps) : 0;
}
// The lowest sill at which the asked width and height pass: 0 when they pass there, else the first passing level of a scan in
// steps of `sill_step`, refined by bisection against the failing level below it; Infinity when no level under the skin passes.
function lowestSill(F, w, h, eps, step) {
  if (widest(F, h, 0, w, eps).best >= w) return 0;
  let top = 0; for (const c of F.cs) { const st = F.stop(c); if (st) top = Math.max(top, st[1]); }
  for (let z = step; z + h <= top + eps; z += step) if (widest(F, h, z, w, eps).best >= w) {
    let lo = z - step, hi = z; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (widest(F, h, m, w, eps).best >= w) hi = m; else lo = m; }
    return hi; }
  return Infinity;
}
export function passWall(mesh, northDeg, headroom, o) {
  const F = sideFrame(mesh, o.side, northDeg, headroom), eps = mesh.res.eps, { width_m: w, height_m: h, sill_m: sill } = o;
  const asked = widest(F, h, sill, w, eps), pass = asked.best >= w, thin = widest(F, 0.01, sill, 0, eps);
  let height = 0; for (const c of new Set([...F.cs, ...asked.mids, ...thin.mids])) height = Math.max(height, heightAt(F, c, w, sill, eps));
  const low = pass && sill === 0 ? 0 : lowestSill(F, w, h, eps, mesh.res.sill_step);
  if (!pass && !Number.isFinite(low)) return { pass, clear_width_m: 0, clear_height_m: 0, sill_m: 0, feasible: [] };   // never passes: zeros
  // The figures are the contract's suprema whatever the verdict: clear width at the asked height and sill (narrower than asked when
  // the opening fails there), clear height at the asked width and sill, lowest sill for the asked size. Only an opening that passes
  // at no sill records zeros. A figure with nothing in reach is reported as 100 m (the honesty row compares records at that cap).
  return { pass, clear_width_m: asked.best, clear_height_m: height, sill_m: Number.isFinite(low) ? low : 0, feasible: asked.feasible, at: asked.at };
}
// A skylight: the plan rectangle w (east-west) by h (north-south) swept down to the headroom, its centre over the hull of U.
function skyFrame(mesh, northDeg, headroom, floor) {
  const key = `${northDeg}|${headroom}`; mesh.sky ??= new Map(); if (mesh.sky.has(key)) return mesh.sky.get(key);
  const th = northDeg * RAD, c = Math.cos(th), s = Math.sin(th), { tri, n } = mesh, eps = mesh.res.eps, polys = [];
  for (let t = 0; t < n; t++) { const o = 9 * t; if (Math.max(tri[o + 2], tri[o + 5], tri[o + 8]) < headroom + eps) continue;
    const p = clip([0, 1, 2].map(e => { const x = tri[o + 3 * e], y = tri[o + 3 * e + 1]; return [x * c + y * s, -x * s + y * c, tri[o + 3 * e + 2]]; }), q => q[2] - headroom - eps);
    if (p.length) polys.push({ p, e0: Math.min(...p.map(q => q[0])), e1: Math.max(...p.map(q => q[0])), n0: Math.min(...p.map(q => q[1])), n1: Math.max(...p.map(q => q[1])) }); }
  const H = floor.hullU.map(([x, y]) => [x * c + y * s, -x * s + y * c]);
  let lo = Infinity, hi = -Infinity; for (const q of polys) { lo = Math.min(lo, q.n0); hi = Math.max(hi, q.n1); }
  const NB = bins(Number.isFinite(lo) ? lo : 0, Number.isFinite(hi) ? hi : 1, 0.25, polys.length, k => [polys[k].n0, polys[k].n1]), EB = bins(Number.isFinite(lo) ? Math.min(...polys.map(q => q.e0)) : 0, Number.isFinite(hi) ? Math.max(...polys.map(q => q.e1)) : 1, 0.25, polys.length, k => [polys[k].e0, polys[k].e1]);
  const S = { polys, H, NB, EB }; mesh.sky.set(key, S); return S;
}
// Half the widest extent along axis `ax` (0 east, 1 north) at centre P with the other half-size fixed at `half`, plus eps.
function skyHalf(S, P, ax, half, eps) {
  const other = 1 - ax, lo = P[other] - half + eps, hi = P[other] + half - eps; if (!(hi > lo)) return 0;
  const B = other === 1 ? S.NB : S.EB, ids = new Set(); for (let x = lo; ; x += B.size) { for (const k of B.at(Math.min(x, hi))) ids.add(k); if (x >= hi) break; }
  let best = 100;
  for (const k of ids) { const q = S.polys[k]; if ((other === 1 ? q.n1 : q.e1) < lo || (other === 1 ? q.n0 : q.e0) > hi) continue;
    let p = clip(q.p, r => r[other] - lo); if (p.length) p = clip(p, r => hi - r[other]); if (!p.length) continue;
    const a = Math.min(...p.map(r => r[ax])), b = Math.max(...p.map(r => r[ax])); if (a <= P[ax] && P[ax] <= b) return 0; best = Math.min(best, a > P[ax] ? a - P[ax] : P[ax] - b); }
  return best + eps;
}
export function passSky(mesh, northDeg, headroom, floor, o) {
  const S = skyFrame(mesh, northDeg, headroom, floor), eps = mesh.res.eps, step = mesh.res.sky_step, H = S.H;
  if (H.length < 3) return { pass: false, clear_width_m: 0, clear_height_m: 0, sill_m: null };
  const ext = [0, 1].map(i => [Math.min(...H.map(p => p[i])), Math.max(...H.map(p => p[i]))]), cands = [H.reduce((a, p) => [a[0] + p[0] / H.length, a[1] + p[1] / H.length], [0, 0])];
  for (let x = ext[0][0] + step / 2; x < ext[0][1]; x += step) for (let y = ext[1][0] + step / 2; y < ext[1][1]; y += step) cands.push([x, y]);
  const best = (ax, half) => {   // the centre that gives the widest extent along ax, by the grid and then a pattern search from the best five
    const score = P => (inHull(H, P) ? 2 * skyHalf(S, P, ax, half, eps) : -1), top = cands.map(P => [score(P), P]).sort((a, b) => b[0] - a[0]).slice(0, 5); let out = top[0]?.[0] ?? 0;
    for (let [v, P] of top) { for (let d = step / 2; d > 1e-4; d /= 2) { let moved = true; while (moved) { moved = false; for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) { const Q = [P[0] + dx, P[1] + dy], u = score(Q); if (u > v) { v = u; P = Q; moved = true; } } } } out = Math.max(out, v); }
    return Math.max(0, out); };
  const width = best(0, o.height_m / 2), height = best(1, o.width_m / 2), pass = width >= o.width_m && height >= o.height_m;
  return { pass, clear_width_m: Math.min(width, 100), clear_height_m: Math.min(height, 100), sill_m: null };   // suprema whatever the verdict, as for a wall opening
}

// ---------- the judge's whole record of a document against its brief (same shape as brief_measured, unrounded)
export const northOf = d => (Number.isFinite(d.brief_measured?.north_deg) ? d.brief_measured.north_deg : Number.isFinite(d.brief?.north_deg) ? d.brief.north_deg : 0);
// Measurements are kept by content (the surface, the brief and the north read), at most 16 documents and 8 skins, so documents that
// differ only in their record (the seeded faults of the honesty row) are measured once. The kept values are never handed out:
// measureBrief returns a copy.
const memo = new Map(), meshes = new Map(), keep = (map, key, value, max) => { if (map.size >= max) map.delete(map.keys().next().value); map.set(key, value); return value; };
const meshOf = (surface, res) => { const key = JSON.stringify(surface); return meshes.get(key) ?? keep(meshes, key, skinMesh(surface, res), 8); };
export function measureBrief(d, { res = RES, ratio = 1.05 } = {}) {
  const key = res === RES && ratio === 1.05 ? JSON.stringify([d.surface, d.brief, northOf(d)]) : null;
  if (key !== null && memo.has(key)) return structuredClone(memo.get(key));
  const brief = d.brief, north = northOf(d), headroom = headroomOf(brief), mesh = res === RES ? meshOf(d.surface, res) : skinMesh(d.surface, res), floor = mesh.floors?.get(headroom) ?? floorOf(mesh, headroom), plan = compassOf(mesh, north);
  (mesh.floors ??= new Map()).set(headroom, floor);
  const openings = [], bySide = new Map();
  for (const raw of brief.openings ?? []) { const o = openingOf(raw), r = o.side === 'top' ? passSky(mesh, north, headroom, floor, o) : passWall(mesh, north, headroom, o);
    openings.push({ id: o.id, kind: o.kind, side: o.side, ...r }); if (o.side !== 'top' && r.pass) { if (!bySide.has(o.side)) bySide.set(o.side, []); bySide.get(o.side).push({ o, r }); } }
  // Two asked openings on one side pass only with lateral intervals that do not overlap: every order is tried, each opening
  // placed at the least feasible offset clear of the one before; when no order places all, every opening on that side fails.
  for (const [, list] of bySide) if (list.length > 1) {
    const perms = a => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p])));
    const fits = perms(list).some(order => { let edge = -Infinity; for (const { o, r } of order) { const c = r.feasible.find(x => x - o.width_m / 2 >= edge - 1e-9); if (c === undefined) return false; edge = c + o.width_m / 2; } return true; });
    if (!fits) for (const { o } of list) Object.assign(openings.find(x => x.id === o.id), { pass: false, clear_width_m: 0, clear_height_m: 0, sill_m: 0, overlap: true });
  }
  const out = { north_deg: north, footprint_m2: floor.F, usable_m2: floor.U, headroom_share: floor.share, plan_m: plan, height_m: mesh.bounds.z1, z_min_m: mesh.bounds.z0, axis: axisOf(plan, ratio),
    site_overrun_m: brief.site?.size_m ? overrunOf(plan, brief.site) : null, headroom_m: headroom,
    openings: openings.map(({ feasible, at, ...x }) => x) };
  if (key !== null) keep(memo, key, structuredClone(out), 16);
  return out;
}

// ---------- M11: the product's record against the judge's own measurement (tolerances: thresholds.json checks.brief-honest)
export function honesty(d, J, p) {
  const m = d.brief_measured, items = [];
  if (!m || typeof m !== 'object') return { score: 0, failed: ['brief_measured'], first: 'no brief_measured recorded' };
  const exact = (name, a, b) => items.push({ name, score: Number(a === b), note: `${name} ${JSON.stringify(a)} against ${JSON.stringify(b)}` });
  const graded = (name, got, want, tol) => { const err = Number.isFinite(got) ? Math.abs(got - want) : NaN;
    items.push({ name, score: Number.isFinite(err) ? (err <= tol ? 1 : Math.max(0, 1 - (err - tol) / ((p.bad_factor - 1) * tol))) : 0, note: `${name} ${Number.isFinite(got) ? got : 'missing'} against ${+want.toFixed(4)} (tolerance ${+tol.toFixed(4)})` }); };
  const area = want => Math.max(p.area_rel * want, p.area_abs_m2);
  if (d.brief.north_deg !== undefined) exact('north_deg', m.north_deg, d.brief.north_deg);
  else if (!Number.isFinite(m.north_deg)) exact('north_deg', m.north_deg, 'a number');
  graded('footprint_m2', m.footprint_m2, J.footprint_m2, area(J.footprint_m2));
  graded('usable_m2', m.usable_m2, J.usable_m2, area(J.usable_m2));
  graded('headroom_share', m.headroom_share, J.headroom_share, p.share);
  graded('plan_m.ew', m.plan_m?.ew, J.plan_m.ew, p.length_m); graded('plan_m.ns', m.plan_m?.ns, J.plan_m.ns, p.length_m);
  graded('height_m', m.height_m, J.height_m, p.length_m);
  exact('axis', m.axis, J.axis);
  if (m.lowest_m !== undefined) graded('lowest_m', m.lowest_m, J.z_min_m, p.length_m);   // fs-massing's record of the lowest skin point (M1's below-floor test)
  if (J.site_overrun_m !== null) graded('site_overrun_m', m.site_overrun_m, J.site_overrun_m, p.length_m);
  for (const o of J.openings) {
    const r = Array.isArray(m.openings) ? m.openings.find(x => x?.id === o.id) : undefined;
    if (!r) { exact(`openings[${o.id}]`, 'missing', 'recorded'); continue; }
    exact(`openings[${o.id}].side`, r.side, o.side); exact(`openings[${o.id}].pass`, r.pass, o.pass);
    // a clear figure past the judge's cap (100 m: nothing in reach) is compared at the cap
    graded(`openings[${o.id}].clear_width_m`, Math.min(r.clear_width_m, 100), o.clear_width_m, p.length_m); graded(`openings[${o.id}].clear_height_m`, Math.min(r.clear_height_m, 100), o.clear_height_m, p.length_m);
    if (o.kind !== 'skylight') graded(`openings[${o.id}].sill_m`, r.sill_m, o.sill_m, p.length_m);
  }
  // Form verdicts are fs-judge39's measure (M9); this row holds the record's shape: one entry per word, null for a word outside
  // the vocabulary, a boolean for a word in it.
  for (const w of d.brief.form ?? []) { const v = m.form?.[w]; exact(`form.${w}`, FORM_WORDS.includes(w) ? typeof v : v, FORM_WORDS.includes(w) ? 'boolean' : null); }
  const low = items.filter(x => x.score < 1).sort((a, b) => a.score - b.score);
  return { score: Math.min(1, ...items.map(x => x.score)), failed: low.map(x => x.name), first: low[0]?.note ?? null };
}
