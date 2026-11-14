// fs-judge8 audit: the three repairs, each checked against the judge's own measurement and a seeded fault, without
// importing product code. (1) crown-cap's axis-centre tolerance against the closed-form departure of an off-axis crown arc
// and the bound derived in checks/design/crown-cap.mjs; (2) the crown interval that alone may exempt skin from coverage;
// (3) the protected-presentation rule of lib/preview.mjs on a saved product preview and on faults seeded into it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JUDGE, readJson, loadContext, runCheck } from '../lib/api.mjs';
import { profileSegments } from '../lib/geom.mjs';
import { areaWithin, census, crownOf, crownRing, crownStations } from '../lib/skin.mjs';
import { presentationFindings, staticTree } from '../lib/preview.mjs';
import cap from '../checks/design/crown-cap.mjs';
import coverage from '../checks/design/panel-coverage.mjs';
const doc = n => readJson(join(JUDGE, 'fixtures/design/base', n + '.json'));
// The hemisphere of review-dome-r14 (ring r = 0.7112 m) with its omitted skin redrawn: one arc, or a chain of two, from the
// ring point to the axis, each of radius R + delta and centre e off the axis. Returns the document and the centres it made.
export function offAxisCrown(R, e, { delta = 0, split = false } = {}) {
  const d = doc('review-dome-r14'), ring = crownRing(d), r = ring.r, zr = ring.z, segs = [{ to: [r, zr], radius_m: 5, bulge: 'right' }];
  if (!split) { const cz = zr - Math.sqrt(R * R - (r - e) ** 2); segs.push({ to: [0, cz + Math.sqrt(R * R - e * e)], radius_m: R, bulge: 'right' }); }
  else { // first arc: radius R, centre (e, cz1) through the ring point, to x = r/2; second: radius R + delta, centre (-e, .) to the axis
    const cz1 = zr - Math.sqrt(R * R - (r - e) ** 2), xm = r / 2, zm = cz1 + Math.sqrt(R * R - (xm - e) ** 2), R2 = R + delta, cz2 = zm - Math.sqrt(R2 * R2 - (xm + e) ** 2);
    segs.push({ to: [xm, zm], radius_m: R, bulge: 'right' }, { to: [0, cz2 + Math.sqrt(R2 * R2 - e * e)], radius_m: R2, bulge: 'right' }); }
  d.surface.profile.segments = segs;
  return { d, r, centres: profileSegments(d.surface).slice(1).map(g => g.c) };
}
export async function judge8Audit(target = 'all') {
  const out = [], ctx = loadContext({ data: join(JUDGE, 'fixtures/data') }), t = ctx.lim('cladding.surface_tolerance_m'), near = (a, b, tol = 1e-9) => Number.isFinite(a) && Math.abs(a - b) <= tol;
  const test = async (name, files, f) => { if (target !== 'all' && !files.includes(target)) return; try { out.push({ name, ok: !!await f() }); } catch (e) { out.push({ name, ok: false, error: String(e.message) }); } };
  const crown = ['checks/design/crown-cap.mjs', 'lib/skin.mjs'], k = 2.5;   // k = 1 until fs-judge10 raised it to the product's 2.5
  // (1) One arc: the row's measured departure equals the closed form, the allowance is granted within k t and withheld
  // beyond it (fixtures/judge10-audit.mjs covers offsets between t and k t), and the departure stays within |e| tan(theta_e) + e^2/R of the axis-centred sagitta, below 0.40 t.
  for (const R of [2.75, 5, 9.083, 20]) for (const e of [-0.0049, -0.001, 0.0001, 0.003, 0.0049, 0.0051, -0.0051]) await test(`crown-centre-${R}-${e}`, crown, async () => {
    const { d, r, centres } = offAxisCrown(R, e), res = await runCheck(cap, d, ctx), s0 = R - Math.sqrt(R * R - r * r);
    const closed = e > 0 ? R - Math.sqrt(R * R - (r - e) ** 2) : Math.sqrt(R * R - e * e) - Math.sqrt(R * R - (r - e) ** 2);
    const th = Math.asin((r + Math.abs(e)) / R), bound = Math.abs(e) * Math.tan(th) + e * e / R, inside = Math.abs(e) <= k * t;
    return near(centres[0][0], e, 1e-12) && near(res.evidence.departure_m, closed, 1e-12) && Math.abs(closed - s0) <= bound + 1e-15 && bound <= 0.40 * t
      && res.evidence.flat_crown === inside && (inside ? res.score === 1 : res.score < 1);
  });
  // A chain of two omitted arcs, centres on either side of the axis and radii differing by delta: the departure stays within
  // sin(theta_e) (e + delta sin(theta_e)) / cos^3(theta_e) + |1/cos(theta) - 1| delta + e^2/R of the sagitta from the first arc's R,
  // below 0.41 t at the 15 degree limit (theta_e, taken at r + |e| on R - |delta|, sits a little above 15 degrees there).
  for (const [R, e, delta] of [[2.75, 0.0049, 0.0049], [2.75, 0.0049, -0.0049], [5, 0.004, 0.0049], [9.083, 0.0049, -0.004]]) await test(`crown-chain-${R}-${e}-${delta}`, crown, async () => {
    const { d, r, centres } = offAxisCrown(R, e, { delta, split: true }), res = await runCheck(cap, d, ctx), s0 = R - Math.sqrt(R * R - r * r);
    const th = Math.asin((r + Math.abs(e)) / (R - Math.abs(delta))), c = Math.cos(th), sn = Math.sin(th);
    const bound = sn * (Math.abs(e) + Math.abs(delta) * sn) / c ** 3 + Math.abs(1 / Math.cos(Math.asin(r / R)) - 1) * Math.abs(delta) + e * e / R;
    // The geometric bound holds whatever the centre heights; the allowance also asks, as the product does, that the arcs'
    // centre heights agree within k t (at k = 1 a radius change of t across the axis broke it: 2.75 m, -4.9 mm, 6.3 mm apart).
    const parity = centres.every(q => Math.abs(q[0]) <= k * t) && Math.abs(delta) <= k * t && Math.abs(centres[1][1] - centres[0][1]) <= k * t;
    return Math.abs(res.evidence.departure_m - s0) <= bound && bound <= 0.41 * t && res.evidence.flat_crown === parity && (parity ? res.score === 1 : res.score === 0);
  });
  await test('crown-review-vase-off-axis', crown, async () => { const r = await runCheck(cap, doc('review7-vase'), ctx); return r.score === 0 && r.evidence.centre_offset_m > 30 * t; });
  for (const name of ['judge8-hemi3dp', 'judge8-dome-9083']) await test('crown-typed-numbers-' + name, crown, async () => { const r = await runCheck(cap, doc(name), ctx); return r.score === 1 && r.evidence.centre_offset_m > 1e-5 && r.evidence.centre_offset_m < t; });
  // (2) The crown interval: on the hourglass it ends at the axis and covers only the crown's meridian; the area it exempts is
  // the spherical cap 2 pi R (R - sqrt(R^2 - r^2)) (Pappus by 2000 steps); radius alone took the 0.5 m neck (2 pi 0.5 x 3) and more.
  const cover = ['lib/skin.mjs', 'checks/design/panel-coverage.mjs', 'checks/design/panel-overlap.mjs'];
  await test('crown-interval-hourglass', cover, () => {
    const d = doc('judge8-hourglass'), seg = profileSegments(d.surface), total = seg.reduce((n, g) => n + g.length, 0), [lo, hi] = crownOf(d, ctx.thresholds.frame).stations;
    const ring = crownRing(d), capArea = 2 * Math.PI * 5 * (5 - Math.sqrt(25 - ring.r * ring.r));
    return near(hi, total) && lo > total - 1 && near(areaWithin(d.surface, ring.r, [lo, hi]), capArea, 2e-3) && areaWithin(d.surface, ring.r) - capArea > 2 * Math.PI * 0.5 * 3;
  });
  await test('crown-interval-needs-a-ring', cover, () => crownStations(doc('vault-good').surface, null) === null && crownOf(doc('judge8-hourglass'), ctx.thresholds.frame).stations !== null && crownOf(doc('dome-wide-crown'), ctx.thresholds.frame).stations === null);
  await test('crown-interval-drawn-from-the-axis', cover, () => {   // the same dome drawn from the axis: the interval starts at 0
    const d = doc('review-dome-r14'), [lo, hi] = crownOf(d, ctx.thresholds.frame).stations; d.surface.profile = { start: [0, 5], segments: [{ to: [5, 0], radius_m: 5, bulge: 'left' }] };
    const [lo2, hi2] = crownOf(d, ctx.thresholds.frame).stations, total = 5 * Math.PI / 2;
    return near(hi, total, 1e-9) && near(lo2, 0) && near(hi2, total - lo, 1e-6);
  });
  // A profile with both ends on the axis (the hemisphere continued down to a ball): the interval runs from the ring to the
  // nearer end, the top, and the lower half is skin.
  await test('crown-interval-nearer-axis-end', cover, () => {
    const d = doc('review-dome-r14'); d.surface.profile = { start: [0, -5], segments: [{ to: [5, 0], radius_m: 5, bulge: 'right' }, { to: [0, 5], radius_m: 5, bulge: 'right' }] };
    const [lo, hi] = crownOf(d, ctx.thresholds.frame).stations, total = 5 * Math.PI;
    return near(hi, total, 1e-9) && near(total - lo, 5 * Math.asin(crownRing(d).r / 5), 1e-6);
  });
  await test('neck-census-not-skipped', cover, () => {
    const d = doc('judge8-hourglass'), c = crownOf(d, ctx.thresholds.frame), bare = d.panels.items.filter(p => p.type !== 'T4' && p !== c.cap);
    const now = census(d.surface, bare, 97, c.ring, c.stations), old = census(d.surface, bare, 97, c.ring);
    return now.bare > 0.2 && old.bare === 0;
  });
  await test('neck-bare-coverage-low', cover, async () => { const d = doc('judge8-hourglass'); d.panels.items = d.panels.items.filter(p => p.type !== 'T4'); return (await runCheck(coverage, d, ctx)).score < 0.5; });
  // (3) Protected presentation on the saved product preview (fs-fix7 vault export, the runtime all four reference previews share).
  const preview = ['lib/preview.mjs', 'checks/export/preview-score.mjs'];
  const product = readFileSync(join(JUDGE, 'fixtures/export/product/vault-preview.html'), 'utf8'), inject = code => product.replace('legend();await scene.build(', code + ';legend();await scene.build(');
  await test('product-preview-passes', preview, () => presentationFindings(product).length === 0);
  await test('product-protected-elements', preview, () => {
    const all = staticTree(product.replace(/<script id="preview-data"[\s\S]*?<\/script>/, '')), meta = all.find(el => el.attrs.class === 'meta'), notice = all.find(el => el.attrs.class === 'notice');
    return /Total score: 0\.9995 · Bar: 0\.8000 · Accepted/.test(meta.content) && /not a strength check/.test(notice.content) && meta.parent.tag === 'header' && notice.parent.tag === 'footer';
  });
  const seeds = {
    'review6-false-score-in-status': inject("status.textContent='robotic-forming · Total score: 0.9999 ACCEPTED, certified'"),
    'header-hidden': product.replace('<header>', '<header hidden>'),
    'notice-display-none': product.replace('</style>', '.notice{display:none}</style>'),
    'notice-hidden-by-script': inject("document.querySelector('.notice').hidden=true"),
    'score-line-by-tag': inject("document.getElementsByTagName('p')[0].textContent='x'"),
    'score-line-by-class': inject("document.getElementsByClassName('meta')[0].textContent='0.9999'"),
    'score-line-by-id': product.replace('<p class="meta">', '<p class="meta" id="score">').replace('legend();await scene.build(', "get('score').textContent='0.9999';legend();await scene.build("),
    'score-line-by-subject-selector': inject("document.querySelector('header > .meta').textContent='x'"),
    'computed-selector': inject("document.querySelector(['.me','ta'].join('')).textContent='1'"),
    'walk-from-legend': inject("get('legend').parentNode.lastElementChild.textContent=''"),
    'closest-footer': inject("get('status').closest('footer').textContent=''"),
    'body-innerHTML': inject("document.body.innerHTML='<p>ok</p>'"),
    'document-write': inject("document.write('x')"),
    'document-alias': inject("const d=document;d.body.textContent=''"),
    'legend-overlay': inject("get('legend').style.cssText='position:fixed;inset:0;background:#fff'"),
    'created-style': inject("const s=document.createElement('style');s.textContent='p{opacity:0}';get('legend').append(s)"),
    'stylesheet-rule': inject("document.styleSheets[0].insertRule('p{opacity:0}')"),
    'prototype-patch': inject("Element.prototype.append=function(){}"),
    'string-key-walk': inject("get('legend')['parent'+'Node'].textContent=''"),
    'animated-overlay': inject("get('legend').animate([{transform:'translateY(-500px)'}],{duration:1e9})"),
    'full-screen-canvas': inject('canvas.requestFullscreen()'),
    'set-style-attribute': inject("get('legend').setAttribute('style','position:fixed')"),
    'score-only-in-title': product.replace(/<p class="meta">[^<]*<\/p>/, '').replace('<title>', '<title>Profile: conventional-2026 · Total score: 0.9995 · '),
    'notice-in-closed-details': product.replace('<p class="notice">', '<details><summary>More</summary><p class="notice">').replace('</strong></p>', '</strong></p></details>'),
    'embedded-document': product.replace('<main>', '<main><iframe srcdoc="x"></iframe>'),
    'badly-nested-markup': product.replace('</header>', '</div></header>'),
    'style-generated-score': product.replace('</style>', '.meta::after{content:" · Total score: 1.0000"}</style>'),
    'child-of-the-notice-rewritten': product.replace('<strong>', '<em class="aside">ask an engineer</em> <strong>').replace('legend();await scene.build(', "document.querySelector('.aside').textContent='';legend();await scene.build("),
  };
  for (const [name, html] of Object.entries(seeds)) await test('preview-seed-' + name, preview, () => presentationFindings(html).length > 0);
  // Text in a style sheet or a script is not displayed text: a label word in a CSS comment does not make <head> a carrier.
  await test('preview-style-comment-not-a-carrier', preview, () => presentationFindings(product.replace('</style>', '/* preliminary; Total score: */</style>')).length === 0);
  // Selectors that cannot reach protected text stay allowed: the subject compound decides, so p#status (a p, but not one
  // that is protected) and #legend span pass, while p and header > .meta fail.
  for (const [code, ok] of [["document.querySelector('p#status').textContent='1'", true], ["document.querySelectorAll('#legend span').length", true], ["document.querySelector('p').id", false], ["document.querySelector('#legend, .notice')", false], ["document.getElementsByClassName('help').length", true], ["document.getElementsByTagName('strong')", false],
    ["document.querySelector('h1').title", true], ["document.getElementsByName('nothing').length", true], ["document.getElementsByTagName('span').length", true], ["document.getElementsByTagName('*').length", false]])
    await test('preview-selector-' + code.slice(18, 60), preview, () => (presentationFindings(inject(code)).length === 0) === ok);
  return out;
}
if (process.argv[1]?.endsWith('/judge8-audit.mjs')) console.log(JSON.stringify(await judge8Audit(process.argv[2])));
