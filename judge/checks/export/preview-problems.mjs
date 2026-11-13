import { readPreview, previewProblems } from '../../lib/preview.mjs';
export default { id: 'preview-problems', async run(input, ctx) {
  try {
    const data = readPreview(input.html), expected = await previewProblems(input.doc, ctx), seen = new Set(); let wrong = 0;
    for (const panel of data.panels) { if (seen.has(panel.id) || !expected.has(panel.id) || panel.problem !== expected.get(panel.id)) wrong++; seen.add(panel.id); }
    wrong += [...expected.keys()].filter(id => !seen.has(id)).length;
    return { score: Number(wrong === 0), evidence: { panels: expected.size, mismatched: wrong }, fix: wrong ? 'colour each panel with precisely the support, minimum-size and surface-deviation problems found by the judge' : '' };
  } catch (error) { return { score: 0, evidence: { invalid: String(error.message).slice(0, 160) }, fix: 'write readable geometry and the judge-derived problem bits for every panel' }; }
} };
