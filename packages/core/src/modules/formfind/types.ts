import type { Point3 } from '../../model.ts';

export type Edge = 'u0' | 'u1' | 'v0' | 'v1';
export type Inputs = {
  kind: 'formfind'; plan: { size_m: [number, number] }; grid: [number, number];
  supports: { edges: Edge[]; corners: ('u0v0' | 'u1v0' | 'u0v1' | 'u1v1')[] };
  q_ratio: [number, number]; edge_q_ratio?: number; rise_m: number; load_kpa: number;
};
export type Branch = [number, number, number];
export type Net = { points: Point3[]; fixed: boolean[]; branches: Branch[]; loads: Point3[];
  q_scale: number; max_equilibrium_residual_kn: number };
export const fail = (field: string, reason: string, remedy: string): never => {
  throw new Error(`surface.${field}: ${reason}; ${remedy}`);
};
