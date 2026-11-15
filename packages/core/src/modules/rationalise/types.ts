import type { Point3 } from '../../model.ts';

export type { Point3 };
export type Grid = Point3[][];
export type Process = 'flat' | 'cold-bent' | 'moulded' | 'robotic';
export type Pose = [[number, number, number, number], [number, number, number, number], [number, number, number, number]];
/** A rigid motion: world = R x + t, R orthonormal with determinant +1. */
export type Rigid = { R: number[][]; t: Point3 };
export type Mould = { id: string; shape: { kind: 'patch'; control: Point3[][] }; tolerance_m: number };
/** The panel fields the planner reads: a double panel carries its 5 x 5 sampled grid and its parameter rectangle; a flat, cylinder or cone piece its corners. */
export type Item = { id: string; kind: string; grid?: Grid; uv?: [number, number, number, number]; corners?: Point3[]; radius_m?: number } & Record<string, unknown>;
export type Unformable = { panel: string; process: Process; figure: string; remedy: string };
export type Report = {
  /** Panels carrying a process, and how many of them are double panels. */
  panels: number; double_panels: number; moulds: number; processes: Partial<Record<Process, number>>;
  worst_fit_mm: number | null; unformable: Unformable[];
};
export type SurfaceApi = { normalise(input: unknown): { kind: string }; point(s: unknown, u: number, v: number): Point3; curvature(s: unknown, u: number, v: number): { gauss_per_m2: number; k_max_per_m: number } };
export type CatalogApi = { limit(path: string, p: unknown): number; sheet(name: string): { thickness_mm?: number } | undefined };
