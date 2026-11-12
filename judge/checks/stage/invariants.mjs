// Invariant rows against the product's tool table. Absolute rows that fail are returned for check-run.mjs to act on.
import { runInvariants } from '../../invariants.mjs';
export default { id: 'invariants', async run(input) {
  const r = await runInvariants({ root: input.root }), failed = r.rows.filter(x => !x.pass);
  input.absoluteFailed?.push(...r.absolute_failed);
  return { score: r.table === 'stub' ? 0 : r.score, evidence: { table: r.table, rows: r.rows.length, failed: failed.map(x => x.id).slice(0, 8), absolute_failed: r.absolute_failed },
    fix: r.table === 'stub' ? 'no product tool table yet at packages/mcp/src/tools/index.ts' : failed.length ? `run node judge/invariants.mjs and repair: ${failed.map(x => x.id).slice(0, 5).join(', ')}` : '' };
} };
