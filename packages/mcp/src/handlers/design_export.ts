import { state, handler, opened, score } from '../common.ts';
import { writeExports } from '../store.ts';

export default handler('design_export', async (args, env) => {
  const { reg, doc } = await opened(env, args.design);
  const output: { name: string; text: string }[] = reg.get('export').api!.formats[args.format](doc);
  const card = await score(doc);
  const files = writeExports(env.workspace, doc.id, args.out ?? 'latest', output.map(f => ({ name: f.name, content: f.text })), doc.spec_hash);
  return { ...state(doc), id: doc.id, hash: doc.spec_hash, files, total: card.total, accepted: card.accepted, scope: card.scope,
    limited_by: card.limited_by, panel_support: card.panel_support, notice: doc.notice };
});
