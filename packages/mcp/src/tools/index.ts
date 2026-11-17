import { designSchema, frame, name, number, object, panels } from './schema.ts';

export const instructions = 'design_new → frame_set → panels_set; read score, edit one rule, design_export. Low scores export. ' +
  'design_score compares profiles; catalog_find lists names/unverified limits. m, sections mm; profiles [x, z], z up; revolve x = radius about vertical axis. ' +
  'Scores: fabrication, not strength. Structure preliminary, not certified; a licensed structural engineer must verify it before fabrication. ' +
  'Formfind: grid cells; q by u/x,v/y; free edges move in plan, no overhangs. Cage: box_m|torus_m [ring R, tube r] size the control cage, not the limit body (reply body); divisions, remove ids.';
export const capabilities = ['extrude', 'segmental', 'three_centred', 'revolve', 'patch', 'formfind', 'cage', 'cage-skin'];
export const definitions: { name: string; description: string; inputSchema: object }[] = [
  { name: 'design_new', description: 'Create one surface: surface or spec, never both. Cage: closed bodies, openings. Overhangs/re-entrant forms allowed; self-crossings penalised. ' +
      'Default name design-N. Returns status/id/hash/summary/units/catalogue/stage score/fixes.',
    inputSchema: designSchema },
  { name: 'frame_set', description: 'Set sections; spacings are upper limits (m). Defaults: only design. Returns spacings/counts/types/length/mass/engineer-review count/score.',
    inputSchema: object({ design: name, ...frame.properties }, frame.required) },
  { name: 'panels_set', description: 'Replace sheet/rules. Defaults: only design, usable sheet sizes, joint 0.01 m. Returns count/types/per-type pattern_m (20; rest: design_describe list types)/curvature classes/moulds/score.',
    inputSchema: object({ design: name, ...panels.properties }, panels.required) },
  { name: 'design_score', description: 'Score stored profile; default: only design. Returns total/bar/accepted (yes/no)/limited_by/checks (fixes below 1)/profile totals/cost drivers. Structure: preliminary.',
    inputSchema: object({ design: name }) },
  { name: 'design_describe', description: 'Read design. Defaults: only design, summary/score; list selects members/panels/types/faces. Paged by offset, limit. Returns rows/total/next_offset.',
    inputSchema: object({ design: name, list: { enum: ['members', 'panels', 'types', 'faces'] },
      offset: { ...number(0, Number.MAX_SAFE_INTEGER), type: 'integer', default: 0 },
      limit: { ...number(1, 40), type: 'integer', default: 20 } }) },
  { name: 'catalog_find', description: 'Read sections/sheets/limits/profiles. Defaults: sections, all families; filter SHS/RHS/CHS. Returns units/source/verified; limits include profile overrides.',
    inputSchema: object({ kind: { enum: ['sections', 'sheets', 'limits', 'profiles'], default: 'sections' },
      family: { enum: ['SHS', 'RHS', 'CHS'] } }) },
  { name: 'design_export', description: 'Write json/schedule/dxf/svg + preview.html in workspace. Defaults: only design, out latest. Returns id/hashes/paths/bytes/total/accepted/limiting check/notice.',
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
