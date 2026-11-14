import type { Grid } from './types.ts';
import { len, sub, gridFit, isSquare } from './linalg.ts';
import { GREEDY } from './limits.ts';

export type Cand = { id: string; grid: Grid };
const byId = (a: Cand, b: Cand) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/**
 * Sorted corner diagonals and border chords. A rigid motion keeps distances, so two points each moved within tol change their distance
 * by at most 2 tol; every orientation maps diagonals to diagonals and chords to chords. If the sorted lists differ by more than 2 tol
 * anywhere no placement is within tol and gridFit need not be asked.
 */
export function chordSignature(g: Grid): number[] {
  const n = g.length - 1, c = [g[0]![0]!, g[n]![0]!, g[n]![n]!, g[0]![n]!], d = (a: number, b: number) => len(sub(c[a]!, c[b]!));
  return [[d(0, 2), d(1, 3)].sort((a, b) => a - b), [d(0, 1), d(1, 2), d(2, 3), d(3, 0)].sort((a, b) => a - b)].flat();
}
const mayFit = (a: number[], b: number[], tol: number) => a.every((x, k) => Math.abs(x - b[k]!) <= 2 * tol);
/**
 * Greedy weighted set cover. Candidate i covers panel j when the best rigid placement of i's grid on j's grid by corresponding points
 * (best of the eight orientations) leaves every point within tol. Repeatedly the candidate with the least (mould_cost + n panel_cost) / n,
 * n its newly covered panels, ties to the first panel id in string order, takes every uncovered panel it covers. Deterministic.
 */
export function greedyCover(panels: Cand[], tol: number): { id: string; panels: string[] }[] {
  const list = panels.filter(p => isSquare(p.grid)).sort(byId), sig = list.map(p => chordSignature(p.grid));
  const cover = list.map((a, i) => list.filter((b, j) => b === a || (mayFit(sig[i]!, sig[j]!, tol) && gridFit(a.grid, b.grid).max <= tol)).map(b => b.id));
  const open = new Set(list.map(p => p.id)), picks: { id: string; panels: string[] }[] = [];
  while (open.size) {
    let best: { cost: number; id: string; panels: string[] } | null = null;
    list.forEach((p, i) => {
      const fresh = cover[i]!.filter(id => open.has(id)), n = fresh.length;
      if (!n) return;
      const cost = (GREEDY.mould_cost + n * GREEDY.panel_cost) / n;
      if (!best || cost < best.cost) best = { cost, id: p.id, panels: fresh };
    });
    for (const id of best!.panels) open.delete(id);
    picks.push({ id: best!.id, panels: best!.panels });
  }
  return picks;
}
