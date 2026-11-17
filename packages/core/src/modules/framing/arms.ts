import type { Point3 } from '../../model.ts';

/**
 * Ribs that meet at a cage vertex (fs-fix20, review s15 finding 4). The cage edges that end at one vertex leave it at the angles the limit surface gives them, and at an irregular vertex
 * on an opening two of them can leave at about 40 degrees (the side-opening 8 x 5 x 3 box: ribs E20-21 and E21-35 at 41 degrees, overlapping by 13 mm just outside the joint). Two tubes that
 * leave a node at an angle theta are clear of each other only beyond about their widths over sin theta, which at 41 degrees is further from the node than the joint's own sphere
 * (the judge exempts the sphere of radius ra + rb + node_tol about a joint, and only for members the joint lists), so the rib that would clash is stopped at the distance where it clears:
 * its end is a point of the limit surface, the cell between the vertex and the trim is not framed, and the vertex joint lists the ribs that still reach it. The rib kept whole is a boundary
 * edge when the vertex lies on an opening (the loop of an opening stays unbroken), and otherwise the first by edge number; a rib is trimmed only where it clashes with one kept, so a cage
 * whose corners are clear (a box with its bottom removed, a closed box, a torus) has no rib trimmed. Clearance is measured as the judge measures it (widthAcross), on the arms' paths sampled
 * densely near the vertex, with the sphere and the margin set a few millimetres to the safe side. */
const NODE_TOL_M = 0.01;   // judge/thresholds.json frame.node_tol_m: members within it of a joint's point belong to the joint
const TRIM_MARGIN_M = 0.002, SPHERE_SLACK_M = 0.005, ARM_SAMPLES = 64;
/** What trimArms reads of a cage's topology (cage.ts `topology`): its edges with their end vertices and the faces that hold them, and the class of an edge. */
export type Edge = { a: number; b: number; on: { f: number; k: number }[] };
export type Topology = { edges: Map<number, Edge>; classOf(key: number): number };
type Arm = { key: number; edge: Edge; at: 'a' | 'b'; boundary: boolean; x: number[]; p: Point3[]; first: number; limit: number };
const sub3 = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a: Point3, b: Point3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Closest points of two segments (Ericson, Real-Time Collision Detection 5.1.9): the parameters on each and the points. */
function segmentGap(p1: Point3, q1: Point3, p2: Point3, q2: Point3): { d: number; a: Point3; b: Point3 } {
  const d1 = sub3(q1, p1), d2 = sub3(q2, p2), r = sub3(p1, p2), a = dot3(d1, d1), e = dot3(d2, d2), f = dot3(d2, r), c = dot3(d1, r), b = dot3(d1, d2), det = a * e - b * b;
  let s = det > 1e-18 ? Math.min(1, Math.max(0, (b * f - c * e) / det)) : 0, t = e > 1e-18 ? (b * s + f) / e : 0;
  if (t < 0) { t = 0; s = a > 1e-18 ? Math.min(1, Math.max(0, -c / a)) : 0; } else if (t > 1) { t = 1; s = a > 1e-18 ? Math.min(1, Math.max(0, (b - c) / a)) : 0; }
  const pa: Point3 = [p1[0] + d1[0] * s, p1[1] + d1[1] * s, p1[2] + d1[2] * s], pb: Point3 = [p2[0] + d2[0] * t, p2[1] + d2[1] * t, p2[2] + d2[2] * t];
  return { d: Math.hypot(...sub3(pa, pb)), a: pa, b: pb };
}
const unit3 = (a: Point3): Point3 | null => { const n = Math.hypot(...a); return n > 1e-12 ? [a[0] / n, a[1] / n, a[2] / n] : null; };
/**
 * The width of a rib across the line to its neighbour: r sqrt(1 - (n . t)^2) for the section's circumscribed radius r, the unit direction n to the neighbour and the rib's tangent t. This is the
 * judge's own width for a round tube (member-clearance), and for any other section an upper bound of its oriented width (|n . depth| d + |n . across| b) / 2, which Cauchy-Schwarz keeps under
 * r sqrt(1 - (n . t)^2); a rectangular or square section may therefore be stopped a little short of where the judge's own reading would have let it run.
 */
const widthAcross = (r: number, n: Point3, t: Point3): number => { const u = unit3(t); return u ? r * Math.sqrt(Math.max(0, 1 - dot3(n, u) ** 2)) : r; };
/** Whether two arms, each from its `first` sample on, come within the clearance of their tubes. Untrimmed arms are exempt inside the joint's sphere, as the judge exempts them. */
function armsClash(a: Arm, b: Arm, vertex: Point3, r: number): boolean {
  const sphere = 2 * r + NODE_TOL_M - SPHERE_SLACK_M, joint = a.first === 0 && b.first === 0;
  for (let i = a.first; i + 1 < a.p.length; i++) for (let j = b.first; j + 1 < b.p.length; j++) {
    const ma: Point3 = [0, 1, 2].map(k => (a.p[i]![k]! + a.p[i + 1]![k]!) / 2) as Point3, mb: Point3 = [0, 1, 2].map(k => (b.p[j]![k]! + b.p[j + 1]![k]!) / 2) as Point3;
    if (joint && Math.hypot(...sub3(ma, vertex)) < sphere && Math.hypot(...sub3(mb, vertex)) < sphere) continue;
    // Segments whose midpoints are further apart than the tubes and the segments' own lengths cannot clash (skipped before their closest points are found).
    if (Math.hypot(...sub3(ma, mb)) > 2 * r + Math.hypot(...sub3(a.p[i + 1]!, a.p[i]!)) + Math.hypot(...sub3(b.p[j + 1]!, b.p[j]!))) continue;
    const gap = segmentGap(a.p[i]!, a.p[i + 1]!, b.p[j]!, b.p[j + 1]!);
    if (gap.d >= 2 * r) continue;
    let need = 2 * r;
    const n = gap.d > 1e-12 ? sub3(gap.a, gap.b).map(x => x / gap.d) as Point3 : undefined;
    if (n) need = widthAcross(r, n, sub3(a.p[i + 1]!, a.p[i]!)) + widthAcross(r, n, sub3(b.p[j + 1]!, b.p[j]!));
    if (gap.d < need + TRIM_MARGIN_M) return true;
  }
  return false;
}
/** The ribs to stop short of a vertex: for each cage edge, how far from its lower and from its higher vertex it starts (`a`) and ends (`b`) as a parameter x along the edge, and the limit-surface point there. */
export type Trims = Map<number, { a?: { x: number; p: Point3 }; b?: { x: number; p: Point3 } }>;
export function trimArms(topo: Topology, classes: { n: number }[], point: (edge: Edge, x: number) => Point3, r: number): { trims: Trims; ends: number; longest_m: number; unresolved: number } {
  const at = new Map<number, number[]>(), trims: Trims = new Map();
  for (const [key, edge] of [...topo.edges].sort((x, y) => x[0] - y[0])) for (const v of [edge.a, edge.b]) at.set(v, [...(at.get(v) ?? []), key]);
  let ends = 0, longest_m = 0, unresolved = 0;
  for (const [vertex, keys] of [...at].sort((x, y) => x[0] - y[0])) {
    if (keys.length < 2) continue;
    const arms: Arm[] = keys.map(key => {
      const edge = topo.edges.get(key)!, n = classes[topo.classOf(key)]!.n, X = Math.min(1, 1.5 / n), from = edge.a === vertex ? 'a' as const : 'b' as const;
      const x = Array.from({ length: ARM_SAMPLES + 1 }, (_, k) => (from === 'a' ? (k / ARM_SAMPLES) ** 2 * X : 1 - (k / ARM_SAMPLES) ** 2 * X));   // dense near the vertex, where the clearance is decided
      return { key, edge, at: from, boundary: edge.on.length === 1, x, p: x.map(q => point(edge, q)), first: 0, limit: Math.floor(Math.sqrt(0.75 / n / X) * ARM_SAMPLES) };
    }).sort((p, q) => Number(q.boundary) - Number(p.boundary) || p.key - q.key);
    const origin = arms[0]!.p[0]!;
    arms.forEach((arm, i) => {
      // An interior rib is trimmed when it clashes with a rib already settled or one still to come (so the first of two clashing ribs is trimmed and the second then clears it).
      const others = arms.filter((_, j) => j !== i), clashing = () => others.some(other => armsClash(arm, other, origin, r));
      if (arm.boundary || !clashing()) return;
      let first = 1;
      while (first <= arm.limit && (arm.first = first, clashing())) first++;
      if (first > arm.limit) { arm.first = 0; unresolved++; return; }
      ends++; longest_m = Math.max(longest_m, Math.hypot(...sub3(arm.p[first]!, origin)));
      trims.set(arm.key, { ...trims.get(arm.key), [arm.at]: { x: arm.x[first]!, p: arm.p[first]! } });
    });
  }
  return { trims, ends, longest_m, unresolved };
}

