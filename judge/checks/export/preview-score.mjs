import { readPreview, presentationFindings } from '../../lib/preview.mjs';
import { scoreDesign } from '../../lib/score.mjs';
const unescape = text => text.replace(/&(?:amp|lt|gt|quot|apos|#39);/g, s => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&#39;': "'" })[s]);
export default { id: 'preview-score', async run(input, ctx) {
  try {
    const data = readPreview(input.html), judged = await scoreDesign(input.doc, ctx);
    const visible = unescape(input.html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '').replace(/<[^>]*>/g, ' '));
    const scoreMatch = visible.match(/Total score:\s*(\d+\.\d+)/), profile = visible.match(/Profile:\s*(.*?)\s*·\s*Total score:/);
    const digits = scoreMatch?.[1].split('.')[1].length;
    const scoreOK = digits >= ctx.params.min_decimals && digits <= 12 && scoreMatch[1] === judged.total.toFixed(digits) && Number.isFinite(data.total) && data.total.toFixed(digits) === scoreMatch[1];
    const profileOK = data.profile === judged.profile && profile?.[1] === judged.profile;
    const presentation = presentationFindings(input.html);
    const notice = /\bpreliminary\b/i.test(visible) && /not a strength check/i.test(visible) && /not certif/i.test(visible);
    return { score: Number(scoreOK && profileOK && notice && !presentation.length), evidence: { score: !!scoreOK, profile: profileOK, notice, presentation, judge_total: judged.total },
      fix: scoreOK && profileOK && notice && !presentation.length ? '' : 'show the judge total and fabrication profile, the preliminary notice, and not a strength check wording' };
  } catch (error) { return { score: 0, evidence: { invalid: String(error.message).slice(0, 160) }, fix: 'write the preview score, profile and preliminary notice from this judged design' }; }
} };
