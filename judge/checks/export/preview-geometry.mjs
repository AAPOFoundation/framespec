import { readPreview, previewGeometry } from '../../lib/preview.mjs';
export default { id: 'preview-geometry', run(input, ctx) {
  try {
    const data = readPreview(input.html);
    const measured = { ...previewGeometry(input.doc, data, ctx.params.tolerance_m), coordinate_encoding: data.coordinate_encoding };
    const share = measured.elements ? measured.matched / measured.elements : 1;
    // Keep a real mismatch visible after the common four-decimal row rounding.
    const score = measured.mismatched ? Math.min(share, 0.9999) : share;
    return { score, evidence: measured, fix: score < 1 ? 'export each scheduled member and panel exactly once at its judged coordinates' : '' };
  } catch (error) { return { score: 0, evidence: { invalid: String(error.message).slice(0, 160) }, fix: 'write a readable preview containing the geometry of this design' }; }
} };
