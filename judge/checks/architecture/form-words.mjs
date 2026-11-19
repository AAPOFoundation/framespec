// M9: a measured verdict per recognised word; unknown words are null and unscored. Weight stays zero until calibration.
import { label } from '../../lib/api.mjs';
import { briefFault, measureForm } from '../../lib/brief.mjs';
const fields = { vault: ['single_curved_share', 'straight_ridge'], shell: ['single_curved_share', 'double_curved_share'],
  dome: ['rotational_fit', 'synclastic_share'], free: ['double_curved_share', 'straight_ridge', 'rotational_fit'],
  box: ['plan_fill', 'wall_share', 'flat_roof_share'], ring: ['handles', 'courtyard_m2'], lantern: ['top_share', 'lantern_drop_share'],
  low: ['height_over_sqrt_footprint'], tall: ['height_over_sqrt_footprint'] };
export default { id: 'form-words', applies: d => !!d.brief && d.brief.form !== undefined, run(d, ctx) {
  const fault = briefFault(d.brief); if (fault) return { score: 0, evidence: { fault }, fix: 'repair the brief form words; see brief-contract.md section 3' };
  const J = measureForm(d, ctx.params), scored = Object.values(J.form).filter(v => v !== null); if (!scored.length) return null;
  const failed = Object.entries(J.form).filter(([, v]) => v === false).map(([w]) => w), score = scored.filter(Boolean).length / scored.length;
  const values = Object.fromEntries([...new Set(d.brief.form.flatMap(w => fields[w] ?? []))].map(k => [k, typeof J.form_values[k] === 'number' ? +J.form_values[k].toFixed(4) : J.form_values[k]]));
  return { score, evidence: { form: Object.fromEntries(Object.entries(J.form).map(([w, v]) => [label(w), v])), met: scored.length - failed.length, scored: scored.length, values },
    fix: score < 1 ? `the skin does not meet ${failed.join(', ')}: change its geometry or request a form it measures; see brief-contract.md M9` : '' };
} };
