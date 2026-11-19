// Independent closed-form answers for M9/M10, plus the corrected BU integral. No product imports.
import { readFileSync } from 'node:fs';
import { curvatureShares, formVerdicts, measureForm, measureProportion, recordFault, sampleFormSurface } from '../../lib/brief.mjs';
import { SURFACES, SYNTHETIC } from '../build-brief.mjs';
import { formDocuments, lantern, torus } from './build-form.mjs';
const near = (x, y, tol = 0.001) => Number.isFinite(x) && Math.abs(x - y) <= tol;
export function bumpIntegral(n = 100000) {
  let area = 0, double = 0;
  for (let i = 0; i < n; i++) {
    const r = (i + 0.5) * 0.5 / n, slope = -0.3 * Math.PI * Math.sin(2 * Math.PI * r), second = -0.6 * Math.PI ** 2 * Math.cos(2 * Math.PI * r);
    const da = 2 * Math.PI * r * Math.sqrt(1 + slope * slope) * 0.5 / n; area += da;
    if (Math.abs(second / (1 + slope * slope) ** 1.5) >= 0.02 && Math.abs(slope / (r * Math.sqrt(1 + slope * slope))) >= 0.02) double += da;
  }
  const total = 36 - Math.PI / 4 + area;
  return { bump_skin_m2: area, total_skin_m2: total, support_bound: area / total, double_curved_share: double / total, projected_bound: Math.PI / 144 };
}
export function formMeasureCases() {
  const out = [], test = (id, ok) => out.push({ check: 'measure:form', case: id, kind: 'good', score: null, ok });
  const read = (surface, words = [], extra = {}) => measureForm({ surface, brief: { form: words, headroom_m: 2.4, ...extra } });
  const v = read(SURFACES.V3(), ['vault', 'shell', 'low']), d = read(SURFACES.D4(), ['dome', 'lantern']), hp = read(SYNTHETIC.HP(), ['free']);
  test('V3-single-ridge-vault-shell-low', near(v.form_values.single_curved_share, 1) && v.form_values.straight_ridge && Object.values(v.form).every(Boolean));
  test('V3-proportion', near(v.form_values.height_over_sqrt_footprint, 3 / Math.sqrt(54), 1e-6));
  test('D4-dome-not-lantern', d.form.dome && !d.form.lantern && near(d.form_values.synclastic_share, 1) && near(d.form_values.rotational_fit, 1));
  test('D4-top-band-area', near(d.form_values.top_share, 1 - (3.8 / 4) ** 2));
  test('HP-double-saddle-no-straight-ridge', hp.form.free && near(hp.form_values.double_curved_share, 1) && near(hp.form_values.synclastic_share, 0) && !hp.form_values.straight_ridge);
  const bx = read(SYNTHETIC.BX(), ['box']), bl = read(lantern(), ['lantern']), tr = read(torus(), ['ring']);
  test('BX-box-area-shares', bx.form.box && near(bx.form_values.wall_share, 60 / 84) && near(bx.form_values.flat_roof_share, 1) && near(bx.form_values.plan_fill, 1));
  test('BL-raised-top', bl.form.lantern && near(bl.form_values.top_share, 4 / 24, 0.002) && near(bl.form_values.lantern_drop_share, 1));
  test('TR-plan-hole', tr.form.ring && tr.form_values.handles === 1 && near(tr.form_values.courtyard_m2, 4 * Math.PI, 0.05));
  const tall = SYNTHETIC.BX(); tall.triangles = tall.triangles.map(t => t.map(([x, y, z]) => [x * 2 / 3, y, z * 4 / 3]));
  const t = read(tall, ['tall']); test('4m-box-tall', t.form.tall && near(t.form_values.height_over_sqrt_footprint, 1));
  const annular = read(formDocuments()['annular-roof'].surface, ['ring']); test('annular-open-skin-has-plan-handle', annular.form.ring && annular.form_values.handles === 1);
  const cone = read(formDocuments()['cone-recipe'].surface, ['dome', 'shell']); test('Cone-shell-not-dome', cone.form.shell && !cone.form.dome && near(cone.form_values.single_curved_share, 1));
  const integral = bumpIntegral(), samples = sampleFormSurface((u, v) => { const x = 6 * u - 3, y = 6 * v - 3, r = Math.hypot(x, y); return [x, y, 3 + (r < 0.5 ? 0.3 * Math.cos(Math.PI * r) ** 2 : 0)]; }, 256);
  const bu = curvatureShares(samples); test('BU-corrected-skin-weighting', near(bu.double_curved_share, integral.double_curved_share, 0.001) && integral.double_curved_share > integral.projected_bound && integral.support_bound < 0.026);
  test('BU-not-free-or-dome', bu.double_curved_share < 0.5 && bu.synclastic_share < 0.6);
  const base = { surface: SURFACES.V3(), brief: { form: ['vault'], openings: [{ id: 'door', kind: 'door', side: 'n' }] } }, p = measureProportion(base);
  test('M10-V3-semicircle-silhouette', near(p.rise_over_span, 0.5, 1e-8) && near(p.height_over_length, 1 / 3, 1e-8) && near(p.opening_wall_share.door, 1.89 / (9 * Math.PI / 2), 1e-5));
  const turned = measureProportion({ ...base, brief: { form: ['vault'], north_deg: 90, openings: [{ id: 'door', kind: 'door', side: 'e' }] } });
  test('M10-compass-consistent', near(turned.opening_wall_share.door, p.opening_wall_share.door, 1e-8));
  const vr = measureProportion({ surface: SURFACES.VR(), brief: { form: ['vault'] } }), dome = measureProportion({ surface: SURFACES.D4(), brief: { form: ['dome'] } });
  test('M10-VR-D4', near(vr.rise_over_span, 0.4, 1e-8) && near(dome.rise_over_span, 0.5, 1e-8));
  test('form-record-shape', recordFault({ form: { vault: true, unknown: null }, form_values: v.form_values, proportions: p }) === null);
  test('false-form-record-shapes-refused', recordFault({ form_values: { straight_ridge: 1 } }) !== null && recordFault({ proportions: { opening_wall_share: 1 } }) !== null);
  const thresholds = JSON.parse(readFileSync(new URL('../../thresholds.json', import.meta.url), 'utf8'));
  test('form-rows-zero-weight-noncritical', ['form-words', 'form-proportion'].every(id => thresholds.checks[id].weight === 0 && !thresholds.suites.architecture.critical.includes(id)));
  test('unknown-verdict-null', formVerdicts(v.form_values, ['poetic']).poetic === null);
  return out;
}
