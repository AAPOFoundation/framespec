import { state, handler, opened, scored, profiles, scope, verdict, supportReport, teachingFix } from '../common.ts';

export default handler('design_score', async (args, env) => {
  const { doc } = await opened(env, args.design), card = await scored(doc);
  return { ...state(doc), id: doc.id, hash: doc.spec_hash, profile: card.profile, total: card.total, bar: card.bar,
    accepted: verdict(card.accepted), scope, ...supportReport(doc, card), limited_by: card.limited_by,
    checks: card.rows.filter((r: any) => r.status !== 'n/a').map((r: any) => ({ id: r.id, score: r.score, weight: r.weight,
      ...(r.preliminary === true ? { preliminary: true } : {}), ...(r.score < 1 ? { fix: teachingFix(doc, r) } : {}) })),
    ...await profiles(doc), notice: doc.notice };
});
