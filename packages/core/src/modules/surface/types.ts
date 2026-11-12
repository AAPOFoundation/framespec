export type Vec3 = [number, number, number];
export type ControlPoint = Vec3 | [number, number, number, number];
export type Profile = {
  start: [number, number];
  segments: { to: [number, number]; radius_m?: number; bulge?: 'left' | 'right' }[];
};
type Ends = { a: [number, number]; b: [number, number]; length_m: number };
export type Seg = (Ends & { type: 'line' }) | (Ends & {
  type: 'arc'; centre: [number, number]; radius_m: number; start_rad: number; sweep_rad: number;
});
/** Structural interface only: the implementation arrives through init(get). */
export type CurveApi = {
  segmentsOf(profile: Profile): Seg[];
  lengthOf(profile: Profile): number;
  pointAt(profile: Profile, s: number): { x: number; z: number; tx: number; tz: number; radius_m: number | null };
  segmental(span_m: number, rise_m: number): Profile;
  threeCentred(span_m: number, rise_m: number, haunch_radius_m: number): Profile;
};
export type Extrude = { kind: 'extrude'; profile: Profile; length_m: number };
export type Revolve = { kind: 'revolve'; profile: Profile; sweep_deg: number };
export type Patch = { kind: 'patch'; control: ControlPoint[][] };
export type Surface = Extrude | Revolve | Patch;
export type CurvatureClass = 'flat' | 'single' | 'double';
export type Curvature = { gauss_per_m2: number; k_max_per_m: number; k1_per_m: number; k2_per_m: number; class: CurvatureClass };
export type Jet = { p: Vec3; du: Vec3; dv: Vec3; duu: Vec3; duv: Vec3; dvv: Vec3 };
export type Summary = {
  kind: Surface['kind']; curvature: CurvatureClass; area_m2: number; min_radius_m: number; bounds_m: [Vec3, Vec3];
  singular_samples: number;
};
