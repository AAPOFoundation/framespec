// The mutation score of the scoring code, read from the last run of mutate.mjs (the run takes minutes, so the orchestrator
// starts it; this check never does). No recorded run reports "n/a" and leaves the total unchanged.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ramp, readJson } from '../../lib/api.mjs';
export default { id: 'mutation', run(input, ctx) {
  const file = join(ctx.judge, '.scratch', 'mutation-last.json'); if (!existsSync(file)) return null;
  const m = readJson(file);
  return { score: ramp(m.score, ctx.params.bad_score, ctx.params.good_score), evidence: { mutation_score: +m.score.toFixed(3), killed: m.killed, survived: m.survived, first: m.survivors.slice(0, 3).map(s => `${s.file}:${s.line} ${s.from}->${s.to}`) },
    fix: m.survived ? 'each surviving mutant needs a fixture that notices it, or an entry in mutation-equivalents.json with the reason (orchestrator)' : '' };
} };
