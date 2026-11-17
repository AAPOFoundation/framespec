/** The `cage` surface kind (a subdivision cage and its Catmull-Clark limit surface): shared types and the refusal helper. Points are [x, y, z] in m, z up. */
export type Vec3 = [number, number, number];
export type CageFace = { id: string; v: number[] };
/** Quadrilateral faces, counter-clockwise seen from outside; `sharp` lists creased edges only (a < b), boundary edges are sharp by rule. */
export type Cage = { vertices: Vec3[]; faces: CageFace[]; sharp: [number, number][] };
export type CageSurface = { kind: 'cage'; box_m?: Vec3; torus_m?: [number, number]; divisions?: number[]; remove?: string[]; extrude?: unknown; crease?: unknown; cage?: Cage };
/** What a build keeps beside the cage: the face count after the extrusions and before `remove`, for the measurements. */
export type Built = { cage: Cage; before_remove: number; groups: Record<string, string> };

export const LIMITS = { faces: 400, size_m: [0.5, 200], divisions: [1, 12], torus_divisions: [3, 12], torus_radius_m: [0.25, 100], extrude: [1, 16], by_m: 50, scale: 4 } as const;
/** Teaching refusal in the module form `surface.<key>: what; fix`; the tool layer prefixes `design_new.`. */
export const fail = (key: string, what: string, fix: string): never => { throw new Error(`surface.${key}: ${what}; ${fix}`); };

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec3): Vec3 => mul(a, 1 / len(a));
export const mean = (list: Vec3[]): Vec3 => mul(list.reduce((s, p) => add(s, p), [0, 0, 0] as Vec3), 1 / list.length);
/** Angle between two unit vectors by atan2(|a x b|, a . b), which resolves below the arc cosine's 2e-8 rad. */
export const angle = (a: Vec3, b: Vec3) => Math.atan2(len(cross(a, b)), dot(a, b));
