import { buildDoc } from '../../core/src/design.ts';
import type { registry } from '../../core/src/design.ts';
import type { DesignDoc, Spec } from '../../core/src/model.ts';
import { cageSeconds, overBudget, tenths } from '../../core/src/budget.ts';
import { REMEDY_REAL_OVER_ESTIMATE } from './clash.ts';
import { solveSeconds } from './scoring.ts';
import { refuse } from './validate.ts';

/** One deterministic allowance covers planning, the retained build/score and optional improvements. No clock controls the reply. */
export function briefBudget(plan: { surface: Spec['surface']; frame?: Spec['frame']; evaluations: number }, reg: Awaited<ReturnType<typeof registry>>) {
  // After clipping reuse, B21's two evaluations / 78 faces take 6.29 s (load 9.4).
  // Reserve 7.02 s for that planning work; the cold retained reading is charged separately below.
  const cage = plan.surface.kind === 'cage';
  const planning_s = plan.evaluations * (cage ? 0.045 * reg.get('cage').api!.cage(plan.surface).faces.length : 0.5);
  let spent_s = planning_s;
  // The retained build, guard and optional search share immutable documents within this call.
  const work = new WeakMap<DesignDoc, number>();
  const scoring = (doc: DesignDoc) => {
    let seconds = work.get(doc);
    if (seconds === undefined) {
      seconds = cageSeconds(reg.get('cage').api!.work(doc.surface, doc.frame.members), doc.panels.items.length, 1);
      work.set(doc, seconds);
    }
    return seconds;
  };
  const cost = (doc: DesignDoc, scoring_s = doc.surface.kind === 'cage' ? scoring(doc) : 0) => {
    if (doc.surface.kind !== 'cage') return 1.5;
    // A section lookup reads the catalogue; classify each distinct section, not every member using it.
    const chs = [...new Set(doc.frame.members.map(m => m.section))].every(name => reg.get('catalog').api!.section(name)?.od_mm !== undefined);
    return REMEDY_REAL_OVER_ESTIMATE[chs ? 'chs' : 'other'] * scoring_s;
  };
  // Both the guard and its remedy read the document brief_set will build, with the same planning and section costs.
  const estimate = (doc: DesignDoc) => {
    const scoring_s = doc.surface.kind === 'cage' ? scoring(doc) : 0;
    return Math.max(planning_s + cost(doc, scoring_s), scoring_s) + solveSeconds(doc);
  };
  return {
    get seconds() { return spent_s; },
    estimate,
    built(doc: DesignDoc) { spent_s = planning_s + cost(doc) + solveSeconds(doc); },
    refuse(spec: Spec, doc: DesignDoc, what: string): never {
      const frame = spec.frame && plan.frame ? { ...spec.frame, rib_section: plan.frame.rib_section, purlin_section: plan.frame.purlin_section } : undefined;
      let repaired_s = Infinity;
      if (frame && JSON.stringify(frame) !== JSON.stringify(spec.frame)) try {
        repaired_s = estimate(buildDoc({ ...spec, frame }, reg));
      } catch { /* An unbuildable frame is not a remedy. */ }
      if (frame && repaired_s < estimate(doc) && !overBudget(repaired_s))
        refuse('brief_set', 'design', what,
          `frame_set with rib_section ${frame.rib_section} and purlin_section ${frame.purlin_section}, then repeat brief_set (re-run: ${tenths(repaired_s)} s)`);
      refuse('brief_set', 'brief.area_m2', what, 'reduce brief.area_m2 or change brief.form, then repeat brief_set');
    },
    reserve(doc: DesignDoc, scale = 1) {
      // spent_s already reserves the retained solve; candidate scores remain beam-only.
      // Smaller bays can grow both the member/panel count and their pair checks; reserve before constructing the candidate.
      const next_s = cost(doc) / (doc.surface.kind === 'cage' ? scale ** 4 : 1);
      if (spent_s + next_s > 12) return false;
      spent_s += next_s; return true;
    },
  };
}
