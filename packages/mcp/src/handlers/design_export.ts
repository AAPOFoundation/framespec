import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { brief, cageBudget, state, handler, opened, score, scored, context } from '../common.ts';
import { writeExports } from '../store.ts';
import { exportReadings } from '../scoring.ts';
import { problemPanels } from '../../../core/src/modules/export/problems.ts';

export default handler('design_export', async (args, env) => {
  const { reg, doc, spec } = await opened(env, args.design); cageBudget(spec, doc, reg, env);
  const retained = await scored(doc);
  const output: { name: string; text: string }[] = reg.get('export').api!.formats[args.format](args.format === 'json' ? exportReadings(doc, retained) : doc);
  const card = await score(doc);
  const problems = await problemPanels(doc, context(doc.profile!), retained);
  output.push(reg.get('export').api!.preview(doc, { total: card.total, problems }));
  const written = writeExports(env.workspace, doc.id, args.out ?? 'latest', output.map(f => ({ name: f.name, content: f.text })), doc.spec_hash);
  const files: (typeof written[number] & { count?: number })[] = written.filter(f => !f.path.endsWith('.nc1'));
  const nc1 = output.filter(f => f.name.endsWith('.nc1')).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  if (nc1.length) {
    const hash = createHash('sha256');
    for (const file of nc1) hash.update(file.text);
    const index = written.findIndex(f => f.path.endsWith('.nc1'));
    files.splice(index, 0, { path: posix.join(posix.dirname(written[index]!.path), '*.nc1'), count: nc1.length,
      bytes: nc1.reduce((sum, file) => sum + Buffer.byteLength(file.text), 0), sha256: hash.digest('hex') });
  }
  return { ...state(doc), ...brief(doc, reg), id: doc.id, hash: doc.spec_hash, files, total: card.total, accepted: card.accepted, scope: card.scope,
    limited_by: card.limited_by, ...(card.architecture ? { architecture: card.architecture } : {}), panel_support: card.panel_support, notice: doc.notice,
    preview: `Open ${files.find(f => f.path.endsWith('/preview.html'))!.path} for the user.` };
});
