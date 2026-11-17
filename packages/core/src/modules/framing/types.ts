import type { CageDeps, CageOptions } from './cage.ts';
import type { Connection, CurveProfile, Member, Point2, Point3, Profile } from '../../model.ts';

export type Surface =
  | { kind: 'extrude'; profile: CurveProfile; length_m: number }
  | { kind: 'revolve'; profile: CurveProfile; sweep_deg: number }
  | { kind: 'patch'; control: (Point3 | [number, number, number, number])[][] };
export type Rules = { rib_section: string; rib_spacing_m: number; purlin_section: string; purlin_spacing_m: number;
  supports?: 'perimeter' | 'low' };
export type Crown = { u: number; radius_m: number; z_m: number; sweep_deg: number };
export type Layout = { u_start: number; u_end: number; crowns: Crown[];
  /** A cage: the cells of each face along its s and t, in face order (modules/framing/cage.ts). */
  cage_cells?: [number, number][]; u_stations?: number[]; v_stations?: number[]; v_bays?: number;
  u_bays?: number; segment_bays?: number[] };
export type Options = { cage?: CageOptions; stock_length_m?: number; crown_radius_m?: number; surface_tolerance_m?: number; usable_sheet_width_m?: number; profile?: Profile;
  /** Refuse rafters that overlap at the smallest ring. Set only once the ring radius is final (a sheet is chosen). */
  check_crowding?: boolean };
export type Frame = {
  rules: { rib_spacing_m: number; purlin_spacing_m: number };
  members: Member[];
  supports: { at: Point3 }[];
  connections: Connection[];
  counts: { ribs: number; rafters: number; purlin_lines: number };
  notes: string[];
  layout: Layout;
};
type Ends = { a: Point2; b: Point2; length_m: number };
export type Segment = (Ends & { type: 'line' }) | (Ends & {
  type: 'arc'; centre: Point2; radius_m: number; start_rad: number; sweep_rad: number;
});
// Dependency contracts are structural; no imports from another module or the registry.
export type CatalogApi = { sections(): { name: string; mass_kg_m: number; b_mm?: number; od_mm?: number; d_mm?: number; bf_mm?: number }[];
  sheets(): { width_m: number }[]; limit(path: string, profile?: Profile): number };
export type ProfilesApi = { get(id: string): Profile };
export type CurveApi = { segmentsOf(profile: CurveProfile): Segment[]; lengthOf(profile: CurveProfile): number;
  equalCuts(points: number[][], count: number): number[] };
export type SurfaceApi = {
  normalise(input: unknown): Surface;
  point(surface: Surface, u: number, v: number): Point3;
  isoLine(surface: Surface, dir: 'u' | 'v', t: number, samples: number): Point3[];
};
export type Dependencies = { catalog: CatalogApi; curve: CurveApi; surface: SurfaceApi; profiles: ProfilesApi; cage: CageDeps };
export type Piece = { lo: number; hi: number; shape: 'straight' | 'arc' };
