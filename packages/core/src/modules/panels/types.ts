import type { CageDeps } from './cage.ts';
import type { CurveProfile, Point2, Point3, Profile, Surface as ModelSurface } from '../../model.ts';

export type { Point3, Profile };
export type Surface = Exclude<ModelSurface, { kind: 'patch' }> | { kind: 'cage' } | {
  kind: 'patch'; control: (Point3 | [number, number, number, number])[][];
};
export type Rules = { sheet: string; max_width_m?: number; max_length_m?: number; joint_m?: number };
export type Bays = { rib_spacing_m: number; purlin_spacing_m: number; u_stations?: number[]; v_stations?: number[]; u_bays?: number;
  v_bays?: number; segment_bays?: number[]; u_start?: number; u_end?: number;
  crowns?: { u: number; radius_m: number; z_m: number; sweep_deg: number }[]; /** A cage: the cells of each face along its s and t, in face order (the frame's layout). */ cage_cells?: [number, number][] } | null;
export type UV = [number, number, number, number];
export type Corners = [Point3, Point3, Point3, Point3];
export type Sector = { inner_radius_m: number; outer_radius_m: number; angle_deg: number };
export type Pattern = { width_m: number; length_m: number; area_m2: number; sector?: Sector };
export type Piece = { developed: { width_m: number; length_m: number }; area_m2: number; /** A cage panel: the face it lies on. */ face?: string } & (
  | { kind: 'flat'; corners: Corners; uv?: UV; disc?: { radius_m: number; centre: Point3; sweep_deg: number } }
  | { kind: 'cylinder'; corners: Corners; radius_m: number; arc_mid?: Point3; uv?: UV }
  | { kind: 'cone'; corners: Corners; sector?: Sector; uv?: UV }
  | { kind: 'double'; grid: Point3[][]; uv: UV }
);
export type Panel = Piece & { id: string; type: string };
export type Schedule = { sheet: string; joint_m: number; items: Panel[]; minimum_size?: { value: number; source: string; verified: boolean; unit: 'm' } };
type Ends = { a: Point2; b: Point2; length_m: number };
export type Segment = Ends & ({ type: 'line' } | {
  type: 'arc'; centre: Point2; radius_m: number; start_rad: number; sweep_rad: number;
});
// Structural contracts only; all implementations arrive through init(get).
export type CurveApi = { segmentsOf(p: CurveProfile): Segment[]; lengthOf(p: CurveProfile): number;
  equalCuts(points: number[][], count: number): number[] };
export type Sag = (args: { radius_m: number; angle_deg: number; strips: number }) => number;
export type SurfaceApi = {
  normalise(input: unknown): Surface;
  point(s: Surface, u: number, v: number): Point3;
  normal(s: Surface, u: number, v: number): Point3;
  curvature(s: Surface, u: number, v: number): { class: 'flat' | 'single' | 'double' };
  isoLine(s: Surface, dir: 'u' | 'v', t: number, samples: number): Point3[];
};
export type Sheet = { name: string; width_m: number; length_m: number };
export type CatalogApi = { sheet(name: string): Sheet | undefined; sheets(): Sheet[]; limit(path: string, p: Profile): number };
export type Dependencies = { catalog: CatalogApi; curve: CurveApi; surface: SurfaceApi; sag: Sag; cage: CageDeps };
export type Fit = { width_m: number; length_m: number; joint_m: number; remaining?: number; joint_given?: boolean };
