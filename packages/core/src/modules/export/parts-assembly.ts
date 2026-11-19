import type { DesignDoc, Point3 } from '../../model.ts';
import { distanceToPath } from './parts-geometry.ts';

export type AssemblyPart = { id: string; kind: 'member' | 'panel'; assembly: { step: number; predecessors: string[] } };
export const touch_m = 0.001;
type Graph = Map<string, Set<string>>;
const link = (graph: Graph, a: string, b: string) => { graph.get(a)?.add(b); graph.get(b)?.add(a); };

/** Joints join member pieces. Nominal panel boundaries join at shared sampled vertices, including across cage faces. */
export function assembly<T extends AssemblyPart>(doc: DesignDoc, parts: T[], paths: Map<string, Point3[]>): { parts: T[]; disconnected_starts: string[] } {
  const members = parts.filter(p => p.kind === 'member'), panels = parts.filter(p => p.kind === 'panel');
  const graph: Graph = new Map(parts.map(p => [p.id, new Set<string>()]));
  for (const c of doc.connections) for (const a of c.members) for (const b of c.members) if (a !== b) link(graph, a, b);
  // A spatial index avoids comparing every panel with every other panel.
  const vertices = new Map<string, { id: string; p: Point3 }[]>();
  for (const panel of panels) for (const p of paths.get(panel.id)!) {
    const cell = p.map(v => Math.floor(v / touch_m));
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      const key = [cell[0]! + x, cell[1]! + y, cell[2]! + z].join(',');
      for (const other of vertices.get(key) ?? []) if (other.id !== panel.id && Math.hypot(...p.map((v, k) => v - other.p[k]!)) <= touch_m)
        link(graph, panel.id, other.id);
    }
    const key = cell.join(',');
    if (!vertices.has(key)) vertices.set(key, []);
    vertices.get(key)!.push({ id: panel.id, p });
  }
  const placed = new Set<string>(), ordered: T[] = [], disconnected_starts: string[] = [];
  for (const group of [members, panels]) {
    const remaining = new Map(group.map(p => [p.id, p])), inGroup = new Set<string>();
    while (remaining.size) {
      const candidates = [...remaining.values()];
      const part = candidates.find(p => [...graph.get(p.id)!].some(id => inGroup.has(id))) ?? candidates[0]!;
      const predecessors = [...graph.get(part.id)!].filter(id => placed.has(id)).sort();
      if (part.kind === 'panel') {
        const boundary = paths.get(part.id)!;
        const support = members.find(m => boundary.some(p => distanceToPath(p, paths.get(m.id)!) <= touch_m));
        if (support) predecessors.push(support.id);
      }
      if (ordered.length && !predecessors.length) disconnected_starts.push(part.id);
      part.assembly = { step: ordered.length + 1, predecessors: [...new Set(predecessors)].sort() };
      ordered.push(part); placed.add(part.id); inGroup.add(part.id); remaining.delete(part.id);
    }
  }
  return { parts: ordered, disconnected_starts };
}
