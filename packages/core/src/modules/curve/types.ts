/** Profile coordinates are [x, z] in metres; z is up. */
export type Point2 = [number, number];
export type ProfileSegment = { to: Point2; radius_m?: number; bulge?: 'left' | 'right' };
export type Profile = { start: Point2; segments: ProfileSegment[] };
type Ends = { a: Point2; b: Point2; length_m: number };
export type Seg = (Ends & { type: 'line' }) | (Ends & {
  type: 'arc'; centre: Point2; radius_m: number; start_rad: number; sweep_rad: number;
});
export type ProfilePoint = { x: number; z: number; tx: number; tz: number; radius_m: number | null };
