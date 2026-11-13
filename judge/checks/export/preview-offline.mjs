import { externalResources } from '../../lib/preview.mjs';
export default { id: 'preview-offline', run(input) {
  const problems = typeof input.html === 'string' ? externalResources(input.html) : ['preview.html missing'];
  return { score: Number(problems.length === 0), evidence: { problems }, fix: problems.length ? 'embed all preview resources and remove network and module-loading operations' : '' };
} };
