// Repository lint as a score (see lint.mjs at the judge root for the rules).
import { runLint } from '../../lint.mjs';
export default { id: 'lint', async run(input) {
  const r = await runLint({ root: input.root }), low = Object.entries(r.rules).filter(([, v]) => v.score < 1).map(([k, v]) => `${k}(${v.count})`);
  return { score: r.score, evidence: { findings: r.findings.length, files: r.files, rules_below_1: low.slice(0, 8) }, fix: !r.files ? 'lint scanned no file; an empty scan is not a clean one' : low.length ? `run node judge/lint.mjs and clear: ${low.slice(0, 5).join(', ')}` : '' };
} };
