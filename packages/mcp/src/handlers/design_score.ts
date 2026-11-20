import { leversOf, teachingFix } from '../levers.ts';
import { architectureSummary, conciseFix } from '../reply.ts';
import { cageBudget, state, handler, opened, scored, profiles, scope, verdict, supportReport } from '../common.ts';

// Row ids and flags already name the checks; roller support already means no thrust restraint.
const scoreFix = (text: string | undefined) => conciseFix(text)?.replace(
  /(\S+) deflects ([\d.]+ mm against [\d.]+ mm); arch ([\d.]+) m, roller\/no thrust; shorten span\/deepen section \(untested\)/,
  '$1 $2; $3m roller arch; untested: shorten span/deepen section')
  .replace(/span over depth ([\d.]+ against [\d.]+) \(preliminary\)/, 'ratio $1');

export default handler('design_score', async (args, env) => {
  const { doc, reg, spec } = await opened(env, args.design); cageBudget(spec, doc, reg, env);
  const card = await scored(doc), cage = doc.surface.kind === 'cage', levers = await leversOf(doc, card);
  const alone = 'A cage alone is not a building: this card is not meaningful until it has a frame and panels (frame_set, panels_set).';
  const { status, preliminary, crown_summary } = state(doc), comparison = await profiles(doc);
  const incomplete = !doc.frame.members.length || !doc.panels.items.length;
  return { preliminary, ...(incomplete ? { status } : {}), ...(crown_summary ? { crown_summary } : {}),
    ...(cage ? { body: reg.get('cage').api!.body(doc), ...(doc.frame.members.length && doc.panels.items.length ? {} : { note: alone }) } : {}),
    id: doc.id, profile: card.profile, total: card.total, bar: card.bar,
    accepted: verdict(card.accepted), scope, ...supportReport(doc, card), limited_by: card.limited_by,
    checks: card.rows.filter((r: any) => r.status !== 'n/a').map((r: any) => ({ id: r.id, score: r.score,
      ...(r.preliminary === true ? { preliminary: true } : {}), ...(r.score < 1 ? { fix: scoreFix(teachingFix(doc, r, levers)) } : {}) })),
    ...(doc.brief ? { architecture: architectureSummary(reg.get('brief').api!.score(doc)) } : {}), profiles: Object.fromEntries(Object.entries(comparison.profiles).filter(([id]) => id !== card.profile)), notice: doc.notice };
});
