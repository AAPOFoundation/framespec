import type { Built, Cage, CageSurface } from './types.ts';
import { build } from './build.ts';
import type { Surface } from './surface.ts';
import { createSurface } from './surface.ts';
import { measure, principal, shortForm } from './measure.ts';
import { vertexInfo } from './mesh.ts';
import type { Measurements } from './measure.ts';

type Held = { built: Built; surface: Surface; measured?: Measurements };
const held = new Map<string, Held>();
const fail = (key: string, what: string, fix: string): never => { throw new Error(`surface.${key}: ${what}; ${fix}`); };
/** The cage and its evaluator for a surface's inputs, kept for the last few distinct inputs (bounded; nothing is written anywhere). */
function open(input: unknown): Held {
  const { cage: _recorded, ...inputs } = (input ?? {}) as Record<string, unknown>, key = JSON.stringify(inputs);
  let hit = held.get(key);
  if (!hit) {
    const built = build(inputs);
    hit = { built, surface: createSurface(built.cage) };
    if (held.size >= 16) held.delete(held.keys().next().value!);
    held.set(key, hit);
  }
  return hit;
}
const at2 = (at: unknown): [number, number] => {
  if (!Array.isArray(at) || at.length !== 2 || !at.every(x => typeof x === 'number' && x >= 0 && x <= 1)) return fail('at', 'a face position is [s, t] with each in 0 to 1', 'give [s, t] in the face parameters');
  return at as [number, number];
};
const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** The cage of a surface's inputs: vertices, faces and creased edges (contract section 2). */
const cage = (input: unknown): Cage => structuredClone(open(input).built.cage);
const full = (input: unknown): Measurements => { const h = open(input); return (h.measured ??= measure(h.surface, h.built)); };
/**
 * What a cage's frame costs the judge's member-on-skin row (fs-fix19). The row finds each sample point of each member by a closest-point search that, near an irregular
 * vertex whose cage edges differ in length, does not settle: it runs to its iteration cap (about 5,500 evaluations a point against 120 elsewhere), and each evaluation in a
 * sub-face at the vertex refines the neighbourhood afresh. A vertex whose edges are all one length settles at once (a 6 x 4 x 2 box with equal edges takes 0.9 s, the 6 x 4 x 3
 * box with the same members 27 s), as do regular faces (3 ms a point). The points are those of the paths the judge samples: a spline's own path points, five on a straight member.
 * `face` counts members on a face that holds such a vertex, `edge_open` members along a cage edge that ends at one on an opening, `edge_closed` those ending at one inside the
 * skin (a corner of a closed box costs next to nothing along its edges), `regular` everything else.
 */
export type Members = { id?: string; face?: string; edge?: number[]; path?: unknown[] }[];
function workOf(input: unknown, members: Members) {
  const h = open(input), { adj, mesh } = h.surface, cage = h.built.cage, uneven = new Map<number, boolean>();
  adj.vf.forEach((entries, v) => {
    if (!entries.length) return;
    const info = vertexInfo(mesh, adj, v); if (info.cls !== 'irregular') return;
    const lengths = info.edges.map(e => Math.hypot(...cage.vertices[v]!.map((x, i) => x - cage.vertices[e.w]![i]!) as [number, number, number]));
    if (Math.max(...lengths) - Math.min(...lengths) > 1e-9 * Math.max(...lengths)) uneven.set(v, info.boundary);
  });
  const hot = cage.faces.map(f => f.v.filter(v => uneven.has(v)).length), out = { points: 0, face: 0, face2: 0, edge_open: 0, edge_closed: 0, regular: 0, members: members.length, sharp: cage.sharp.length };
  for (const m of members) {
    const n = m.path && m.path.length > 2 ? m.path.length : 5; out.points += n;
    if (m.face !== undefined) { const corners = hot[h.surface.faceIndex(m.face)]!; out[corners > 1 ? 'face2' : corners ? 'face' : 'regular'] += n; continue; }
    const ends = (m.edge ?? []).filter(v => uneven.has(v));
    if (ends.some(v => uneven.get(v))) out.edge_open += n; else if (ends.length) out.edge_closed += n; else out.regular += n;
  }
  return out;
}
/**
 * The size of the limit body beside the input that asked for it (fs-fix21, review s16 finding 4: torus_m [3, 1] asked for an 8 x 2 m ring and built 6.6 x 1.33 m). A box's limit body fills its box_m (its
 * corners are not smoothed away); a torus's is smaller than the cage torus_m draws, by factors that follow its divisions: its tube thickness is 2r times 0.47, 0.67, 0.77, 0.90 and 0.96 at 3, 4, 5, 8 and 12 tube
 * divisions, its outer diameter 2(R + r) times 0.81 to 0.83 at [8, 4]. The body is the bounding box of the measured limit surface (the openings included).
 */
function bodyOf(surface: unknown, m: Measurements, note = false): Record<string, unknown> {
  const s = (surface ?? {}) as { box_m?: number[]; torus_m?: number[] }, [lo, hi] = m.bounds_m as [number[], number[]], size = [0, 1, 2].map(i => Math.round((hi[i]! - lo[i]!) * 1000) / 1000);
  if (s.torus_m) {
    const [R, r] = s.torus_m as [number, number], round = (x: number) => Math.round(x * 1000) / 1000, outer = Math.max(size[0]!, size[1]!);
    return { asked: { torus_m: s.torus_m }, limit_body_m: size, outer_diameter_m: outer, tube_thickness_m: size[2],
      limit_over_cage: { outer_diameter: round(outer / (2 * (R + r))), tube_thickness: round(size[2]! / (2 * r)) },
      ...(note ? { note: 'torus_m draws the control cage and the limit ring is smaller by limit_over_cage: for an outer diameter D and thickness T take ' +
        'r = T / (2 x tube_thickness), then R = D / (2 x outer_diameter) - r, and read the body again' } : {}) };
  }
  return { asked: { box_m: s.box_m }, limit_body_m: size, ...(note ? { note: 'a box limit body fills box_m' } : {}) };
}
const STATUS = 'cage only; not yet scored as a building: run frame_set, then panels_set';
export const api = { build: (input: unknown) => { const h = open(input); return { cage: structuredClone(h.built.cage), measurements: structuredClone(full(input)) }; },
  // A sampling pass holds one surface and face; resolve their inputs once.
  facePoint: (input: unknown, face: string) => {
    const S = open(input).surface, f = S.faceIndex(face);
    return (s: number, t: number) => S.point(f, ...at2([s, t]));
  },
  cage, work: workOf, measure: (input: unknown) => structuredClone(full(input)), short: (m: Measurements) => shortForm(m),
  /**
   * What a cage design adds to a tool result: its status line while it has neither frame nor panels (state() gives it otherwise), its measurements, in full on design_new and the summary of
   * design_describe, short elsewhere, and `body`, the limit body's size beside the input.
   */
  view: (doc: { measurements?: Measurements; frame?: { members: unknown[] }; panels?: { items: unknown[] }; surface?: unknown }, fullForm: boolean) =>
    ({ ...(doc.frame?.members.length || doc.panels?.items.length ? {} : { status: STATUS }), measurements: fullForm ? doc.measurements : shortForm(doc.measurements!), body: bodyOf(doc.surface, doc.measurements!, fullForm) }),
  /** The limit body's size beside the input (`body` of every cage reply). */
  body: (doc: { measurements?: Measurements; surface?: unknown }) => bodyOf(doc.surface, doc.measurements!),
  /** The inputs of a cage surface, without the cage itself. */
  inputs: (surface: Record<string, unknown>) => { const { cage: _cage, ...inputs } = surface; return inputs; } };

const where = (i: { surface: unknown; face: string; at: unknown }) => { const h = open(i.surface); return { S: h.surface, f: h.surface.faceIndex(i.face), at: at2(i.at) }; };
export const probes = {
  'cage.build': ({ surface }: { surface: CageSurface }) => cage(surface),
  'cage.point': (i: { surface: unknown; face: string; at: unknown }) => { const { S, f, at } = where(i); return S.point(f, ...at); },
  'cage.normal': (i: { surface: unknown; face: string; at: unknown }) => { const { S, f, at } = where(i); return S.normal(f, ...at); },
  'cage.curvature': (i: { surface: unknown; face: string; at: unknown }) => {
    const { S, f, at } = where(i), e = S.jet(f, ...at);
    if (e.corner) return { flag: 'irregular', vertex: e.corner.vertex, edges: e.corner.edges };
    const { gauss_per_m2, k1_per_m, k2_per_m } = principal(e); return { gauss_per_m2, k1_per_m, k2_per_m };
  },
  'cage.vertex': (i: { surface: unknown; vertex: number }) => {
    const v = open(i.surface).surface.vertex(i.vertex);
    return { p: v.p, n: v.n, class: v.info.cls, edges: v.info.n };
  },
  'cage.measure': ({ surface }: { surface: unknown }) => structuredClone(full(surface)),
};
export default { id: 'cage', kind: 'surface-generator', version: 1, api, probes };
