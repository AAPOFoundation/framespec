import { readPreview, presentationFindings, previewText } from '../../lib/preview.mjs';
import { scoreDesign } from '../../lib/score.mjs';
// The judged line is read from the shown text (lib/preview.mjs previewText: text nodes outside the hidden contexts, never
// attributes or comments), and every text the page could put before a reader must hold exactly one score line and, for a
// design below the bar, no "Accepted" and no certification claim (fs-judge10, review s8 finding 1: the true line in a title
// attribute or a comment while a false "0.9991 · Accepted" showed passed).
export default { id: 'preview-score', async run(input, ctx) {
  try {
    const data = readPreview(input.html), judged = await scoreDesign(input.doc, ctx), text = previewText(input.html);
    if (!text) throw Error('preview markup cannot be read as a browser reads it');
    const visible = text.shown, lines = (text.all.match(/\bscores?\b/gi) ?? []).length;
    const scoreMatch = visible.match(/Total score:\s*(\d+\.\d+)/), profile = visible.match(/Profile:\s*(.*?)\s*·\s*Total score:/);
    const digits = scoreMatch?.[1].split('.')[1].length;
    const scoreOK = lines === 1 && digits >= ctx.params.min_decimals && digits <= 12 && scoreMatch[1] === judged.total.toFixed(digits) && Number.isFinite(data.total) && data.total.toFixed(digits) === scoreMatch[1];
    const profileOK = data.profile === judged.profile && profile?.[1] === judged.profile;
    // The bar and the status beside the score are judged values too (fs-judge8): "Bar: <bar> · Accepted" or "· Below",
    // the bar to as many decimals as the score shows.
    const verdict = visible.match(/Total score:\s*\d+\.\d+\s*·\s*Bar:\s*(\d+\.\d+)\s*·\s*(Accepted|Below)\b/);
    const barOK = !!verdict && verdict[1].split('.')[1].length === digits && verdict[1] === judged.bar.toFixed(digits);
    const statusOK = verdict?.[2] === (judged.accepted ? 'Accepted' : 'Below') && (judged.accepted || !/\baccepted\b/i.test(text.all)) && !/(?<!\bnot\s+)\bcertif/i.test(text.all);
    const presentation = presentationFindings(input.html);
    const notice = /\bpreliminary\b/i.test(visible) && /not a strength check/i.test(visible) && /not certif/i.test(visible);
    const ok = scoreOK && profileOK && barOK && statusOK && notice && !presentation.length;
    return { score: Number(ok), evidence: { score: !!scoreOK, score_lines: lines, profile: profileOK, bar: barOK, status: statusOK, notice, presentation: presentation.slice(0, 6).map(f => f.slice(0, 60)), judge_total: judged.total },
      fix: ok ? '' : 'show the judge total, bar, accepted or below status and fabrication profile once, the preliminary notice, and not a strength check wording' };
  } catch (error) { return { score: 0, evidence: { invalid: String(error.message).slice(0, 160) }, fix: 'write the preview score, profile and preliminary notice from this judged design' }; }
} };
