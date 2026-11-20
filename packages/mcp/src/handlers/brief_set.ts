import { buildDoc, registry } from '../../../core/src/design.ts';
import { briefBudget, commit, handler } from '../common.ts';
import { designs, openDesign } from '../store.ts';
import { refuse } from '../validate.ts';
import { changes, fields, suggestion } from '../steering.ts';

export default handler('brief_set', async (args, env) => {
  const reg = await registry(), all = designs(env.workspace, env.tool), api = reg.get('brief').api!;
  if (args.design === undefined && all.length > 1) refuse(env.tool, 'design', `several designs: ${all.join(', ')}`, 'supply design to select or create one');
  let index = 1;
  while (all.includes(`design-${index}`)) index++;
  const id = args.design ?? all[0] ?? `design-${index}`;
  const stored = all.includes(id) ? openDesign(env.workspace, env.tool, id) : undefined;
  const before = stored ? buildDoc(stored, reg) : undefined;
  const brief = api.merge(stored?.brief, args.brief);
  const target = before?.brief_measured && brief.area_m2 === undefined && !Object.hasOwn(args.brief, 'area_m2') ? { ...brief, area_m2: before.brief_measured.usable_m2 } : brief;
  const plan = api.plan(target, Object.keys(args.brief).length ? stored : undefined);
  env.briefWork = briefBudget(plan, reg);
  const { doc, score } = await commit({ id, brief, north_deg: plan.north_deg, surface: plan.surface,
    profile: stored?.profile ?? plan.profile, frame: stored?.frame ?? plan.frame, panels: stored?.panels ?? plan.panels }, env);
  const measured = doc.brief_measured!;
  const architecture = api.score(doc);
  return { id, built: { kind: doc.surface.kind, plan_m: measured.plan_m, height_m: measured.height_m, north_deg: measured.north_deg },
    score: { profile: doc.profile, total: score.total, accepted: score.accepted, limited_by: score.limited_by, scope: score.scope },
    architecture: { total: architecture.total, accepted: architecture.accepted, limited_by: architecture.limited_by },
    changes: changes(before, doc), fields: fields(api, brief, measured), try: await suggestion(doc, architecture, env.briefWork),
    ...(score.accepted === 'yes' && architecture.accepted === 'yes' ? { next: 'design_export' } : {}) };
});
