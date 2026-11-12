// The scripted taste pre-score of the product's tool table.
import { runTaste } from '../../taste-rubric.mjs';
export default { id: 'taste', async run(input) {
  const r = await runTaste({ root: input.root }), low = Object.entries(r.dimensions).filter(([, v]) => v.score < 1).sort((a, b) => a[1].score - b[1].score);
  return { score: r.table === 'stub' ? 0 : r.score, evidence: { table: r.table, below_1: low.slice(0, 5).map(([k, v]) => `${k}=${v.score}`), skipped_jobs: r.skipped },
    fix: r.table === 'stub' ? 'no product tool table yet at packages/mcp/src/tools/index.ts' : low.length ? `run node judge/taste-rubric.mjs and raise: ${low.slice(0, 3).map(([k]) => k).join(', ')}` : '' };
} };
