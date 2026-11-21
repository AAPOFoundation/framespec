import { structureNote, state, handler, opened, score, scored, profiles, surfaceSummary } from '../common.ts';
import { memberRows, panelRows, typeRows } from '../schedules.ts';
import { leversOf, teachingFix } from '../levers.ts';
import { page } from '../reply.ts';
import { refuse } from '../validate.ts';
import { briefSummary } from '../workspace-summary.ts';

export default handler('design_describe', async (args, env) => {
  const { spec, doc, reg } = await opened(env, args.design), cage = doc.surface.kind === 'cage', cageApi = cage ? reg.get('cage').api! : undefined;
  const { status, ...stateFields } = state(doc);
  const base = { ...stateFields, ...(!doc.frame.members.length || !doc.panels.items.length ? { status } : {}), ...(cageApi ? cageApi.view(doc, false) : {}), id: doc.id, hash: doc.spec_hash };
  if (!args.list && args.limit !== undefined) {
    const card = await scored(doc), levers = await leversOf(doc, card);
    const details = { measurements: doc.measurements ?? null, notes: doc.notes, spacing_m: doc.frame.rules,
      checks: card.rows.filter((r: any) => r.status !== 'n/a').map((r: any) => ({ id: r.id, score: r.score, weight: r.weight,
        ...(r.preliminary ? { preliminary: true } : {}), ...(r.score < 1 ? { fix: teachingFix(doc, r, levers) } : {}) })),
      drivers: (await profiles(doc)).drivers, ...(doc.brief ? { architecture: reg.get('brief').api!.score(doc) } : {}) };
    const rows = Object.entries(details).flatMap(([field, value]) => Array.isArray(value) ? value.map(value => ({ field, value })) : [{ field, value }]);
    return page({ id: doc.id, hash: doc.spec_hash, list: 'details', preliminary: true }, rows, args.offset, args.limit);
  }
  if (!args.list) return { ...base, summary: { ...(cageApi ? cageApi.inputs(doc.surface) : surfaceSummary(doc, reg)),
    ...(spec.brief ? { brief: briefSummary(spec.brief) } : {}) },
    frame: spec.frame ?? null, panels: spec.panels ?? null, members: doc.frame.members.length,
    panel_count: doc.panels.items.length, structure_note: await structureNote(doc), score: await score(doc),
    notice: doc.notice };
  // `faces` (cage designs): each live face's id and vertex cycle, so that the ids an extrusion made (F.eN.k) can be read before remove and crease name them.
  if (args.list === 'faces' && !cage) refuse(env.tool, 'list', 'faces are listed for a cage design only', 'use members, panels or types');
  const all = args.list === 'faces' ? (doc.surface as { cage: { faces: { id: string; v: number[] }[] } }).cage.faces.map(f => ({ id: f.id, v: f.v })) :
    args.list === 'members' ? memberRows(doc) : args.list === 'panels' ? panelRows(doc) : typeRows(doc);
  return page({ ...base, list: args.list }, all, args.offset, args.limit);
});
