import { readPreview, volatilePreview } from '../../lib/preview.mjs';
export default { id: 'preview-determinism', run(input) {
  let stable = false;
  try { const data = readPreview(input.html); stable = input.html === input.again && !volatilePreview(input.html) && !volatilePreview(JSON.stringify(data)); } catch { /* missing or unreadable export fails */ }
  return { score: Number(stable), evidence: { identical: typeof input.html === 'string' && input.html === input.again, stable },
    fix: stable ? '' : 'export the same design byte-for-byte identically, without timestamps or random tokens' };
} };
