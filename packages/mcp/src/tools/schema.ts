export const object = (properties: Record<string, any>, required: string[] = []) =>
  ({ type: 'object', properties, required, additionalProperties: false });
export const number = (minimum: number, maximum: number) => ({ type: 'number', minimum, maximum });
export const name = { type: 'string', pattern: '^[a-z][a-z0-9-]{0,39}$' };
const text = { type: 'string' };
const array = (items: object, minItems: number, maxItems?: number) =>
  ({ type: 'array', items, ...(minItems ? { minItems } : {}), ...(maxItems === undefined ? {} : { maxItems }) });
const positive = { type: 'number', exclusiveMinimum: 0 };
const point = array(number(-1e6, 1e6), 2, 2);
const curve = object({ start: point, segments: array(object({ to: point,
  radius_m: { type: 'number', exclusiveMinimum: 0 }, bulge: { enum: ['left', 'right'],
    description: 'Arcs: left of travel from start to end in x-z (x right, z up); right is opposite.' } }, ['to']), 1) }, ['start', 'segments']);
const profile = { $ref: '#/$defs/curve' };
export const frame = object({ rib_section: text, rib_spacing_m: { ...number(0.3, 12), description: 'Max; revolve: largest ring. Patch/formfind: ribs run along v, purlins u.' },
  purlin_section: text, purlin_spacing_m: number(0.3, 6), supports: { enum: ['perimeter', 'low'], default: 'low',
    description: 'Patch/formfind only; refused on extrude/revolve. low = ends within 0.05 m of perimeter minimum; perimeter = boundary ends.' } }, ['rib_section', 'rib_spacing_m', 'purlin_section', 'purlin_spacing_m']);
export const panels = object({ sheet: text, max_width_m: number(0.2, 3), max_length_m: number(0.2, 12), joint_m: number(0, 0.05) }, ['sheet']);
export const surface = { oneOf: [
  object({ kind: { const: 'formfind' }, plan: object({ size_m: array(positive, 2, 2) }, ['size_m']),
    grid: array({ type: 'integer', minimum: 2, maximum: 61 }, 2, 2),
    supports: object({ edges: array({ enum: ['u0', 'u1', 'v0', 'v1'] }, 0, 4),
      corners: array({ enum: ['u0v0', 'u1v0', 'u0v1', 'u1v1'] }, 0, 4) }, ['edges', 'corners']),
    q_ratio: array(positive, 2, 2), edge_q_ratio: { ...positive, default: 1 }, rise_m: positive, load_kpa: positive },
  ['kind', 'plan', 'grid', 'supports', 'q_ratio', 'rise_m', 'load_kpa']),
  { ...object({ kind: { const: 'extrude' }, length_m: number(0.5, 200), profile,
    arch: object({ span_m: number(0.5, 60), rise_m: number(0.1, 30),
      haunch_radius_m: { type: 'number', exclusiveMinimum: 0 } }, ['span_m', 'rise_m']) }, ['kind', 'length_m']),
    oneOf: [{ required: ['arch'], not: { required: ['profile'] } }, { required: ['profile'], not: { required: ['arch'] } }] },
  object({ kind: { const: 'revolve' }, profile,
    sweep_deg: { type: 'number', exclusiveMinimum: 0, maximum: 360, default: 360 } }, ['kind', 'profile']),
  { ...object({ kind: { const: 'patch' }, control: { ...array(array(array(number(-1e6, 1e6), 3, 4), 4), 4),
      description: '[i][j]=[x,y,z] m, z up, optional positive weight; i=u, j=v. Max 64x64.' },
    size_m: array({ type: 'number', exclusiveMinimum: 0, maximum: 1e6 }, 2, 2),
    heights_m: { ...array(array(number(-1e6, 1e6), 4), 4),
      description: '[i][j]: i advances x, j advances y across size_m, centred at zero. Max 64x64.' } }, ['kind']),
    oneOf: [{ required: ['control'], not: { anyOf: [{ required: ['size_m'] }, { required: ['heights_m'] }] } },
      { required: ['size_m', 'heights_m'], not: { required: ['control'] } }] },
] };
export const designSchema = {
  ...object({ name, replace: { type: 'boolean', default: false }, profile: { ...text, default: 'conventional-2026' },
    surface: { $ref: '#/$defs/surface', description: 'Omit if spec given.' },
    spec: { ...object({ id: name, profile: text,
      surface: { $ref: '#/$defs/surface' }, frame: { $ref: '#/$defs/frame' }, panels: { $ref: '#/$defs/panels' } }, ['surface']),
      description: 'Instead of surface: holds surface, frame?, panels?' } }),
  $defs: { surface, frame, panels, curve },
};
