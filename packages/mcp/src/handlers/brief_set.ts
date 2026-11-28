import { buildDoc, registry } from '../../../core/src/design.ts';
import { briefBudget, commit, handler } from '../common.ts';
import { designs, openDesign } from '../store.ts';
import { refuse } from '../validate.ts';
import { changes, fields, suggestion } from '../steering.ts';
import { headroom } from '../../../core/src/brief-defaults.ts';

export default handler('brief_set', async (args, env) => {
  const reg = await registry(), all = designs(env.workspace, env.tool), api = reg.get('brief').api!;
  if (args.design === undefined && all.length > 1) refuse(env.tool, 'design', `several designs: ${all.join(', ')}`, 'supply design to select or create one');
  let index = 1;
  while (all.includes(`design-${index}`)) index++;
  const id = args.design ?? all[0] ?? `design-${index}`;
  const stored = all.includes(id) ? openDesign(env.workspace, env.tool, id) : undefined;
  const converted = {}, brief = api.merge(stored?.brief, args.brief, converted);
  // Stored ids, including legacy names, remain merge keys; only new openings need canonical ids.
  const previous = stored?.brief?.openings ?? [];
  const allocated = new Set(previous.filter(o => brief.openings?.some((next: { id: string }) => next.id === o.id)).map(o => o.id));
  for (const opening of brief.openings ?? []) {
    if (previous.some(o => o.id === opening.id)) continue;
    let expected = opening.kind, number = 2;
    while (allocated.has(expected)) expected = `${opening.kind}-${number++}`;
    if (opening.id !== expected) {
      const sent = args.brief.openings?.findIndex((entry: { id?: string }) => entry.id === opening.id) ?? -1;
      refuse(env.tool, sent < 0 ? 'brief.openings' : `brief.openings[${sent}].id`, 'noncanonical opening id',
        `use ${opening.kind} (first ${opening.kind}), ${opening.kind}-2 (second), ${opening.kind}-3 (third), etc.`);
    }
    allocated.add(opening.id);
  }
  const before = stored ? buildDoc(stored, reg) : undefined;
  const target = before?.brief_measured && brief.area_m2 === undefined && !brief.plan_m && !brief.diameter_m && !Object.hasOwn(args.brief, 'area_m2') ?
    { ...brief, area_m2: before.brief_measured.usable_m2 } : brief;
  const empty = !Object.keys(brief).length;
  const plan = empty && stored ? { ...stored, evaluations: 0 } : api.plan(target, Object.keys(args.brief).length ? stored : undefined);
  env.briefWork = briefBudget(plan, reg);
  const { doc, score } = await commit({ id, brief, north_deg: plan.north_deg, surface: plan.surface,
    profile: stored?.profile ?? plan.profile, frame: stored?.frame ?? plan.frame, panels: stored?.panels ?? plan.panels }, env);
  const measured = doc.brief_measured ?? reg.get('massing').api!.measure(doc, brief);
  const architecture = api.score(doc);
  const lowered = brief.headroom_m === undefined && headroom(brief) < headroom({ ...brief, height_max_m: undefined });
  return { id, built: { kind: doc.surface.kind, plan_m: measured.plan_m, height_m: measured.height_m, north_deg: measured.north_deg },
    score: { profile: doc.profile, total: score.total, accepted: score.accepted, limited_by: score.limited_by, scope: score.scope },
    architecture: architecture.applies ? { total: architecture.total, accepted: architecture.accepted, limited_by: architecture.limited_by } : { applies: false },
    changes: empty ? {} : changes(before, doc), fields: fields(api, brief, measured), try: await suggestion(doc, architecture, env.briefWork),
    ...(Object.keys(converted).length ? { converted } : {}),
    ...(lowered ? { defaults: { headroom_m: { value: headroom(brief),
      rule: 'Unstated headroom is lowered to height_max_m minus 0.30 m; stated headroom is unchanged.' } } } : {}),
    ...(score.accepted === 'yes' && (!architecture.applies || architecture.accepted === 'yes') ? { next: 'design_export' } : {}) };
});
