import { handler, opened, score } from '../common.ts';
import { writeExports } from '../store.ts';
import { refuse } from '../validate.ts';

export default handler('design_export', async (args, env) => {
  const { reg, doc } = await opened(env, args.design);
  const formats = reg.ids().includes('export') ? reg.get('export').api!.formats : null;
  if (!formats?.[args.format] && args.format !== 'json') {
    refuse(env.tool, 'format', 'export module is not present for this format', 'use json; schedule, dxf and svg require the export module');
  }
  const output: { name: string; text: string }[] = formats?.[args.format]
    ? formats[args.format](doc) : [{ name: 'design.json', text: JSON.stringify(doc) }];
  const card = await score(doc);
  const files = writeExports(env.workspace, doc.id, args.out ?? 'latest', output.map(f => ({ name: f.name, content: f.text })));
  return { id: doc.id, hash: doc.spec_hash, files, total: card.total, accepted: card.accepted, notice: doc.notice };
});
