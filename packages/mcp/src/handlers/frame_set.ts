import { drivers } from '../../../../judge/lib/score.mjs';
import { buildDoc } from '../../../core/src/design.ts';
import { structureNote, state, commit, context, handler, opened, round } from '../common.ts';
import { CALL_LIMIT_S, CORE_LIMIT_S, tenths, WorkRefusal } from '../../../core/src/budget.ts';
import { refuse } from '../validate.ts';

export default handler('frame_set', async (args, env) => {
  const { spec, reg } = await opened(env, args.design), catalog = reg.get('catalog').api!;
  if (spec.surface.kind === 'cage') refuse(env.tool, 'design', 'a cage cannot be framed yet', 'keep the cage as designed and read its measurements with design_describe; frame_set arrives with the cage-skin release');
  for (const key of ['rib_section', 'purlin_section']) {
    if (!catalog.section(args[key])) refuse(env.tool, key, 'unknown section', 'use catalog_find kind sections, for example SHS100x100x5.0');
  }
  const { design, ...frame } = args;
  // A free-form surface that no sheet can panel inside the work budget is refused here, in core time, not after
  // its frame has been scored (scoring a runaway frame took 130 s or more). The largest sheet gives the fewest
  // panels, so a refusal under it holds for every sheet; any other fault is left for the edit to report.
  if (!spec.panels && ['patch', 'formfind'].includes(spec.surface.kind)) {
    const sheets = catalog.sheets(), largest = sheets.reduce((a: any, b: any) => b.width_m * b.length_m > a.width_m * a.length_m ? b : a);
    try { buildDoc({ ...spec, frame, panels: { joint_m: 0.01, sheet: largest.name } }, reg); } catch (error) {
      const message = (error as Error).message;
      // An estimate that counts moulds (budget.ts) gives its figures here too, with the remedy remedy.ts has re-run, so the refusal says what the frame would cost.
      if (error instanceof WorkRefusal) refuse(env.tool, 'design', `panelling this surface at these bays is estimated at ${tenths(error.seconds)} s (${error.panels} panels on ${error.moulds} moulds) ` +
        `against the ${CALL_LIMIT_S} s call budget on every sheet`, error.remedy ?? 'shrink the surface before framing');
      if (/^panels\.max_width_m: (needs more than|estimated|work budget|panel count)/.test(message)) {
        refuse(env.tool, 'design', `panelling this surface exceeds the call budget on every sheet (${CORE_LIMIT_S} s of core time, ${CALL_LIMIT_S} s estimated call)`,
          'shrink the surface before framing (form-found: smaller plan, lower rise_m or coarser grid)');
      }
    }
  }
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
