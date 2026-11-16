import type { Built, Cage, CageSurface } from './types.ts';
import { build } from './build.ts';
import type { Surface } from './surface.ts';
import { createSurface } from './surface.ts';
import { measure, principal, shortForm } from './measure.ts';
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
const STATUS = 'cage only; not yet scored as a building: run frame_set, then panels_set';
export const api = { build: (input: unknown) => { const h = open(input); return { cage: structuredClone(h.built.cage), measurements: structuredClone(full(input)) }; },
  cage, measure: (input: unknown) => structuredClone(full(input)), short: (m: Measurements) => shortForm(m),
  /** What a cage design adds to a tool result: its status line while it has neither frame nor panels (state() gives it otherwise) and its measurements, in full on design_new and the summary of design_describe, short elsewhere. */
  view: (doc: { measurements?: Measurements; frame?: { members: unknown[] }; panels?: { items: unknown[] } }, fullForm: boolean) =>
    ({ ...(doc.frame?.members.length || doc.panels?.items.length ? {} : { status: STATUS }), measurements: fullForm ? doc.measurements : shortForm(doc.measurements!) }),
  /** The inputs of a cage surface, without the cage itself. */
  inputs: (surface: Record<string, unknown>) => { const { cage: _cage, ...inputs } = surface; return inputs; } };

const where = (i: { surface: unknown; face: string; at: unknown }) => { const h = open(i.surface); return { S: h.surface, f: h.surface.faceIndex(i.face), at: at2(i.at) }; };
export const probes = {
  'cage.build': ({ surface }: { surface: CageSurface }) => cage(surface),
  'cage.point': (i: { surface: unknown; face: string; at: unknown }) => { const { S, f, at } = where(i); return S.jet(f, ...at).p; },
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
