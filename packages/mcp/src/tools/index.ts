import { briefSchema, design, designSchema, frame, number, object, panels } from './schema.ts';

export const instructions = 'From a sentence: brief_set its brief; steer: brief_set changed fields only; design_export. Hand shaping: design_new → frame_set → panels_set, edit one rule. Low scores export. ' +
  'm, sections mm; profiles [x, z], z up; revolve x = radius about vertical axis. ' +
  'Structure preliminary, not certified; a licensed structural engineer must verify it before fabrication. ' +
  'Cage: box_m|torus_m [ring R, tube r] size the control cage, not the limit body.';
export const capabilities = ['extrude', 'segmental', 'three_centred', 'revolve', 'patch', 'formfind', 'cage', 'cage-skin'];
export const definitions: { name: string; description: string; inputSchema: object }[] = [
  { name: 'design_new', description: 'Create one surface: surface or spec, never both. Cage: closed bodies, openings. Overhangs/re-entrant forms allowed; self-crossings penalised. ' +
      'Default name design-N. Returns stage score/fixes.',
    inputSchema: designSchema },
  { name: 'frame_set', description: 'Set sections; spacings are upper limits. Default: only design. Returns counts/mass/score.',
    inputSchema: object({ design: design, ...frame.properties }, frame.required) },
  { name: 'panels_set', description: 'Replace sheet/rules. Defaults: only design, sizes, joint 0.01 m. Returns per-type pattern_m (1; more: design_describe types)/score.',
    inputSchema: object({ design: design, ...panels.properties }, panels.required) },
  { name: 'design_score', description: 'Score stored profile; default: only design. Returns total/accepted/checks and other profiles.',
    inputSchema: object({ design: design }) },
  { name: 'design_describe', description: 'Default summary; list pages; limit alone pages diagnostics. Returns next_offset.',
    inputSchema: object({ design: design, list: { enum: ['members', 'panels', 'types', 'faces'] },
      offset: { ...number(0, Number.MAX_SAFE_INTEGER), type: 'integer' },
      limit: { ...number(1, 40), type: 'integer' } }) },
  { name: 'catalog_find', description: 'Read catalogue. Default kind: sections. Returns source/verified.',
    inputSchema: object({ kind: { enum: ['sections', 'sheets', 'limits', 'profiles'] },
      family: { enum: ['SHS', 'RHS', 'CHS'] } }) },
  { name: 'design_export', description: 'Write format + preview.html in workspace. Defaults: only design, out latest. Returns paths/total/accepted/notice.',
    inputSchema: object({ design: design, format: { enum: ['json', 'schedule', 'dxf', 'svg'] },
      out: { type: 'string' } }, ['format']) },
  { name: 'brief_set', description: 'Start here. Merge brief; build and score. Default: only design or new design-N; design names/create. Returns dimensions, both totals, changes, fields and try call.',
    inputSchema: briefSchema },
];
export const load: Record<string, () => Promise<{ default: (args: any, env: { workspace: string; tool: string }) => Promise<object> }>> = {
  design_new: () => import('../handlers/design_new.ts'),
  frame_set: () => import('../handlers/frame_set.ts'),
  panels_set: () => import('../handlers/panels_set.ts'),
  design_score: () => import('../handlers/design_score.ts'),
  design_describe: () => import('../handlers/design_describe.ts'),
  catalog_find: () => import('../handlers/catalog_find.ts'),
  design_export: () => import('../handlers/design_export.ts'),
  brief_set: () => import('../handlers/brief_set.ts'),
};
