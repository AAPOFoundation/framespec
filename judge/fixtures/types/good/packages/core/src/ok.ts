import type { Stats } from 'node:fs';
export type Point = [number, number, number];
export interface Row { name: string; length_m: number; note?: string }
export function longest(rows: Row[], floor: number = 0): Row | undefined {
  return rows.filter((r): r is Row => r.length_m >= floor).sort((a, b) => b.length_m - a.length_m)[0];
}
export const size = (s: Stats): number => s.size as number;
