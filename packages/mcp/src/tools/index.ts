import { designSchema, frame, name, number, object, panels } from './schema.ts';

export const instructions = 'Use design_new, frame_set, panels_set; read score, change one rule, then design_export. ' +
  'Low scores are information, not refusals. design_score compares profiles; catalog_find lists names and unverified limits. ' +
  'Lengths use metres, sections millimetres. Profiles use [x, z], z up; revolve x is radius about the vertical axis. ' +
  'Scores cover fabrication, not strength. Structural figures are preliminary, not certified; a licensed structural engineer must verify the structure before fabrication.';
export const capabilities = ['extrude', 'segmental', 'three_centred', 'revolve', 'patch'];
export const definitions: { name: string; description: string; inputSchema: object }[] = [
  { name: 'design_new', description: 'Create one surface from exactly one of surface or spec. No closed bodies/joins. Overhangs/re-entrant forms allowed; self-crossings penalised. ' +
      'Defaults: design-N, conventional-2026, replace false, sweep 360 deg. Returns status, id, hash, summary, units, catalogue and stage score/fixes.',
    inputSchema: designSchema },
  { name: 'frame_set', description: 'Set sections; spacings are upper limits in metres. Defaults: only design, patch supports low. ' +
      'Returns spacings, counts, types, length, mass, engineer review count and score.',
    inputSchema: object({ design: name, ...frame.properties }, frame.required) },
  { name: 'panels_set', description: 'Replace panel rules with a catalogue sheet. Defaults: only design, usable sheet sizes, joint_m 0.01 m. ' +
      'Returns count, types, per-type pattern_m (first 20; rest via design_describe list types), curvature classes and score.',
    inputSchema: object({ design: name, ...panels.properties }, panels.required) },
  { name: 'design_score', description: 'Score fabrication under the stored profile; defaults to the only design. ' +
      'Returns total, bar, accepted (yes/no text), limited_by, checks with fixes below 1, all profile totals and cost drivers. Structural checks are preliminary.',
    inputSchema: object({ design: name }) },
  { name: 'design_describe', description: 'Read a design; defaults to the only design and its summary with score. Set list for members, panels or types. ' +
      'Pages default to offset 0, limit 20 (maximum 40); returns rows, total and next_offset.',
    inputSchema: object({ design: name, list: { enum: ['members', 'panels', 'types'] },
      offset: { ...number(0, Number.MAX_SAFE_INTEGER), type: 'integer', default: 0, description: 'Zero-based row count to skip (dimensionless).' },
      limit: { ...number(1, 40), type: 'integer', default: 20 } }) },
  { name: 'catalog_find', description: 'Read sections, sheets, limits or profiles. Defaults: sections, all families; family filters SHS/RHS/CHS. ' +
      'Returns units, source and verified flags; limits include profile overrides.',
    inputSchema: object({ kind: { enum: ['sections', 'sheets', 'limits', 'profiles'], default: 'sections' },
      family: { enum: ['SHS', 'RHS', 'CHS'] } }) },
  { name: 'design_export', description: 'Write json, schedule, dxf or svg plus preview.html in the workspace. Defaults: only design, out latest. ' +
      'Returns id, hashes, paths, bytes, total, accepted, limiting check, notice. Low scores export.',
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
