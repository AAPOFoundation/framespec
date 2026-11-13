import { readPreview } from '../../lib/preview.mjs';
export default { id: 'preview-size', run(input, ctx) {
  try {
    const data = readPreview(input.html), bytes = Buffer.byteLength(input.html);
    const guard = data.members.length >= ctx.params.members && data.panels.length >= ctx.params.panels;
    const score = Number(guard && bytes < ctx.params.bytes);
    return { score, evidence: { bytes, guard, members: data.members.length, panels: data.panels.length },
      fix: score ? '' : 'demonstrate a preview under the byte budget at the member and panel guard counts' };
  } catch { return { score: 0, evidence: { preview: 'unreadable' }, fix: 'supply the guard-sized preview and keep it under the byte budget' }; }
} };
