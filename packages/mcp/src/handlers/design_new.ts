import { registry } from '../../../core/src/design.ts';
import { state, commit, handler, surfaceSummary } from '../common.ts';
import { designs } from '../store.ts';
import { refuse } from '../validate.ts';

export default handler('design_new', async (args, env) => {
  if ((args.surface !== undefined) === (args.spec !== undefined)) {
    refuse(env.tool, 'surface', 'ambiguous or missing fields', 'use exactly one of surface or spec');
  }
  const reg = await registry(), all = designs(env.workspace, env.tool);
  let index = 1;
  while (all.includes(`design-${index}`)) index++;
  const id = args.name ?? args.spec?.id ?? `design-${index}`;
  if (all.includes(id) && !args.replace) refuse(env.tool, 'name', 'design already exists', 'use replace: true or another name such as design-copy');
  const profile = args.profile ?? args.spec?.profile ?? 'conventional-2026', profiles = reg.get('profiles').api!.list();
  if (!profiles.includes(profile)) refuse(env.tool, 'profile', 'unknown fabrication profile', `use ${profiles.join(', ')}`);
  const spec = { ...(args.spec ?? { surface: args.surface }), id, profile };
  const result = await commit(spec, env), catalog = reg.get('catalog').api!;
  return { ...state(result.doc), id, hash: result.hash, summary: surfaceSummary(result.doc, reg),
    legend: { units: result.doc.units, limits: { span_m: [0.5, 60], rise_m: [0.1, 30], length_m: [0.5, 200],
      rib_spacing_m: [0.3, 12], purlin_spacing_m: [0.3, 6], max_width_m: [0.2, 3], max_length_m: [0.2, 12], joint_m: [0, 0.05] },
      sections: catalog.sections().map((s: { name: string }) => s.name), sheets: catalog.sheets().map((s: { name: string }) => s.name),
      profiles, data_verified: false }, score: result.score, notes: result.doc.notes, structure_note: result.doc.structure.note,
    next: !spec.frame ? 'frame_set' : !spec.panels ? 'panels_set' : 'design_export' };
});
