import { briefSchema, design, designSchema, frame, number, object, panels } from './schema.ts';

export const instructions = 'One design: brief_set stated sentence fields; omit others (defaults apply). Steer it: brief_set changes; design_export once both totals accepted. ' +
  'design_new → frame_set → panels_set keeps brief; edit one rule. Low scores export. ' +
  'm, sections mm; profiles [x, z], z up; revolve x=radius about vertical axis. ' +
  'Structure preliminary, not certified; licensed structural engineer must verify before fabrication. ' +
  'Cage: box_m|torus_m [ring R,tube r] size control cage, not limit body.';
export const capabilities = ['extrude', 'segmental', 'three_centred', 'revolve', 'patch', 'formfind', 'cage', 'cage-skin'];
export const definitions: { name: string; description: string; inputSchema: object }[] = [
  { name: 'design_new', description: 'Create one surface/design: surface or spec, never both. Cage: closed bodies, openings. Overhangs/re-entrant forms allowed; self-crossings penalised. ' +
      'Default design-N. Stage score/fixes.',
    inputSchema: designSchema },
  { name: 'frame_set', description: 'Sections/spacing maxima; only design by default. Counts/mass/score.',
    inputSchema: object({ design: design, ...frame.properties }, frame.required) },
  { name: 'panels_set', description: 'Replace sheet/rules. Defaults: only design, sheet sizes, joint 0.01 m. Returns score/per-type pattern_m (1); more: design_describe types.',
    inputSchema: object({ design: design, ...panels.properties }, panels.required) },
  { name: 'design_score', description: 'Default: only design. Returns stored/other profiles total/accepted/checks.',
    inputSchema: object({ design: design }) },
  { name: 'design_describe', description: 'Default only design: summary/score; list pages/next_offset; limit alone: diagnostics.',
    inputSchema: object({ design: design, list: { enum: ['members', 'panels', 'types', 'faces'] },
      offset: { ...number(0, Number.MAX_SAFE_INTEGER), type: 'integer' },
      limit: { ...number(1, 40), type: 'integer' } }) },
  { name: 'catalog_find', description: 'Catalogue/source/verified; default sections.',
    inputSchema: object({ kind: { enum: ['sections', 'sheets', 'limits', 'profiles'] },
      family: { enum: ['SHS', 'RHS', 'CHS'] } }) },
  { name: 'design_export', description: 'Workspace: format + preview.html. Defaults: only design, out latest. Returns paths/total/accepted/notice.',
    inputSchema: object({ design: design, format: { enum: ['json', 'schedule', 'dxf', 'svg'] },
      out: { type: 'string' } }, ['format']) },
  { name: 'brief_set', description: 'Sentence fields only; omit others (defaults apply). Merge/build/score same design. Default only design/new design-N; design names/creates. Returns dimensions/both totals/changes/fields/try.',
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
