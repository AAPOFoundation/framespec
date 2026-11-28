// R69 independent plan oracles and seeded faults. Numeric widths come from the
// skin; literals and analytic widths come from the dimensions in oracles.json.
import { JUDGE, loadContext, readJson, runCheck } from '../../lib/api.mjs';
import { briefFault, footprintWidths, measureBrief, skinMesh } from '../../lib/brief.mjs';
import { scoreArchitecture } from '../../lib/score.mjs';
import site from '../../checks/architecture/brief-site.mjs';
import { recordOf } from '../build-brief.mjs';
import { join } from 'node:path';
export const planOracles = () => readJson(join(JUDGE, 'oracles.json')).brief_plan.cases;
export function planDocument(c) {
  const s = c.shape, brief = { use: 'shelter', ...c.brief }; let surface;
  if (s.sides_m) {
    const [width, length_m] = s.sides_m;
    surface = { kind: 'extrude', length_m, profile: { start: [0, 0], segments: [{ to: [0, 3] }, { to: [width, 3] }, { to: [width, 0] }] } };
  } else {
    const [x, y] = s.diameters_m, radius_m = x / 2;
    surface = { kind: 'revolve', sweep_deg: s.sweep_deg, profile: { start: [radius_m, 0], segments: [{ to: [0, radius_m], radius_m, bulge: 'right' }] } };
    if (x !== y) {
      const { tri } = skinMesh(surface), triangles = [];
      for (let i = 0; i < tri.length; i += 9) triangles.push([0, 3, 6].map(j => [tri[i + j], tri[i + j + 1] * y / x, tri[i + j + 2]]));
      surface = { kind: 'triangles', triangles };
    }
  }
  const doc = { surface, brief };
  // An honest synthetic record is only a control for the other architecture rows;
  // it is not the oracle for the plan, whose independent literals are checked below.
  doc.brief_measured = recordOf(doc);
  return doc;
}
export async function briefPlanCases() {
  const ctx = loadContext({ data: join(JUDGE, 'fixtures/data') }), tol = ctx.thresholds.brief.agreement.length_m;
  const rows = [], near = (a, b) => Number.isFinite(a) && Math.abs(a - b) <= tol;
  for (const c of planOracles()) {
    const d = planDocument(c), row = await runCheck(site, d, ctx), arch = await scoreArchitecture(d, ctx);
    rows.push({ check: 'brief-site', case: `R69-${c.id}`, kind: c.kind, score: row.score,
      ok: row.status === 'ok' && row.score === c.score && arch.accepted === (c.kind === 'good') &&
        (c.fault ? briefFault(d.brief) === c.fault : row.evidence.plan !== undefined && near(row.evidence.plan.error_m, c.error_m)) });
    if (c.fault) continue;
    let analytic, numeric;
    if (c.shape.sides_m) {
      const a = [...c.shape.sides_m].sort((x, y) => x - y), b = [...c.brief.plan_m].sort((x, y) => x - y);
      analytic = Math.max(...a.map((x, i) => Math.abs(x - b[i])));
      const plan = measureBrief(d).plan_m, built = [plan.ew, plan.ns].sort((x, y) => x - y);
      numeric = Math.max(...built.map((x, i) => Math.abs(x - b[i])));
    } else {
      const [x, y] = c.shape.diameters_m, gap = (360 - c.shape.sweep_deg) * Math.PI / 180;
      const min = x === y ? x * (1 + Math.cos(gap / 2)) / 2 : Math.min(x, y), max = Math.max(x, y);
      const widths = footprintWidths(d), minimum = c.brief.diameter_m * (1 + Math.cos(Math.PI / 12)) / 2;
      rows.push({ check: 'measure:brief-plan', case: `${c.id}-hull-widths`, kind: 'good', score: null,
        ok: near(min, c.widths_m[0]) && near(max, c.widths_m[1]) && near(widths.min_m, c.widths_m[0]) && near(widths.max_m, c.widths_m[1]) });
      analytic = Math.max(Math.abs(max - c.brief.diameter_m), minimum - min);
      numeric = Math.max(Math.abs(widths.max_m - c.brief.diameter_m), minimum - widths.min_m);
    }
    rows.push({ check: 'measure:brief-plan', case: `${c.id}-three-way-error`, kind: 'good', score: null,
      ok: c.derivation.length > 20 && Math.abs(analytic - c.error_m) < 1e-12 && near(numeric, c.error_m) });
  }
  return rows;
}
