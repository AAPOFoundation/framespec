import { structureNote, state, handler, opened, score, surfaceSummary } from '../common.ts';
import { memberRows, panelRows, typeRows } from '../schedules.ts';

export default handler('design_describe', async (args, env) => {
  const { spec, doc, reg } = await opened(env, args.design), cage = doc.surface.kind === 'cage', cageApi = cage ? reg.get('cage').api! : undefined;
  const base = { ...state(doc), ...(cageApi ? cageApi.view(doc, !args.list) : {}), id: doc.id, hash: doc.spec_hash };
  if (!args.list) return { ...base, summary: cageApi ? cageApi.inputs(doc.surface) : surfaceSummary(doc, reg), profile: doc.profile,
    frame: spec.frame ?? null, panels: spec.panels ?? null, members: doc.frame.members.length,
    panel_count: doc.panels.items.length, spacing_m: doc.frame.rules, notes: doc.notes, structure_note: await structureNote(doc), score: cageApi ? { ...await score(doc), stage_score: cageApi.view(doc, false).status } : await score(doc),
    notice: doc.notice };
  const all = args.list === 'members' ? memberRows(doc) : args.list === 'panels' ? panelRows(doc) : typeRows(doc);
  const offset = args.offset ?? 0, limit = args.limit ?? 20, rows = [];
  for (const row of all.slice(offset, offset + limit)) {
    if (Buffer.byteLength(JSON.stringify([...rows, row])) > 7200) break;
    rows.push(row);
  }
  return { ...base, list: args.list, rows, total: all.length,
    next_offset: offset + rows.length < all.length ? offset + rows.length : null, preliminary: true };
});
