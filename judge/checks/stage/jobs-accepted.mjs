// The share of the reference jobs (jobs.json) that end accepted: each job is run through the product's own stdio server from its
// first call to design_export json, and the exported document is scored by the judge under the profile the job asked for.
// The other stage rows read the tools one behaviour at a time; this row reads what a user of the connector is left holding.
import { jobsAccepted } from '../../lib/jobs.mjs';
export default { id: 'jobs-accepted', async run(input) {
  const r = await jobsAccepted({ root: input.root }), low = r.rows.filter(x => !x.accepted);
  return { score: r.table === 'stub' ? 0 : r.score, evidence: { route: r.route, table: r.table, jobs: r.jobs, accepted: r.accepted, totals: Object.fromEntries(r.rows.map(x => [x.id, x.total])), first: low[0] ? `${low[0].id}: ${low[0].why}` : null },
    fix: r.table === 'stub' ? 'no product tool table yet at packages/mcp/src/tools/index.ts' : low.length ? `${low.length} of ${r.jobs} reference jobs do not end accepted; ${low[0].id}: ${low[0].why}`.slice(0, 230) : '' };
} };
