import { structureNote, state, commit, handler, opened, round, scored } from '../common.ts';
import { typeRows } from '../schedules.ts';
import { refuse } from '../validate.ts';

export default handler('panels_set', async (args, env) => {
  const { spec, reg, doc: previous } = await opened(env, args.design);
  if (spec.surface.kind === 'cage') refuse(env.tool, 'design', 'a cage cannot be panelled yet', 'keep the cage as designed and read its measurements with design_describe; panels_set arrives with the cage-skin release');
  if (!reg.get('catalog').api!.sheet(args.sheet)) refuse(env.tool, 'sheet', 'unknown sheet', 'use catalog_find kind sheets, for example AL5005-3.0-1500x3000');
  const { design, ...panels } = args;
  const { doc, id, hash, score } = await commit({ ...spec, panels: { joint_m: 0.01, ...panels } }, env);
  const items = doc.panels.items, classes = { flat: 0, single: 0, double: 0 };
  for (const item of items) classes[item.kind === 'flat' ? 'flat' : item.kind === 'double' ? 'double' : 'single']++;
  const rep = reg.get('rationalise').api!.report(doc.panels);
  // Cladding rationalisation (docs/AGENT-GUIDE.md): every panel carries a process, and moulded double panels a mould and pose.
  // The seam figures are the judge's own evidence from the score this call already computed (kink-angle and divergence), not a second measurement.
  // Each row scores a bound between its samples, so the sampled worst (worst_kink_deg, worst_divergence_mm) is reported beside the bound the row
  // scores (worst_kink_bound_deg, worst_divergence_bound_mm): the bound is the figure held to the limit, the sample what was actually measured.
  const rows = rep ? (await scored(doc)).rows : [], seam = (id: string, key: string): number | null => rows.find((r: any) => r.id === id)?.evidence?.[key] ?? null;
  const rationalised = rep && { panels: rep.panels, moulds: rep.moulds, processes: rep.processes, worst_fit_mm: rep.worst_fit_mm,
    worst_kink_deg: seam('kink-angle', 'kink_deg'), worst_kink_bound_deg: seam('kink-angle', 'bound_deg'),
    worst_divergence_mm: seam('divergence', 'gap_mm'), worst_divergence_bound_mm: seam('divergence', 'bound_mm'), unformable: rep.unformable.length,
    ...(rep.unformable.length ? { first_unformable: rep.unformable.slice(0, 3).map(({ remedy, ...u }) => u), remedy: rep.unformable[0]!.remedy } : {}) };
  return { ...state(doc), id, hash, panels: items.length, unique_types: new Set(items.map(p => p.type)).size,
    members: doc.frame.members.length, mass_kg: round(doc.frame.members.reduce((n, m) => n + m.mass_kg, 0)),
    frame_changed: JSON.stringify(previous.frame) !== JSON.stringify(doc.frame),
    pattern_m: typeRows(doc).filter(t => t.kind === 'panel').slice(0, 20).map(t => ({ type: t.type,
      width_m: round(t.width_m), length_m: round(t.length_m) })),
    patterns_next: new Set(items.map(p => p.type)).size > 20 ? 'design_describe list types' : null,
    notes: doc.notes, structure_note: await structureNote(doc),
    classes, ...(rationalised ? { rationalised } : {}), score, next: spec.frame ? 'design_export' : 'frame_set' };
});
