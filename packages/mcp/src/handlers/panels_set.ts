import { commit, handler, opened, round } from '../common.ts';
import { refuse } from '../validate.ts';

export default handler('panels_set', async (args, env) => {
  const { spec, reg } = await opened(env, args.design);
  if (!reg.get('catalog').api!.sheet(args.sheet)) refuse(env.tool, 'sheet', 'unknown sheet', 'use catalog_find kind sheets, for example AL5005-3.0-1500x3000');
  const { design, ...panels } = args;
  const { doc, id, hash, score } = await commit({ ...spec, panels: { joint_m: 0.01, ...panels } }, env);
  const items = doc.panels.items, classes = { flat: 0, single: 0, double: 0 };
  for (const item of items) classes[item.kind === 'flat' ? 'flat' : item.kind === 'double' ? 'double' : 'single']++;
  return { id, hash, panels: items.length, unique_types: new Set(items.map(p => p.type)).size,
    pattern_m: items.length ? [round(items[0].developed.width_m), round(items[0].developed.length_m)] : [],
    classes, score, next: 'design_export' };
});
