import { scoreDesign, scoreProfiles } from '../../../../judge/lib/score.mjs';
import { context, handler, opened, root } from '../common.ts';

export default handler('design_score', async (args, env) => {
  const { doc } = await opened(env, args.design), card = await scoreDesign(doc, context(doc.profile!));
  return { id: doc.id, hash: doc.spec_hash, profile: card.profile, total: card.total, bar: card.bar,
    accepted: card.accepted, limited_by: card.limited_by,
    checks: card.rows.filter((r: any) => r.status !== 'n/a').map((r: any) => ({ id: r.id, score: r.score, weight: r.weight,
      preliminary: r.preliminary === true, ...(r.score < 1 ? { fix: r.fix } : {}) })),
    ...await scoreProfiles(doc, { root }), notice: doc.notice };
});
