// The external A/B over recorded runs: the connector's median score less the no-connector median, averaged over tasks with
// both variants. Synthetic recordings are reported as such. Weight 0 until the live pilot is filed.
import { ramp } from '../../lib/api.mjs';
import { scoreRecorded } from '../../ab.mjs';
export default { id: 'ab-external', async run(input, ctx) {
  const tasks = (await scoreRecorded({})).filter(t => t.delta !== null); if (!tasks.length) return null;
  const delta = tasks.reduce((n, t) => n + t.delta, 0) / tasks.length, synthetic = tasks.some(t => Object.values(t.variants).some(v => v.synthetic));
  return { score: ramp(delta, ctx.params.bad_delta, ctx.params.good_delta), evidence: { tasks: tasks.map(t => `${t.task}:${t.winner}(${t.delta})`), synthetic },
    fix: delta < ctx.params.good_delta ? 'the connector does not beat hand-written geometry by the margin; read the per-check differences in node judge/ab.mjs score --json' : '' };
} };
