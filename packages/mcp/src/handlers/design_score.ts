import { handler, opened, scored, profiles, scope } from '../common.ts';

export default handler('design_score', async (args, env) => {
  const { doc } = await opened(env, args.design), card = await scored(doc);
  return { id: doc.id, hash: doc.spec_hash, profile: card.profile, total: card.total, bar: card.bar,
    accepted: card.accepted, scope, limited_by: card.limited_by,
    checks: card.rows.filter((r: any) => r.status !== 'n/a').map((r: any) => ({ id: r.id, score: r.score, weight: r.weight,
      ...(r.preliminary === true ? { preliminary: true } : {}), ...(r.score < 1 ? { fix: r.fix } : {}) })),
    ...await profiles(doc), notice: doc.notice };
});
