import { designSchema, frame, name, number, object, panels } from './schema.ts';

export const instructions = 'Create a shell with design_new, frame_set, panels_set, design_score, then design_export. ' +
  'Each edit returns score and fixes. Lengths are metres, sections millimetres. Use catalog_find for names and unverified limits. ' +
  'Profiles use [x, z] metres, z up; revolve x is radius about the vertical axis. ' +
  'Structural figures are preliminary; nothing is certified. A licensed structural engineer must verify the design.';
export const capabilities = ['extrude', 'segmental', 'three_centred', 'revolve', 'patch'];
export const definitions: { name: string; description: string; inputSchema: object }[] = [
  { name: 'design_new', description: 'Create from surface or exported spec. Defaults: name design-N, conventional-2026 profile, replace false, revolve sweep 360 deg. Returns hash, surface summary, catalogue legend and score.',
    inputSchema: designSchema },
  { name: 'frame_set', description: 'Set catalogue ribs/purlins; spacings are upper limits in metres. Defaults to the only design. ' +
      'Returns used spacings, counts (rafters/rings on revolve), quantities, engineer approval count and score.',
    inputSchema: object({ design: name, ...frame.properties }, frame.required) },
  { name: 'panels_set', description: 'Panelise with a catalogue sheet. Defaults: only design, sheet usable width/length, joint_m 0.01. ' +
      'Returns counts, unique types, per-type pattern_m (first 20; remaining via design_describe list types), curvature classes and score.',
    inputSchema: object({ design: name, ...panels.properties }, panels.required) },
  { name: 'design_score', description: 'Score under the design profile; defaults to the only design. Returns total, bar, accepted, limited_by, checks with fixes, all profile totals and cost drivers. Structural checks are preliminary.',
    inputSchema: object({ design: name }) },
  { name: 'design_describe', description: 'Describe the only design by default. Returns summary and score, or a list of members, panels or types. Pages default to offset 0 and limit 20 (maximum 40), with total and next_offset.',
    inputSchema: object({ design: name, list: { enum: ['members', 'panels', 'types'] },
      offset: { ...number(0, Number.MAX_SAFE_INTEGER), type: 'integer', default: 0, description: 'Zero-based row count to skip (dimensionless).' },
      limit: { ...number(1, 40), type: 'integer', default: 20 } }) },
  { name: 'catalog_find', description: 'List catalogue rows with units, source and verified flags. Defaults to sections; family optionally filters SHS, RHS or CHS. Other kinds: sheets, limits (base and profile overrides), profiles.',
    inputSchema: object({ kind: { enum: ['sections', 'sheets', 'limits', 'profiles'], default: 'sections' },
      family: { enum: ['SHS', 'RHS', 'CHS'] } }) },
  { name: 'design_export', description: 'Write json, schedule, dxf or svg files; defaults to the only design and out latest. ' +
      'Returns paths, byte sizes, SHA-256 hashes, total, accepted, limiting checks and the preliminary notice.',
    inputSchema: object({ design: name, format: { enum: ['json', 'schedule', 'dxf', 'svg'] },
      out: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,39}$', default: 'latest' } }, ['format']) },
];
export const load: Record<string, () => Promise<{ default: (args: any, env: { workspace: string; tool: string }) => Promise<object> }>> = {
  design_new: () => import('../handlers/design_new.ts'),
  frame_set: () => import('../handlers/frame_set.ts'),
  panels_set: () => import('../handlers/panels_set.ts'),
  design_score: () => import('../handlers/design_score.ts'),
  design_describe: () => import('../handlers/design_describe.ts'),
  catalog_find: () => import('../handlers/catalog_find.ts'),
  design_export: () => import('../handlers/design_export.ts'),
};
