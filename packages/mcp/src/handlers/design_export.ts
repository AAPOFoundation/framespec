import { brief, cageBudget, state, handler, opened, score, scored, context } from '../common.ts';
import { writeExports } from '../store.ts';
import { problemPanels } from '../../../core/src/modules/export/problems.ts';

export default handler('design_export', async (args, env) => {
  const { reg, doc, spec } = await opened(env, args.design); cageBudget(spec, doc, reg, env);
  const output: { name: string; text: string }[] = reg.get('export').api!.formats[args.format](doc);
  const card = await score(doc);
  const problems = await problemPanels(doc, context(doc.profile!), await scored(doc));
  output.push(reg.get('export').api!.preview(doc, { total: card.total, problems }));
  const files = writeExports(env.workspace, doc.id, args.out ?? 'latest', output.map(f => ({ name: f.name, content: f.text })), doc.spec_hash);
  return { ...state(doc), ...brief(doc, reg), id: doc.id, hash: doc.spec_hash, files, total: card.total, accepted: card.accepted, scope: card.scope,
    limited_by: card.limited_by, panel_support: card.panel_support, notice: doc.notice,
    preview: `Open ${files.find(f => f.path.endsWith('/preview.html'))!.path} for the user.` };
});
