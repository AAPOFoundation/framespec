// Independent closest-point and peak bounds for a positive-weight rational bicubic spline.
// Knot insertion preserves the homogeneous polynomial and gives Bezier cells. Each cell
// lies in the convex hull of its dehomogenised controls. Subdivision shrinks that hull:
// distance to its AABB is a lower bound, every evaluated surface point an upper bound.
// Branch-and-bound stops only when all bounds are within epsilon metres of the best.
// Thus no local minimum more than epsilon closer can be missed (floating-point roundoff
// excepted). Dense Newton starts accelerate this proof; they are not its guarantee.
import { patchPoint as patchPointAny, patchPointFinite } from './patch.mjs';
const clamp = x => Math.max(0, Math.min(1, x));
// distance, mix and xyz written out for the 3- and 4-entry points they always receive here, with the same operations in the
// same order as the general forms they fall back to.
const distance = (a, b) => (Array.isArray(a) && a.length === 3 ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : Math.hypot(...a.map((x, i) => x - b[i])));
const mix = (a, b, t) => (Array.isArray(a) && a.length === 4 ? [a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t, a[2] * (1 - t) + b[2] * t, a[3] * (1 - t) + b[3] * t] : a.map((x, i) => x * (1 - t) + b[i] * t));
function insert(points, knots, t) {
  const k = knots.findLastIndex(x => x <= t), s = knots.filter(x => x === t).length, out = [];
  for (let i = 0; i <= points.length; i++) {
    if (i <= k - 3) out.push(points[i]);
    else if (i >= k - s + 1) out.push(points[i - 1]);
    else out.push(mix(points[i - 1], points[i], (t - knots[i]) / (knots[i + 3] - knots[i])));
  }
  return { points: out, knots: [...knots.slice(0, k + 1), t, ...knots.slice(k + 1)] };
}
function refine(points) {
  const n = points.length, spans = n - 3;
  let knots = [0, 0, 0, 0, ...Array.from({ length: spans - 1 }, (_, i) => (i + 1) / spans), 1, 1, 1, 1];
  for (let i = 1; i < spans; i++) for (let r = 0; r < 2; r++) ({ points, knots } = insert(points, knots, i / spans));
  return points;
}
const cache = new Map();
// Rows of one length, every entry an [x, y, z] or [x, y, z, w] array of finite numbers with w > 0 (explicit loops: holes count).
function rectangularFinite(c) {
  if (!Array.isArray(c) || !Array.isArray(c[0])) return false; const m = c[0].length;
  for (let i = 0; i < c.length; i++) { const row = c[i]; if (!Array.isArray(row) || row.length !== m) return false;
    for (let j = 0; j < m; j++) { const p = row[j]; if (!Array.isArray(p) || (p.length !== 3 && p.length !== 4)) return false;
      for (let k = 0; k < p.length; k++) if (typeof p[k] !== 'number' || !Number.isFinite(p[k])) return false;
      if (p.length === 4 && !(p[3] > 0)) return false; } }
  return true;
}
function cellsOf(surface) {
  const key = JSON.stringify(surface.control); if (cache.has(key)) return cache.get(key);
  const h = surface.control.map(row => row.map(p => { const w = p[3] ?? 1; if (!(w > 0) || (p.length !== 3 && p.length !== 4) || !p.every(Number.isFinite)) throw Error('positive finite patch weights required'); return [p[0] * w, p[1] * w, p[2] * w, w]; }));
  const along = h.map(refine), cols = along[0].map((_, j) => refine(along.map(row => row[j]))), net = cols[0].map((_, i) => cols.map(col => col[i])), cells = [];
  const nu = (net.length - 1) / 3, nv = (net[0].length - 1) / 3;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) cells.push({ net: net.slice(i * 3, i * 3 + 4).map(row => row.slice(j * 3, j * 3 + 4)), uv: [i / nu, j / nv, (i + 1) / nu, (j + 1) / nv] });
  // Every control is finite with a positive finite weight (checked above); a rectangular net may also be evaluated by
  // patchPointFinite, which is bitwise patchPoint there. JSON-equal nets have the same shape and the same finite numbers.
  cells.finite = rectangularFinite(surface.control);
  if (cache.size >= 32) cache.clear(); cache.set(key, cells); return cells;
}
function splitLine(p, t = .5) {
  const a = mix(p[0], p[1], t), b = mix(p[1], p[2], t), c = mix(p[2], p[3], t), d = mix(a, b, t), e = mix(b, c, t), f = mix(d, e, t);
  return [[p[0], a, d, f], [f, e, c, p[3]]];
}
function split(cell, heightOnly = false, requestedAxis, fraction = .5) {
  const { net, uv } = cell;
  const variation = axis => { let largest=0; for(let i=0;i<4;i++) for(let j=0;j<3;j++) { const a=xyz(axis===0?net[j][i]:net[i][j]),b=xyz(axis===0?net[j+1][i]:net[i][j+1]); largest=Math.max(largest,heightOnly?Math.abs(a[2]-b[2]):distance(a,b)); } return largest; };
  const axis = requestedAxis ?? (variation(0) >= variation(1) ? 0 : 1);
  let halves;
  if (axis === 0) { const cols = net[0].map((_, j) => splitLine(net.map(row => row[j]), fraction)); halves = [0, 1].map(k => [0, 1, 2, 3].map(i => cols.map(c => c[k][i]))); }
  else { const rows = net.map(row => splitLine(row, fraction)); halves = [0, 1].map(k => rows.map(r => r[k])); }
  const mid = uv[axis] + (uv[axis + 2] - uv[axis]) * fraction, a = [...uv], b = [...uv]; a[axis + 2] = mid; b[axis] = mid;
  return [{ net: halves[0], uv: a }, { net: halves[1], uv: b }];
}
const xyz = p => (Array.isArray(p) && p.length >= 3 ? [p[0] / p[3], p[1] / p[3], p[2] / p[3]] : p.slice(0, 3).map(x => x / p[3]));
function bounds(cell) {
  if (cell.bounds) return cell.bounds;
  const points = cell.points ??= cell.net.flat().map(xyz);
  return cell.bounds = { lo: [0, 1, 2].map(k => Math.min(...points.map(p => p[k]))), hi: [0, 1, 2].map(k => Math.max(...points.map(p => p[k]))) };
}
function newton(surface, point, start, domain, patchPoint) {
  const clip = (x, k) => Math.max(domain[k], Math.min(domain[k + 2], x));
  let uv = start.map(clip), at = patchPoint(surface, ...uv), d = distance(at, point);   // at: the surface point at uv, reused
  for (let it = 0; it < 40 && d > 1e-12; it++) {
    const p = at, r = p.map((x, k) => x - point[k]);
    const derivatives = [0, 1].map(k => { const a = [...uv], b = [...uv]; a[k] = clip(uv[k] - 1e-5, k); b[k] = clip(uv[k] + 1e-5, k); const pa = patchPoint(surface, ...a), pb = patchPoint(surface, ...b); return pa.map((x, j) => (pb[j] - x) / (b[k] - a[k])); });
    const [u, v] = derivatives, dot = (a, b) => a.reduce((s, x, k) => s + x * b[k], 0), aa = dot(u, u), ab = dot(u, v), bb = dot(v, v), ru = dot(r, u), rv = dot(r, v), det = aa * bb - ab * ab;
    if (!(aa > 0 || bb > 0)) break;
    const fixedU = (uv[0] <= domain[0]+1e-12 && ru > 0) || (uv[0] >= domain[2]-1e-12 && ru < 0);
    const fixedV = (uv[1] <= domain[1]+1e-12 && rv > 0) || (uv[1] >= domain[3]-1e-12 && rv < 0);
    const delta = fixedU ? [0, bb ? rv / bb : 0] : fixedV ? [aa ? ru / aa : 0, 0]
      : det > 1e-24 ? [(bb * ru - ab * rv) / det, (aa * rv - ab * ru) / det] : aa >= bb ? [ru / aa, 0] : [0, rv / bb]; let improved = false;
    for (let f = 1; f >= 1 / 1024; f /= 2) { const next = uv.map((x, k) => clip(x - f * delta[k], k)), q = patchPoint(surface, ...next), nd = distance(q, point); if (nd < d) { uv = next; at = q; d = nd; improved = true; break; } }
    if (!improved) break;
  }
  return { d, u: uv[0], v: uv[1] };
}
// Restrict the homogeneous Bezier cells by de Casteljau before bounding them.
// Clipping only Newton would leave the global search free to escape the panel.
export function closestPatch(surface, point, hint = [.5, .5], epsilon = 1e-7, domain = [0,0,1,1]) {
  if (domain.length !== 4 || !domain.every(Number.isFinite) || domain[0] < 0 || domain[1] < 0 || domain[2] > 1 || domain[3] > 1 || domain[0] >= domain[2] || domain[1] >= domain[3]) throw Error('invalid patch search rectangle');
  const whole = cellsOf(surface), domainKey = JSON.stringify(domain), patchPoint = whole.finite ? patchPointFinite : patchPointAny;
  whole.domains ??= new Map();
  if (!whole.domains.has(domainKey)) {
    const clipped = [];
    for (let cell of whole) {
      if ([0,1].some(k => cell.uv[k] >= domain[k+2] || cell.uv[k+2] <= domain[k])) continue;
      for (const k of [0,1]) {
        if (cell.uv[k] < domain[k]) cell = split(cell,false,k,(domain[k]-cell.uv[k])/(cell.uv[k+2]-cell.uv[k]))[1];
        if (cell.uv[k+2] > domain[k+2]) cell = split(cell,false,k,(domain[k+2]-cell.uv[k])/(cell.uv[k+2]-cell.uv[k]))[0];
      }
      clipped.push(cell);
    }
    whole.domains.set(domainKey, clipped);
  }
  const cells = whole.domains.get(domainKey), key = JSON.stringify([point,epsilon]);
  cells.results ??= new Map(); if (cells.results.has(key)) return cells.results.get(key);
  const finish = result => { cells.results.set(key,result); return result; };
  let best = newton(surface, point, hint, domain, patchPoint);
  if (best.d <= epsilon) return finish(best);
  // Reuse the dense seed positions, not distances, across points on this surface.
  if (!cells.seeds) {
    const nu = Math.max(8, (surface.control.length - 3) * 4), nv = Math.max(8, (surface.control[0].length - 3) * 4);
    cells.seeds = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const uv = [domain[0]+(domain[2]-domain[0])*i/nu, domain[1]+(domain[3]-domain[1])*j/nv]; cells.seeds.push({uv, p:patchPoint(surface,...uv)}); }
  }
  const starts = cells.seeds.map(s => ({uv:s.uv,d:distance(s.p,point)})).sort((a,b)=>a.d-b.d);
  for (const s of starts.slice(0, 8)) { const r = newton(surface, point, s.uv, domain, patchPoint); if (r.d < best.d) best = r; if (best.d <= epsilon) return finish(best); }
  const pending = [...cells];
  let bestAt = patchPoint(surface,best.u,best.v);
  while (pending.length) {
    const cell = pending.pop(), b = bounds(cell); let lower = Math.hypot(...point.map((x, k) => Math.max(b.lo[k] - x, 0, x - b.hi[k])));
    // A projection of the control hull on any unit vector also bounds distance.
    // Use the current residual direction: especially tight on sloping smooth cells.
    const direction = point.map((x,k)=>(x-bestAt[k])/best.d);
    const projections = (cell.points ??= cell.net.flat().map(xyz)).map(p=>p.reduce((n,x,k)=>n+(x-point[k])*direction[k],0));
    lower = Math.max(lower, Math.min(...projections), -Math.max(...projections));
    if (lower >= best.d - epsilon) continue;
    const uv = [(cell.uv[0] + cell.uv[2]) / 2, (cell.uv[1] + cell.uv[3]) / 2], centre = patchPoint(surface, ...uv), d = distance(centre, point);
    if (d < best.d) { best = { d, u: uv[0], v: uv[1] }; bestAt=centre; }
    if (best.d <= epsilon) return finish(best);
    const local = point.map((x,k)=>(x-centre[k])/d), localProjections=cell.points.map(p=>p.reduce((n,x,k)=>n+(x-point[k])*local[k],0));
    lower=Math.max(lower,Math.min(...localProjections),-Math.max(...localProjections));
    if (lower >= best.d-epsilon) continue;
    pending.push(...split(cell));
  }
  return finish(best);
}
// The same convex-hull proof bounds the global height, including narrow peaks and edges.
export function boundedPatchHeight(surface, epsilon = 1e-10) {
  const whole = cellsOf(surface), patchPoint = whole.finite ? patchPointFinite : patchPointAny; let best = -Infinity; const pending = [...whole];
  for (const cell of pending) for (const i of [0, 3]) for (const j of [0, 3]) best = Math.max(best, xyz(cell.net[i][j])[2]);
  while (pending.length) { pending.sort((a,b)=>bounds(a).hi[2]-bounds(b).hi[2]); const cell = pending.pop(); if (bounds(cell).hi[2] <= best + epsilon) continue;
    const p = patchPoint(surface, (cell.uv[0] + cell.uv[2]) / 2, (cell.uv[1] + cell.uv[3]) / 2); best = Math.max(best, p[2]); pending.push(...split(cell, true)); }
  return best;
}
