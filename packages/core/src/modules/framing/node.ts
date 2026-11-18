import type { Connection, Member, Point3 } from '../../model.ts';

/**
 * Joint zones of a frame (wave 2 plan, section 2, definitions 1 to 5), computed from each member's own recorded path and section dimensions. Two members that leave one point at the angle
 * theta are as far apart as their two circumscribed radii only at (ra + rb) / (2 sin(theta / 2)) from it, so below 60 degrees the pair overlaps over a length the angle dictates and is coped into
 * the other, or into a node piece, within that distance. A connection at which a pair is under 60 degrees carries `node: { angle_deg, zone_m }`; members are never trimmed.
 */
export const NODE_TOL_M = 0.01, NODE_ANGLE_DEG = 60, NODE_MIN_ANGLE_DEG = 30;
/** What the joint reading needs of a section: the catalogue row's dimensions. */
export type Dimensions = { od_mm?: number; b_mm?: number; bf_mm?: number; d_mm?: number };
/** A pair of members that both pass through a joint; `angle_deg` is null when one of them has no leaving direction there (it ends within d0 of the point), which definition 5 counts at d0 + NODE_TOL_M. */
export type Pair = { a: string; b: string; angle_deg: number | null; zone_m: number; broken?: boolean };
/** The least roundoff of atan2 on unit directions (a pair laid at exactly 30 degrees reads 29.999999999999993), met by the judge as well (lib/frame.mjs pairZone). */
export const ANGLE_EPS_DEG = 1e-9;

/** Definition 1: the circumscribed radius of a section in metres (CHS: half the outside diameter; otherwise half the diagonal of its box). */
export function sectionRadius_m(s: Dimensions): number {
  return s.od_mm !== undefined ? s.od_mm / 2000 : Math.hypot(s.b_mm ?? s.bf_mm ?? 0, s.d_mm ?? 0) / 2000;
}
const sub = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a: Point3) => Math.hypot(a[0], a[1], a[2]);

/** The point of a polyline nearest `at`: its segment, its fraction along it and its distance. */
function nearest(path: Point3[], at: Point3): { i: number; t: number; d: number } {
  let best = { i: 0, t: 0, d: Infinity };
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]!, ab = sub(path[i + 1]!, a), aa = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2], ap = sub(at, a);
    const t = aa > 0 ? Math.min(1, Math.max(0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / aa)) : 0;
    const d = norm([ap[0] - t * ab[0], ap[1] - t * ab[1], ap[2] - t * ab[2]]);
    if (d < best.d) best = { i, t, d };
  }
  return best;
}
const unit = (v: Point3): Point3 => { const n = norm(v); return [v[0] / n, v[1] / n, v[2] / n]; };
/** The first point along a chain of points, starting at chain[0], whose straight-line distance from `at` is d0, as a unit vector from `at`; null when the chain never gets that far. */
function firstAt(chain: Point3[], at: Point3, d0: number): Point3 | null {
  for (let k = 0; k + 1 < chain.length; k++) {
    const a = chain[k]!, b = chain[k + 1]!, da = norm(sub(a, at)), db = norm(sub(b, at));
    if (k === 0 && da >= d0) return unit(sub(a, at));
    if (db < d0) continue;
    // |a + s (b - a) - at| = d0, the root on [0, 1] (da < d0 <= db, so there is exactly one rising through d0 first)
    const v = sub(a, at), e = sub(b, a), qa = e[0] * e[0] + e[1] * e[1] + e[2] * e[2], qb = v[0] * e[0] + v[1] * e[1] + v[2] * e[2], qc = da * da - d0 * d0;
    const s = Math.min(1, Math.max(0, (-qb + Math.sqrt(Math.max(0, qb * qb - qa * qc))) / qa));
    return unit(sub([a[0] + s * e[0], a[1] + s * e[1], a[2] + s * e[2]], at));
  }
  return null;
}

/** Whether a path passes within NODE_TOL_M of `at` (the judge's own test of a member through a joint, pointLineDist <= node_tol_m). */
export function passes(path: Point3[], at: Point3): boolean { return path.length >= 2 && nearest(path, at).d <= NODE_TOL_M; }

/**
 * Definition 3: the leaving directions of a path at the point `at` (its own point of the pair's meeting, below) for the pair distance d0: from the point of the path nearest `at`, along each side,
 * the unit vector from `at` to the first point at straight-line distance d0. A member that ends there has one, one that runs through has two, and a side that never reaches d0 has none.
 */
export function leaving(path: Point3[], at: Point3, d0: number): Point3[] {
  if (path.length < 2) return [];
  const { i, t } = nearest(path, at);
  const a = path[i]!, b = path[i + 1]!, here: Point3 = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
  const forward = [here, ...path.slice(i + 1)], backward = [here, ...path.slice(0, i + 1).reverse()];
  return [firstAt(forward, at, d0), firstAt(backward, at, d0)].filter((x): x is Point3 => x !== null && norm(x) > 0 && x.every(Number.isFinite));
}

/**
 * The closest points of two segments (their fractions s on ab and t on cd, and their distance); parallel and degenerate pairs take s = 0 (or the one segment that has length),
 * as the judge's reading does, so a collinear run is met at its start.
 */
function closestOfSegments(a: Point3, b: Point3, c: Point3, d: Point3): { s: number; t: number; d: number } {
  const u = sub(b, a), v = sub(d, c), w = sub(a, c), clamp01 = (x: number) => Math.max(0, Math.min(1, x));
  const uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2], vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2], uv = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const uw = u[0] * w[0] + u[1] * w[1] + u[2] * w[2], vw = v[0] * w[0] + v[1] * w[1] + v[2] * w[2];
  let s = 0, t = 0;
  if (uu > 1e-18 && vv > 1e-18) {
    const den = uu * vv - uv * uv;
    s = den > 1e-18 * uu * vv ? clamp01((uv * vw - uw * vv) / den) : 0;
    t = (uv * s + vw) / vv;
    if (t < 0) { t = 0; s = clamp01(-uw / uu); } else if (t > 1) { t = 1; s = clamp01((uv - uw) / uu); }
  } else if (uu > 1e-18) s = clamp01(-uw / uu);
  else if (vv > 1e-18) t = clamp01(vw / vv);
  return { s, t, d: norm([a[0] + u[0] * s - c[0] - v[0] * t, a[1] + u[1] * s - c[1] - v[1] * t, a[2] + u[2] * s - c[2] - v[2] * t]) };
}
const lerp = (a: Point3, b: Point3, t: number): Point3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/**
 * Where a pair meets: `pa` on a, `pb` on b and their middle `m`. A connection's point may stand up to NODE_TOL_M off each member, and read from such a point a pair's directions open
 * (a point off the bisector of two members at theta turns each away from its partner by asin(s sin(theta/2) / d0)), so the pair is read where the two curves are closest: in the stretch
 * of both within twice the tolerance of each other that holds `at`, the least distance, a tie (a collinear run) going to the pair nearest `at`. Where `at` lies on both curves to a
 * nanometre they meet there and `at` is returned.
 */
export function meeting(a: Point3[], b: Point3[], at: Point3): { pa: Point3; pb: Point3; m: Point3 } {
  const tol2 = 2 * NODE_TOL_M, onBoth = nearest(a, at).d <= 1e-9 && nearest(b, at).d <= 1e-9;
  if (onBoth) return { pa: at, pb: at, m: at };
  const nA = a.length - 1, nB = b.length - 1, seen = new Set<number>(), stack: [number, number][] = [];
  const near = (line: Point3[], n: number) => Array.from({ length: n }, (_, k) => k).filter(k => closestOfSegments(at, at, line[k]!, line[k + 1]!).d <= tol2);
  for (const i of near(a, nA)) for (const j of near(b, nB)) { seen.add(i * nB + j); stack.push([i, j]); }
  let best: { pa: Point3; pb: Point3; d: number; far: number } | null = null;
  while (stack.length) {
    const [i, j] = stack.pop()!, r = closestOfSegments(a[i]!, a[i + 1]!, b[j]!, b[j + 1]!), pa = lerp(a[i]!, a[i + 1]!, r.s), pb = lerp(b[j]!, b[j + 1]!, r.t), far = norm(sub(pa, at)) + norm(sub(pb, at));
    if (!best || r.d < best.d - 1e-12 || (Math.abs(r.d - best.d) <= 1e-12 && far < best.far)) best = { pa, pb, d: r.d, far };
    if (!(r.d <= tol2)) continue;
    for (const di of [-1, 0, 1]) for (const dj of [-1, 0, 1]) {
      const x = i + di, y = j + dj;
      if (x < 0 || y < 0 || x >= nA || y >= nB || seen.has(x * nB + y)) continue;
      seen.add(x * nB + y); stack.push([x, y]);
    }
  }
  return best ? { pa: best.pa, pb: best.pb, m: [(best.pa[0] + best.pb[0]) / 2, (best.pa[1] + best.pb[1]) / 2, (best.pa[2] + best.pb[2]) / 2] } : { pa: at, pb: at, m: at };
}
/**
 * Whether a granted zone holds: from d0 out to the zone's radius `zone`, every point of either member must stand at least |p - m| sin(NODE_MIN_ANGLE_DEG) from the partner's curve, m the meeting. A member that turns back
 * towards its partner inside the zone is read as under the least angle there, and its pair is not granted the zone. Returns the least angle found (degrees) or null when the zone holds. Each segment is read at steps of d0 / 16 and
 * where it meets the spheres of radius d0 and `zone` (a point nearest the crossing then lies within d0 / 16 of it).
 */
export function zoneBreak_deg(a: Point3[], b: Point3[], m: Point3, d0: number, zone: number): number | null {
  const sinMin = Math.sin(NODE_MIN_ANGLE_DEG * Math.PI / 180), step = d0 / 16; let worst: number | null = null;
  for (const [x, y] of [[a, b], [b, a]] as const) for (let k = 1; k < x.length; k++) {
    const p0 = x[k - 1]!, p1 = x[k]!, e = sub(p1, p0), len = norm(e);
    if (!(len > 0)) continue;
    const n = Math.max(1, Math.ceil(len / step)), ts = Array.from({ length: n + 1 }, (_, i) => i / n), w = sub(p0, m), B = w[0] * e[0] + w[1] * e[1] + w[2] * e[2], A = len * len;
    for (const rad of [d0, zone]) {
      const det = B * B - A * (w[0] * w[0] + w[1] * w[1] + w[2] * w[2] - rad * rad);
      if (det >= 0) for (const t of [(-B - Math.sqrt(det)) / A, (-B + Math.sqrt(det)) / A]) if (t > 0 && t < 1) ts.push(t);
    }
    for (const t of ts) {
      const p = lerp(p0, p1, t), r = norm(sub(p, m));
      if (r < d0 - 1e-9 || r > zone + 1e-9) continue;
      const dist = nearest(y, p).d;
      if (dist >= r * sinMin - 1e-9) continue;
      const deg = Math.asin(Math.min(1, dist / r)) * 180 / Math.PI;
      if (worst === null || deg < worst) worst = deg;
    }
  }
  return worst;
}
/** Definition 4: the smallest angle, in degrees, between a leaving direction of one member and a leaving direction of the other (by atan2, so it holds near 0 and 180 degrees); null when either has none. */
export function pairAngle_deg(u: Point3[], v: Point3[]): number | null {
  let best: number | null = null;
  for (const p of u) for (const q of v) {
    const c = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], angle = Math.atan2(norm(c as Point3), p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) * 180 / Math.PI;
    if (best === null || angle < best) best = angle;
  }
  return best;
}
/**
 * Definition 5: the exempt radius of a pair at a joint, d0 = ra + rb: d0 / (2 sin(theta / 2)) + NODE_TOL_M from NODE_MIN_ANGLE_DEG up to NODE_ANGLE_DEG, and d0 + NODE_TOL_M elsewhere (a pair under the
 * minimum gets no wider zone, and a pair with no angle, null, is counted at d0 + NODE_TOL_M). The minimum is met to ANGLE_EPS_DEG, as the judge meets it (fix23, review s17 finding 5).
 */
export function pairZone_m(d0: number, angle_deg: number | null): number {
  return angle_deg !== null && angle_deg >= NODE_MIN_ANGLE_DEG - ANGLE_EPS_DEG && angle_deg < NODE_ANGLE_DEG ? d0 / (2 * Math.sin(angle_deg * Math.PI / 360)) + NODE_TOL_M : d0 + NODE_TOL_M;
}

/**
 * The pairs of a connection's members that pass through its point, each with its angle and zone, read where the two members meet (`meeting`: each member's directions from its own point, d0 = ra + rb), which is
 * where the judge reads them (fs-fix25; fs-judge27), not at the connection's point, which may stand up to NODE_TOL_M off each member. A pair in which a member has no leaving direction (it ends within d0 of
 * the point) has a null angle and the zone d0 + NODE_TOL_M, as the judge counts it in the record's largest zone; a member that does not pass through the point is left out (review s17 finding 5).
 * `broken` marks a pair that the judge would not grant its zone: it is under NODE_ANGLE_DEG and from NODE_MIN_ANGLE_DEG up, and a member comes within NODE_MIN_ANGLE_DEG of its partner inside the zone (`zoneBreak_deg`).
 */
export function jointPairs(connection: Pick<Connection, 'members' | 'at'>, byId: Map<string, { path: Point3[]; radius_m: number }>): Pair[] {
  const out: Pair[] = [], ids = connection.members.filter(id => byId.has(id) && passes(byId.get(id)!.path, connection.at));
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = byId.get(ids[i]!)!, b = byId.get(ids[j]!)!, d0 = a.radius_m + b.radius_m, meet = meeting(a.path, b.path, connection.at);
    const angle = pairAngle_deg(leaving(a.path, meet.pa, d0), leaving(b.path, meet.pb, d0)), zone = pairZone_m(d0, angle);
    const granted = angle !== null && angle >= NODE_MIN_ANGLE_DEG - ANGLE_EPS_DEG && angle < NODE_ANGLE_DEG;
    out.push({ a: ids[i]!, b: ids[j]!, angle_deg: angle, zone_m: zone, broken: granted && zoneBreak_deg(a.path, b.path, meet.m, d0, zone) !== null });
  }
  return out;
}
/** How far the judge lets a record lie from its own reading (thresholds `frame.node_angle_tol_deg` and `frame.node_zone_tol_m`, placeholders there; the record's own rounding is the zone's). */
export const NODE_ANGLE_TOL_DEG = 1, NODE_ZONE_TOL_M = 0.001;
const readRecord = (pairs: Pair[]): { angle_deg: number; zone_m: number } | null => {
  const angles = pairs.map(p => p.angle_deg).filter((x): x is number => x !== null);
  if (!angles.some(x => x < NODE_ANGLE_DEG)) return null;
  return { angle_deg: Math.round(Math.min(...angles) * 10) / 10, zone_m: Math.ceil(Math.max(...pairs.map(p => p.zone_m)) * 1000 - 1e-9) / 1000 };
};
/**
 * The record of a connection: its smallest pair angle (to 0.1 degree) and its largest pair zone (rounded up to the millimetre, a pair with no angle counted at d0 + NODE_TOL_M), or null when no pair is under NODE_ANGLE_DEG.
 * A pair whose zone the judge would break (`broken`) is not recorded: the record is read from the pairs that hold, and written only when the judge would still read it as true of the whole connection (its angle within
 * NODE_ANGLE_TOL_DEG of the smallest pair angle of all, its zone not under the largest pair zone of all less NODE_ZONE_TOL_M), otherwise the connection carries none.
 */
export function nodeRecord(pairs: Pair[]): { angle_deg: number; zone_m: number } | null {
  if (!pairs.some(p => p.broken)) return readRecord(pairs);
  const kept = readRecord(pairs.filter(p => !p.broken)), all = readRecord(pairs);
  if (!kept || !all) return null;
  const smallest = Math.min(...pairs.map(p => p.angle_deg).filter((x): x is number => x !== null)), largest = Math.max(...pairs.map(p => p.zone_m));
  return Math.abs(kept.angle_deg - smallest) <= NODE_ANGLE_TOL_DEG && smallest <= NODE_ANGLE_DEG + NODE_ANGLE_TOL_DEG && kept.zone_m >= largest - NODE_ZONE_TOL_M ? kept : null;
}

/** The chords an arc member is read as: the judge reads every arc as this many equal chords (its 96-chord sampling is within 0.0023 degrees of the exact circle at a leaving direction), and so does the record. */
export const ARC_CHORDS = 96;
/** The curve of a member as a polyline (definitions of wave 2 plan, section 2): a spline is its `path`, a straight member its two ends, an arc ARC_CHORDS equal chords of its own circle, from its start through its mid point to its end. */
export function pathOf(m: Member): Point3[] {
  if (m.shape === 'spline') return m.path;
  if (m.shape !== 'arc') return [m.start, m.end];
  const a = sub(m.start, m.end), b = sub(m.mid, m.end), dd = (p: Point3, q: Point3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const cr = (p: Point3, q: Point3): Point3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const axb = cr(a, b), d2 = dd(axb, axb);
  if (d2 < 1e-18) return [m.start, m.end];
  const num = cr(sub(b.map(x => x * dd(a, a)) as Point3, a.map(x => x * dd(b, b)) as Point3), axb);
  const centre: Point3 = [m.end[0] + num[0] / (2 * d2), m.end[1] + num[1] / (2 * d2), m.end[2] + num[2] / (2 * d2)];
  const r = norm(sub(m.start, centre)), u = sub(m.start, centre).map(x => x / r) as Point3;
  const normal = cr(sub(m.mid, m.start), sub(m.end, m.start)), nn = norm(normal), v = cr(normal.map(x => x / nn) as Point3, u);
  const e = sub(m.end, centre);
  let sweep = Math.atan2(dd(e, v), dd(e, u)); if (sweep < 0) sweep += 2 * Math.PI;
  return Array.from({ length: ARC_CHORDS + 1 }, (_, i) => {
    const t = sweep * i / ARC_CHORDS, c = Math.cos(t) * r, s = Math.sin(t) * r;
    return [centre[0] + u[0] * c + v[0] * s, centre[1] + u[1] * c + v[1] * s, centre[2] + u[2] * c + v[2] * s] as Point3;
  });
}

/**
 * Attaches `node` to every connection of a frame that has an acute pair and returns the line of the frame notes (empty when there is none): the count, the smallest angle and the largest zone.
 * Every member kind is read (a spline, a straight member, an arc), so a patch, a form-found net, an extrusion or a revolve records the joints a cage does. `label` opens the note line ("Cage" on a cage).
 */
export function recordNodes(members: Member[], connections: Connection[], sections: Map<string, Dimensions>, label = 'Cage'): string[] {
  const byId = new Map<string, { path: Point3[]; radius_m: number }>();
  for (const m of members) {
    const s = sections.get(m.section);
    if (s) byId.set(m.id, { path: pathOf(m), radius_m: sectionRadius_m(s) });
  }
  let count = 0, smallest = Infinity, largest = 0;
  for (const c of connections) {
    const record = nodeRecord(jointPairs(c, byId));
    if (!record) continue;
    c.node = record; count++; smallest = Math.min(smallest, record.angle_deg); largest = Math.max(largest, record.zone_m);
  }
  if (!count) return [];
  return [`${label} nodes: ${count} connection${count > 1 ? 's' : ''} where members meet at under ${NODE_ANGLE_DEG} degrees, the smallest ${smallest} degrees and the largest zone ${largest.toFixed(3)} m; ` +
    'each carries a `node` record in connections, members run whole to the point and are coped there, and the detail is for an engineer.'];
}
