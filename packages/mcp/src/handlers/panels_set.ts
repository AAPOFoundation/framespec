import { structureNote, state, commit, handler, opened, round } from '../common.ts';
import { typeRows } from '../schedules.ts';
import { refuse } from '../validate.ts';

export default handler('panels_set', async (args, env) => {
  const { spec, reg, doc: previous } = await opened(env, args.design);
  if (!reg.get('catalog').api!.sheet(args.sheet)) refuse(env.tool, 'sheet', 'unknown sheet', 'use catalog_find kind sheets, for example AL5005-3.0-1500x3000');
  const { design, ...panels } = args;
  const { doc, id, hash, score } = await commit({ ...spec, panels: { joint_m: 0.01, ...panels } }, env);
  const items = doc.panels.items, classes = { flat: 0, single: 0, double: 0 };
  for (const item of items) classes[item.kind === 'flat' ? 'flat' : item.kind === 'double' ? 'double' : 'single']++;
  return { ...state(doc), id, hash, panels: items.length, unique_types: new Set(items.map(p => p.type)).size,
    members: doc.frame.members.length, mass_kg: round(doc.frame.members.reduce((n, m) => n + m.mass_kg, 0)),
    frame_changed: JSON.stringify(previous.frame) !== JSON.stringify(doc.frame),
    pattern_m: typeRows(doc).filter(t => t.kind === 'panel').slice(0, 20).map(t => ({ type: t.type,
      width_m: round(t.width_m), length_m: round(t.length_m) })),
    patterns_next: new Set(items.map(p => p.type)).size > 20 ? 'design_describe list types' : null,
    notes: doc.notes, structure_note: await structureNote(doc),
    classes, score, next: spec.frame ? 'design_export' : 'frame_set' };
});
