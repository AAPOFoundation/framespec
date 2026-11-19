import { leversOf, teachingFix } from '../levers.ts';
import { cageBudget, state, handler, opened, scored, profiles, scope, verdict, supportReport } from '../common.ts';

export default handler('design_score', async (args, env) => {
  const { doc, reg, spec } = await opened(env, args.design); cageBudget(spec, doc, reg, env);
  const card = await scored(doc), cage = doc.surface.kind === 'cage', levers = await leversOf(doc, card);
  const alone = 'A cage alone is not a building: this card is not meaningful until it has a frame and panels (frame_set, panels_set).';
  return { ...state(doc), ...(cage ? { ...reg.get('cage').api!.view(doc, false), ...(doc.frame.members.length && doc.panels.items.length ? {} : { note: alone }) } : {}),
    id: doc.id, hash: doc.spec_hash, profile: card.profile, total: card.total, bar: card.bar,
    accepted: verdict(card.accepted), scope, ...supportReport(doc, card), limited_by: card.limited_by,
    checks: card.rows.filter((r: any) => r.status !== 'n/a').map((r: any) => ({ id: r.id, score: r.score, weight: r.weight,
      ...(r.preliminary === true ? { preliminary: true } : {}), ...(r.score < 1 ? { fix: teachingFix(doc, r, levers) } : {}) })),
    ...(doc.brief ? { architecture: reg.get('brief').api!.score(doc) } : {}), ...await profiles(doc), notice: doc.notice };
});
