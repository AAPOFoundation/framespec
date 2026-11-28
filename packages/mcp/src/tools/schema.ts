export const object = (properties: Record<string, any>, required: string[] = []) =>
  ({ type: 'object', properties, required, additionalProperties: false });
/** Nested objects omit an empty `required` (fs-contract-slim, bytes of the tool contract); the top-level schema of a tool keeps it, as the client contract needs. */
const nested = (properties: Record<string, any>, required: string[] = []) => {
  const { required: list, ...rest } = object(properties, required);
  return list.length ? { ...rest, required: list } : rest;
};
export const number = (minimum: number, maximum: number) => ({ type: 'number', minimum, maximum });
export const name = { type: 'string', pattern: '^[a-z][a-z0-9-]{0,39}$' };
/** `out` is checked by validate.ts against this pattern, as the name arguments are against `name`. */
export const outName = '^[a-z0-9][a-z0-9-]{0,39}$';
/** The `design` argument of the six tools that take one is a plain string; validate.ts applies `name`'s pattern to it, so a malformed name keeps its refusal (fs-contract-slim: 190 bytes of the tool contract). */
export const design = { type: 'string' };
const text = { type: 'string' };
const array = (items: object, minItems: number, maxItems?: number) =>
  ({ type: 'array', items, ...(minItems ? { minItems } : {}), ...(maxItems === undefined ? {} : { maxItems }) });
const positive = { $ref: '#/$defs/pos' }, coordinate = { $ref: '#/$defs/xyz' };
const point = { $ref: '#/$defs/point' }, pair = { $ref: '#/$defs/pair' }, ids = { $ref: '#/$defs/ids' };
const curve = nested({ start: point, segments: array(nested({ to: point,
  radius_m: positive, bulge: { enum: ['left', 'right'],
    description: 'Arcs: left of x-z travel.' } }, ['to']), 1) }, ['start', 'segments']);
const profile = { $ref: '#/$defs/curve' };
export const frame = nested({ rib_section: text, rib_spacing_m: { ...number(0.3, 12), description: 'Max; revolve largest ring; patch/formfind ribs v, purlins u.' },
  purlin_section: text, purlin_spacing_m: number(0.3, 6), supports: { enum: ['perimeter', 'low'], default: 'low',
    description: 'Patch/formfind/cage only. low: ends <=0.05 m above perimeter min (cage: lowest node); perimeter: boundary ends (cage: needs opening).' } }, ['rib_section', 'rib_spacing_m', 'purlin_section', 'purlin_spacing_m']);
export const panels = nested({ sheet: text, max_width_m: number(0.2, 3), max_length_m: number(0.2, 12), joint_m: number(0, 0.05) }, ['sheet']);
/** The brief module validates ranges and merged openings; null clears a stated field. Detailed limits live in docs/BRIEF.md. */
const nullable = (type: string) => ({ type: [type, 'null'] });
const dimension = { type: ['number', 'object', 'null'] };
export const brief = nested({ use: { enum: ['studio', 'room', 'workshop', 'pavilion', 'shelter', 'kiosk', 'other', null] },
  area_m2: { ...dimension, description: 'm2|{ft2:n}|{rect:[L,L]}|{diameter:L}' }, plan_m: { ...nullable('array'), items: {} }, diameter_m: dimension, headroom_m: dimension,
  height_max_m: dimension, form: { ...nullable('array'),
    items: { enum: ['vault', 'shell', 'dome', 'free', 'box', 'ring', 'lantern', 'low', 'tall'] }, maxItems: 3 },
  openings: { ...nullable('array'), maxItems: 8, items: {},
    description: 'Ids door/window/skylight, door-2; kind+side; sizes L; drop:true.' },
  site: { ...nullable('object'), description: 'size_m:[L,L],long_axis:ns|ew|any.' },
  axis: { enum: ['ns', 'ew', null] }, north_deg: nullable('number') });
export const briefSchema = object({ design, brief: { ...brief, description: 'L=m|{ft:n,in:n}; null clears.' } }, ['brief']);
export const surface = { oneOf: [
  nested({ kind: { const: 'formfind' }, plan: nested({ size_m: pair }, ['size_m']),
    grid: array({ type: 'integer', minimum: 2, maximum: 61 }, 2, 2),
    supports: nested({ edges: array({ enum: ['u0', 'u1', 'v0', 'v1'] }, 0, 4),
      corners: array({ enum: ['u0v0', 'u1v0', 'u0v1', 'u1v1'] }, 0, 4) }, ['edges', 'corners']),
    q_ratio: pair, edge_q_ratio: positive, rise_m: positive, load_kpa: positive },
  ['plan', 'grid', 'supports', 'q_ratio', 'rise_m', 'load_kpa']),
  nested({ kind: { const: 'extrude' }, length_m: number(0.5, 200), profile,
    arch: nested({ span_m: number(0.5, 60), rise_m: number(0.1, 30),
      haunch_radius_m: positive }, ['span_m', 'rise_m']) }, ['length_m']),
  nested({ kind: { const: 'revolve' }, profile,
    sweep_deg: { type: 'number', exclusiveMinimum: 0, maximum: 360, default: 360 } }, ['profile']),
  nested({ kind: { const: 'patch' }, control: { ...array(array(array(coordinate, 3, 4), 4), 4),
      description: '[i][j]=[x,y,z,weight?]; i=u,j=v; max 64x64.' },
    size_m: array({ type: 'number', exclusiveMinimum: 0, maximum: 1e6 }, 2, 2),
    heights_m: { ...array(array(coordinate, 4), 4),
      description: '[i][j]: i advances x,j advances y; size_m centred; max 64x64.' } }),
  { ...nested({ kind: { const: 'cage' }, box_m: array(number(0.5, 200), 3, 3), torus_m: array(number(0.25, 100), 2, 2),
    divisions: array({ type: 'integer', minimum: 1, maximum: 12 }, 2, 3),
    remove: { ...ids, description: 'Face ids or prefix*: bottom-*.' },
    extrude: { ...array(nested({ faces: ids, by_m: number(-50, 50), scale: { type: 'number', exclusiveMinimum: 0, maximum: 4, default: 1 } }, ['faces', 'by_m']), 1, 16),
      description: 'In order before remove/crease; sides F.eN.k (N>=1).' }, crease: ids }, ['divisions']),
    oneOf: [{ required: ['box_m'] }, { required: ['torus_m'] }] },
] };
export const designSchema = {
  ...object({ name: design, replace: { type: 'boolean' }, keep: { type: 'boolean', description: 'Surface replace reruns rules.' }, profile: text, brief: { type: 'object' },
    surface: { $ref: '#/$defs/surface', description: 'Omit with spec.' },
    spec: { ...nested({ id: design, profile: text,
      surface: { $ref: '#/$defs/surface' }, frame: { type: 'object', description: 'As frame_set.' }, panels: { type: 'object', description: 'As panels_set.' },
      brief: { type: 'object' }, north_deg: number(0, 359.99999999999994) }, ['surface']),
      description: 'Instead of surface: surface, frame?, panels?' } }),
  $defs: { surface, curve, ids: array(text, 0), pos: { type: 'number', exclusiveMinimum: 0 }, xyz: number(-1e6, 1e6),
    point: array({ $ref: '#/$defs/xyz' }, 2, 2), pair: array({ $ref: '#/$defs/pos' }, 2, 2) },
};
/** spec.frame and spec.panels are published as plain objects ("as frame_set", "as panels_set") and the server checks them against the
 *  schemas those two tools publish: validate.ts swaps these in at the same place in the walk, so the refusals are the ones the inlined schemas gave. */
export const specParts: Record<string, object> = { 'spec.frame': frame, 'spec.panels': panels, 'spec.brief': brief };
/** Every surface branch is chosen by its `kind` (validate.ts refuses a missing or unknown one: `unknown surface kind`), so `kind` is not repeated in each branch's `required` (fs-contract-slim, 35 bytes).
 *  Exactly-one-of rules the published schema no longer carries (decision D4, fs-cage-ops, for the patch; fs-contract-slim for the extrude, 57 bytes more of the tool contract).
 *  validate.ts applies them at the same place in the walk, to the branch of that kind, so each refusal keeps its wording, for example `ambiguous or missing fields; use exactly one of arch or profile`.
 *  A patch is `control` alone or `size_m` with `heights_m`; an extrude is `arch` or `profile`; the cage keeps its published oneOf (cage.test.ts pins it). */
export const kindForms: Record<string, { required: string[]; not?: object }[]> = {
  patch: [
    { required: ['control'], not: { anyOf: [{ required: ['size_m'] }, { required: ['heights_m'] }] } },
    { required: ['size_m', 'heights_m'], not: { required: ['control'] } }],
  extrude: [{ required: ['arch'] }, { required: ['profile'] }],
};
