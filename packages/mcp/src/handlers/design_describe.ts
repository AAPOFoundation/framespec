import { structureNote, state, handler, opened, score, surfaceSummary } from '../common.ts';
import { memberRows, panelRows, typeRows } from '../schedules.ts';
import { refuse } from '../validate.ts';

export default handler('design_describe', async (args, env) => {
  const { spec, doc, reg } = await opened(env, args.design), cage = doc.surface.kind === 'cage', cageApi = cage ? reg.get('cage').api! : undefined;
  const base = { ...state(doc), ...(cageApi ? cageApi.view(doc, !args.list) : {}), id: doc.id, hash: doc.spec_hash };
  if (!args.list) return { ...base, summary: cageApi ? cageApi.inputs(doc.surface) : surfaceSummary(doc, reg), profile: doc.profile,
    frame: spec.frame ?? null, panels: spec.panels ?? null, members: doc.frame.members.length,
    panel_count: doc.panels.items.length, spacing_m: doc.frame.rules, notes: doc.notes, structure_note: await structureNote(doc), score: await score(doc),
    notice: doc.notice };
  // `faces` (cage designs): each live face's id and vertex cycle, so that the ids an extrusion made (F.eN.k) can be read before remove and crease name them.
  if (args.list === 'faces' && !cage) refuse(env.tool, 'list', 'faces are listed for a cage design only', 'use members, panels or types');
  const all = args.list === 'faces' ? (doc.surface as { cage: { faces: { id: string; v: number[] }[] } }).cage.faces.map(f => ({ id: f.id, v: f.v })) :
    args.list === 'members' ? memberRows(doc) : args.list === 'panels' ? panelRows(doc) : typeRows(doc);
  const offset = args.offset ?? 0, limit = args.limit ?? 20, rows = [];
  for (const row of all.slice(offset, offset + limit)) {
    if (Buffer.byteLength(JSON.stringify([...rows, row])) > 7200) break;
    rows.push(row);
  }
  return { ...base, list: args.list, rows, total: all.length,
    next_offset: offset + rows.length < all.length ? offset + rows.length : null, preliminary: true };
});
