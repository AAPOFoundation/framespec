import { createHash } from 'node:crypto';

export const NOTICE = 'Preliminary design data. Not certified. A licensed structural engineer must verify the structure before fabrication or construction.';
export const JOINT_STIFFNESS_REQUIREMENT = 'Moment-resisting joints are assumed throughout; pinned or bolted joints have not been checked; a licensed structural engineer must confirm the joint design.';

/** Coordinates in metres; Point3 is [x, y, z], with z up. */
export type Point2 = [number, number];
export type Point3 = [number, number, number];
export type ControlPoint = Point3 | [number, number, number, number];
export type ProfileSegment = { to: Point2; radius_m?: number; bulge?: 'left' | 'right' };
export type CurveProfile = { start: Point2; segments: ProfileSegment[] };
export type FormfindInput = {
  kind: 'formfind'; plan: { size_m: [number, number] }; grid: [number, number];
  supports: { edges: ('u0' | 'u1' | 'v0' | 'v1')[]; corners: ('u0v0' | 'u1v0' | 'u0v1' | 'u1v1')[] };
  q_ratio: [number, number]; edge_q_ratio?: number; rise_m: number; load_kpa: number;
};
export type FormfindSurface = FormfindInput & { control: Point3[][]; fit_deviation_m: number;
  q_scale: number; max_equilibrium_residual_kn: number };
export type FormfindMeasurements = {
  plan_size_m: [number, number]; bounds_m: Point3[]; lowest_point_m: Point3; highest_point_m: Point3;
  rise_m: number; min_radius_m: number | null; free_edge_sag_m: Record<string, number>; fit_deviation_m: number;
  singular_samples: number; sampling: string;
};
/** The `cage` surface kind (contract: .agent-work/pkg-fs-mvp/cage-contract.md): the inputs and, beside them, the cage they produce. */
export type CageInput = { kind: 'cage'; box_m?: Point3; torus_m?: Point2; divisions: number[]; remove?: string[] };
export type CageSurface = CageInput & { cage: { vertices: Point3[]; faces: { id: string; v: number[] }[]; sharp: [number, number][] } };
export type CageMeasurements = Record<string, unknown> & { bounds_m: Point3[]; area_m2: number; closed: boolean; openings: number; handles: number };
export type Surface =
  | CageSurface
  | { kind: 'extrude'; length_m: number; profile: CurveProfile }
  | { kind: 'revolve'; sweep_deg: number; profile: CurveProfile }
  | { kind: 'patch'; control: ControlPoint[][] }
  | FormfindSurface;

export type SectionDimensions =
  | { family: 'SHS' | 'RHS'; b_mm: number; d_mm: number; t_mm: number; r_out_mm?: number }
  | { family: 'CHS'; od_mm: number; t_mm: number }
  | { family: 'I'; d_mm: number; bf_mm: number; tf_mm: number; tw_mm: number };
export type Provenance = { source: string; verified: boolean; checked_by?: string; checked_on?: string };
export type LimitDatum = Provenance & { value: number };
export type LimitTree = { [key: string]: LimitTree | LimitDatum };
export type Profile = Provenance & {
  id: string;
  title: string;
  rules: {
    catalogue_only: boolean;
    member_shapes: ('straight' | 'arc' | 'spline')[];
    panel_classes: ('flat' | 'single' | 'double')[];
    printed_nodes: boolean;
  };
  limits: LimitTree;
  weights: Record<string, number>;
  not_critical: string[];
};

export type FrameRules = {
  supports?: 'low' | 'perimeter';
  rib_section?: string;
  rib_spacing_m: number;
  purlin_section?: string;
  purlin_spacing_m?: number;
};
export type PanelRules = { sheet: string; joint_m: number; max_width_m?: number; max_length_m?: number };
export type BriefOpening = { id: string; kind: 'door' | 'window' | 'skylight'; side: 'n' | 'e' | 's' | 'w' | 'top';
  width_m?: number; height_m?: number; sill_m?: number };
export type Brief = {
  use?: 'studio' | 'room' | 'workshop' | 'pavilion' | 'shelter' | 'kiosk' | 'other';
  area_m2?: number; plan_m?: [number, number]; diameter_m?: number;
  headroom_m?: number; height_max_m?: number; form?: string[]; openings?: BriefOpening[];
  site?: { size_m: [number, number]; long_axis?: 'ns' | 'ew' | 'any' }; axis?: 'ns' | 'ew'; north_deg?: number;
};
export type BriefMeasured = {
  north_deg: number; footprint_m2: number; usable_m2: number; headroom_m?: number; headroom_share: number; plan_m: { ew: number; ns: number };
  height_m: number; lowest_m: number; axis: 'ns' | 'ew' | 'none'; site_overrun_m: number;
  footprint_widths_m?: { min_m: number; max_m: number };
  openings: { id: string; side: BriefOpening['side']; pass: boolean; clear_width_m: number; clear_height_m: number; sill_m: number }[];
  form: Record<string, boolean | null>;
  form_values: Record<string, number | boolean>;
};
export type Spec = { id: string; profile: string; surface: Surface | FormfindInput | CageInput; frame?: FrameRules; panels?: PanelRules;
  brief?: Brief; north_deg?: number };

type MemberBase = {
  id: string;
  role: string;
  section: string;
  start: Point3;
  end: Point3;
  length_m: number;
  mass_kg: number;
  approval?: 'engineer';
  custom?: SectionDimensions & Provenance & { fy_mpa: number };
  /** On a cage (contract section 6): a line on the cage edge [a, b] (a < b) is one member with `edge`; an interior line has its face id and `line`. */
  edge?: [number, number];
  face?: string;
  line?: { dir: 's' | 't'; at: number };
};
export type Member = MemberBase & (
  | { shape: 'straight' }
  | { shape: 'arc'; mid: Point3; radius_m: number }
  | { shape: 'spline'; path: Point3[] }
);
type PanelBase = {
  id: string;
  type: string;
  developed: { width_m: number; length_m: number };
  area_m2: number;
  /** On a cage: the face the panel lies on, and (flat panels too) its rectangle `uv` in that face's parameters. */
  face?: string;
  uv?: [number, number, number, number];
};
export type Panel = PanelBase & (
  | ({ kind: 'flat'; corners: Point3[] } & Pick<Forming, 'process'>)
  | ({ kind: 'cylinder'; radius_m: number; corners: Point3[]; arc_mid?: Point3 } & Pick<Forming, 'process'>)
  | ({ kind: 'cone'; corners: Point3[]; sector: { inner_radius_m: number; outer_radius_m: number; angle_deg: number } } & Pick<Forming, 'process'>)
  | ({ kind: 'double'; uv: [number, number, number, number]; grid: Point3[][] } & Forming)
);
/** Cladding rationalisation (judge/RATIONALISE-CONTRACT.md): a panel's process; a double panel's mould id and the pose placing the mould's shape. */
export type Forming = { process?: 'flat' | 'cold-bent' | 'moulded' | 'robotic'; mould?: string | null;
  pose?: [[number, number, number, number], [number, number, number, number], [number, number, number, number]] };
export type Mould = { id: string; shape: { kind: 'patch'; control: Point3[][] }; tolerance_m: number };
/**
 * `node`: set where two of the members leave their meeting under 60 degrees apart (modules/framing/node.ts; each pair is read where its members are closest, not at `at`): the smallest
 * pair angle and the largest pair zone (m), the length over which the members are coped. Not set where a pair's zone would not hold (a member comes within 30 degrees of its partner
 * inside it) and the record cannot be read from the pairs that do.
 */
export type Connection = { id: string; members: string[]; at: Point3; type: string; approval?: 'engineer'; node?: { angle_deg: number; zone_m: number } };
export type CrownSummary = { asked_height_m: number; built_height_m: number | null;
  highest_after_cut_m: number | null; highest_after_cut_point_m: Point2 | null; omitted_area_m2: number | null;
  arcs: { segment: number; curvature: 'concave' | 'convex' }[] };
export type DesignDoc = {
  framespec: 1;
  id: string;
  spec_hash?: string;
  profile?: string;
  brief?: Brief;
  brief_measured?: BriefMeasured;
  units: { length: 'm'; section: 'mm'; mass: 'kg'; force: 'kN' };
  region: string;
  surface: Surface;
  measurements?: FormfindMeasurements | CageMeasurements;
  crown_summary?: CrownSummary;
  frame: { rules: FrameRules; members: Member[]; supports: { at: Point3 }[] };
  panels: PanelRules & { items: Panel[]; moulds?: Mould[]; minimum_size?: LimitDatum & { unit: 'm' } };
  connections: Connection[];
  loads: { preliminary: true; roof_live_kpa: number; cladding_dead_kpa: number };
  notice: string;
  /** Joint-stiffness assumption added unconditionally to every JSON export. */
  joint_stiffness_requirement?: string;
  interim_deflection_margin?: string;
};

/** JSON semantics (including toJSON/undefined), with lexicographic keys at every depth. */
export function canonical(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) throw new TypeError('canonical: value has no JSON representation');
  const encode = (node: unknown): string => {
    if (Array.isArray(node)) return '[' + node.map(encode).join(',') + ']';
    if (node !== null && typeof node === 'object') {
      const record = node as Record<string, unknown>;
      return '{' + Object.keys(record).sort().map(key => JSON.stringify(key) + ':' + encode(record[key])).join(',') + '}';
    }
    return JSON.stringify(node)!;
  };
  return encode(JSON.parse(json));
}

export function specHash(spec: Spec): string {
  const { id, ...content } = spec;
  return createHash('sha256').update(canonical(content)).digest('hex').slice(0, 16);
}
