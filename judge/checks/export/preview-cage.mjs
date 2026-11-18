// Contract section 7, `preview-cage`: a cage document's preview embeds the document's cage (vertices, live faces as cycles,
// sharp edges), marks its irregular vertices, has a control labelled "Cage", and holds one copy of the cage; n/a on every
// other surface kind. The form is CAGE-CONTRACT-NOTES.md "Preview cage form (fs-judge28)"; the reader is lib/preview.mjs previewCage.
import { previewCage } from '../../lib/preview.mjs';
export default { id: 'preview-cage', applies: input => input?.doc?.surface?.kind === 'cage', run(input, ctx) {
  try {
    const { failed, evidence } = previewCage(input.html, input.doc, ctx.params.tolerance_m), ok = failed.length === 0;
    return { score: Number(ok), evidence: { failed, ...evidence },
      fix: ok ? '' : `embed the document's cage once in preview-data (cage.vertices, faces, sharp, irregular), draw it from there and add the Cage checkbox; wrong: ${failed.join(', ')}` };
  } catch (error) { return { score: 0, evidence: { failed: ['absent'], invalid: String(error.message).slice(0, 160) }, fix: 'embed the cage of this design in a readable preview' }; }
} };
