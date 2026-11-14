import { drivers } from '../../../../judge/lib/score.mjs';
import { structureNote, state, commit, context, handler, opened, round } from '../common.ts';
import { refuse } from '../validate.ts';

export default handler('frame_set', async (args, env) => {
  const { spec, reg } = await opened(env, args.design), catalog = reg.get('catalog').api!;
  for (const key of ['rib_section', 'purlin_section']) {
    if (!catalog.section(args[key])) refuse(env.tool, key, 'unknown section', 'use catalog_find kind sections, for example SHS100x100x5.0');
  }
  const { design, ...frame } = args;
  const { doc, score, id, hash } = await commit({ ...spec, frame }, env), members = doc.frame.members;
  const costs = drivers(doc, context(spec.profile));
  const roles: Record<string, number> = {};
  for (const member of members) roles[member.role] = (roles[member.role] ?? 0) + 1;
  return { ...state(doc), id, hash, members: members.length, roles, ribs: doc.frame.counts.ribs || doc.frame.counts.rafters, purlins: doc.frame.counts.purlin_lines,
    spacing_m: doc.frame.rules, notes: doc.notes, structure_note: await structureNote(doc),
    unique_types: costs.unique_members, length_m: round(members.reduce((n, m) => n + m.length_m, 0)),
    mass_kg: round(members.reduce((n, m) => n + m.mass_kg, 0)), needs_engineer_approval: costs.needs_engineer_approval,
    preliminary: true, score, next: spec.panels ? 'design_export' : 'panels_set' };
});
