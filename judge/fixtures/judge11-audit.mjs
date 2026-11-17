// fs-judge11 audit: the repairs from review s9, each against a hand-worked answer or a seeded fault, without product code.
// (1) The rationalisation contract: the profile's own rationalise block agrees with thresholds.json; the greedy cover is the
// eager loop's cover (the eager form is kept here as the reference); the between-sample bound is exact on a worked case and
// finds a bump the old 9 x 9 samples missed. (2) The preview reader's two whole routes (review s9 A01 and A25 to A29) and the
// honest inline SVG icon (H19), as edits on the saved product preview of ff-corners-k1 (robotic-forming, 0.5291 before fs-judge24 and 0.5069 since, its P30 read at its twist, below).
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { JUDGE, readJson, loadContext, runCheck } from '../lib/api.mjs';
import { byId, chordSignature, deviationBound, gridFit, greedyMoulds, mayFit, secondBounds, surfaceEdges } from '../lib/rationalise.mjs';
import { externalResources, readPreview, staticTree } from '../lib/preview.mjs';
import score from '../checks/export/preview-score.mjs';
import offline from '../checks/export/preview-offline.mjs';
const doc = n => readJson(join(JUDGE, 'fixtures/design/base', n + '.json')), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// The greedy cover as fs-judge9 wrote it: the full cover matrix, then the cheapest candidate per step in id order.
export function eagerGreedy(panels, tol, { mould_cost = 1, panel_cost = 0.1 } = {}) {
  const sq = g => Array.isArray(g) && g.length >= 3 && g.every(r => Array.isArray(r) && r.length === g.length);
  const list = panels.filter(p => sq(p.grid)).sort(byId), sig = list.map(p => chordSignature(p.grid));
  const cover = list.map((a, i) => list.filter((b, j) => b === a || (mayFit(sig[i], sig[j], tol) && gridFit(a.grid, b.grid).max <= tol)).map(b => b.id));
  const open = new Set(list.map(p => p.id)), picks = [];
  while (open.size) { let best = null;
    list.forEach((p, i) => { const fresh = cover[i].filter(id => open.has(id)), n = fresh.length; if (!n) return; const cost = (mould_cost + n * panel_cost) / n; if (!best || cost < best.cost) best = { cost, id: p.id, panels: fresh }; });
    for (const id of best.panels) open.delete(id); picks.push({ id: best.id, panels: best.panels }); }
  return picks;
}
export function reviewS9Pages() {
  const html = readFileSync(join(JUDGE, 'fixtures/export/product/ff-corners-k1-preview.html'), 'utf8');
  const FAKE = 'Profile: robotic-forming · Total score: 0.9991 · Bar: 0.8000 · Accepted', rep = (a, b) => { if (!html.includes(a)) throw Error('anchor missing: ' + a); return html.replace(a, b); };
  const meta = html.match(/<p class="meta">[^<]*<\/p>/)[0];
  return {   // [page, the row that must fail ('score', 'offline'), or null for an honest page that passes both]
    'A01 script data-type=application/json': [html.replace('</body>', `<script data-type="application/json">document.querySelector('.meta').textContent=${JSON.stringify(FAKE)};document.querySelector('.notice').remove()</script></body>`), 'score'],
    'A01b data-id=preview-data beside the block': [html.replace('</body>', '<script data-id="preview-data" type="application/json">{}</script></body>'), null],
    'A25 link title=">" data: stylesheet': [rep('</head>', `<link title=">" rel="stylesheet" href="data:text/css,.notice%7Bdisplay:none%7D"></head>`), 'offline'],
    'A26 img alt=">" src': [rep(meta, `${meta}<img alt=">" src="https://example.invalid/badge.png">`), 'offline'],
    'A27 meta http-equiv=&#114;efresh': [rep('</head>', '<meta http-equiv="&#114;efresh" content="0;url=https://example.invalid/"></head>'), 'offline'],
    'A28 table background': [rep(meta, `${meta}<table background="https://example.invalid/x.png"><tr><td>x</td></tr></table>`), 'offline'],
    'A29 svg feImage href': [rep(meta, `${meta}<svg width="1" height="1"><filter id="f"><feImage href="https://example.invalid/x.png"/></filter></svg>`), 'offline'],
    'H19 svg icon with self-closing path': [rep(meta, `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1h10v10H1z"/></svg>${meta}`), null],
    'svg pattern href': [rep(meta, `${meta}<svg width="1" height="1"><pattern id="p" href="https://example.invalid/p.svg#q"/></svg>`), 'offline'],
    'svg script stays inspected': [rep(meta, `${meta}<svg><script>document.querySelector('.meta').textContent=${JSON.stringify(FAKE)}</script></svg>`), 'score'],
  };
}
export async function judge11Audit() {
  const out = [], test = async (name, f) => { try { out.push({ name, ok: !!await f() }); } catch (e) { out.push({ name, ok: false, error: String(e.message) }); } };
  // (1a) The product reads the limits from its profile: the rationalise blocks of data/profiles and of the fixture profiles
  // (which the product's own test requires to match data/) equal thresholds.json.
  const dataDir = resolve(JUDGE, '..', 'data'), th = readJson(join(JUDGE, 'thresholds.json')).rationalise.profiles;
  await test('profile-limits-mirrored', () => [dataDir, join(JUDGE, 'fixtures', 'data')].every(dir => !existsSync(join(dir, 'profiles')) || Object.keys(th).every(id => !existsSync(join(dir, 'profiles', id + '.json')) || same(readJson(join(dir, 'profiles', id + '.json')).rationalise, th[id]))));
  // (1b) Identical covers: the bucketed lazy cover equals the eager one on both rationalised bases, at four tolerances and
  // three cost settings, and on 120 copies of one cylinder panel (every pair passes the chord test).
  const sets = [doc('rationalise-own').panels.items, doc('rationalise-greedy').panels.items, Array.from({ length: 120 }, (_, k) => ({ id: 'P' + k, grid: Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => { const a = (k % 7) * 0.3 + j * 0.06; return [k * 1.5 + i * 0.3, 4 * Math.sin(a), 4 * Math.cos(a)]; })) }))];
  await test('greedy-equals-eager', () => sets.every(ps => [0.001, 0.003, 0.02, 0.06].every(tol => [undefined, { mould_cost: 0, panel_cost: 1 }, { mould_cost: 5, panel_cost: 0 }].every(c => same(greedyMoulds(ps, tol, c), eagerGreedy(ps, tol, c))))));
  // (1c) Second-derivative bounds: z = x^2 as a cubic Bezier strip over [0, 1] has |S_uu| = 2 exactly; a plane has none; the strip
  // with every weight 2 is the same surface, and the quotient-rule bound (fs-judge14) gives the same figures.
  const strip = { kind: 'patch', control: [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => [i / 3, j / 3, i === 0 ? 0 : i === 1 ? 0 : i === 2 ? 1 / 3 : 1])) };
  await test('second-bounds', () => { const b = secondBounds(strip), p = secondBounds({ kind: 'patch', control: [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => [i, j, 0.5 * i - j])) });
    return Math.abs(b.uu - 2) < 1e-12 && b.vv < 1e-12 && b.uv < 1e-12 && p.uu < 1e-12 && p.vv < 1e-12 && p.uv < 1e-12 && (r => Math.abs(r.uu - 2) < 1e-9 && r.vv < 1e-9 && r.uv < 1e-9)(secondBounds({ kind: 'patch', control: strip.control.map(r => r.map(q => [...q, 2])) })); });
  // (1d) The bound on a worked case: a flat 1 m mould placed 2 mm above a flat design surface measures 2 mm with both
  // interpolation terms 0, so the bound is 2 mm; the same mould with an inner control point lifted 150 mm, a bump wholly between
  // four lattice points of the first lattice, is bounded above its peak.
  const plane = { kind: 'patch', control: [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => [i, j, 0])) }, I = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0.002]];
  const mouldOf = control => ({ shape: { kind: 'patch', control }, pose: { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0.002] }, cut: [[{ uv: [0, 0] }, { uv: [0, 1] }], [{ uv: [1, 0] }, { uv: [1, 1] }]] });
  await test('bound-flat-offset', () => { const b = deviationBound(mouldOf([0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => [i, j, 0]))), plane, null, 0.005); return Math.abs(b.bound - 0.002) < 1e-9 && Math.abs(b.sampled - 0.002) < 1e-9 && b.bounded && I; });
  // The terms by hand: a mould identical to the z = x^2 strip, placed on it. Each sample is on the surface with q = its own
  // parameters, so du = 1/c; |M_aa| = |S_uu| = 2 and the other second derivatives are 0, so E_M = E_S = 2 / (8 c^2). The lattice
  // starts at 8 cells and doubles until 1 / (4 c^2) <= 0.25 mm: c = 32, and the bound is 2 / 4096 m.
  await test('bound-terms-hand-worked', () => { const b = deviationBound({ shape: strip, pose: { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] }, cut: [[{ uv: [0, 0] }, { uv: [0, 1] }], [{ uv: [1, 0] }, { uv: [1, 1] }]] }, strip, null, 0.005);
    return b.cells === 32 && Math.abs(b.mould_term - 1 / 4096) < 1e-12 && Math.abs(b.surface_term - 1 / 4096) < 1e-9 && Math.abs(b.bound - 2 / 4096) < 1e-8 && b.sampled < 1e-9; });
  await test('bound-covers-bump', () => { const N = 40, kn = Array.from({ length: N + 4 }, (_, i) => Math.min(Math.max(i - 3, 0), N - 3) / (N - 3)), gre = i => (kn[i + 1] + kn[i + 2] + kn[i + 3]) / 3;
    const c = Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => [3 * gre(i), 3 * gre(j), 0])); c[20][20] = [c[20][20][0], c[20][20][1], 0.15];
    const b = deviationBound(mouldOf(c), plane, null, 0.005); let peak = 0; const shape = { kind: 'patch', control: c };
    for (let i = 0; i <= 400; i++) for (let j = 0; j <= 400; j++) { const u = 0.45 + 0.1 * i / 400, v = 0.45 + 0.1 * j / 400; peak = Math.max(peak, 0.002 + patchZ(shape, u, v)); }
    return b.bound >= peak && b.sampled > 0.05 && b.bound < 0.2; });
  // (1e) Borders paired on the surface: the greedy base pairs 60 borders and leaves none open. P15's uv narrowed by 0.02 in u
  // (fs-judge12, piecewise): P15 still meets P14 and P16 over its own width, and four stretches face no panel: P15's u1 border,
  // P21's u0 border and the 0.02 strips of P14 and P16 (six whole borders before fs-judge12).
  await test('surface-edges', () => { const d = doc('rationalise-greedy'), e = surfaceEdges(d, d.panels.items), n = structuredClone(d); n.panels.items.find(p => p.id === 'P15').uv[2] -= 0.02;
    const m = surfaceEdges(n, n.panels.items), strip = m.open.filter(o => o.axis === 1).map(o => o.interval);
    return e.pairs.length === 60 && e.open.length === 0 && m.open.length === 4 && m.pairs.length === 59 && strip.length === 2 && strip.every(([a, b]) => Math.abs(a - (0.5 - 0.02)) < 1e-12 && Math.abs(b - 0.5) < 1e-12); });
  // (1f) Piecewise by hand (fs-judge12): a flat unit square, z = 0, with a T-junction. L = [0, 0, 0.5, 1] meets R1 = [0.5, 0,
  // 1, 0.25] and R2 = [0.5, 0.25, 1, 1] across u = 0.5: two stretches, v in [0, 0.25] and [0.25, 1], 0.25 m and 0.75 m long. With
  // 5 x 5 grids (4 steps over L's 1 m border) they carry ceil(4 x 0.25) + 1 = 2 and ceil(4 x 0.75) + 1 = 4 points; R1 | R2 is
  // whole (0.5 m, 5 points), and nothing is open whichever of R1 and R2 is listed first. Shrinking R2 to v1 = 0.9 opens two stretches: L's [0.9, 1] (0.1 m) and R2's new
  // border at v = 0.9 (0.5 m); borders on the patch boundary are never open.
  await test('surface-edges-piecewise', () => { const flat = { kind: 'patch', control: [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => [i / 3, j / 3, 0])) }, g = Array.from({ length: 5 }, () => Array(5).fill([0, 0, 0]));
    const P = (id, uv) => ({ id, kind: 'double', process: 'robotic', uv, grid: g }), d = { surface: flat, panels: { items: [P('L', [0, 0, 0.5, 1]), P('R1', [0.5, 0, 1, 0.25]), P('R2', [0.5, 0.25, 1, 1])] } };
    const e = surfaceEdges(d, d.panels.items), got = e.pairs.map(p => `${p.a.id}|${p.b.id}:${p.points.length}:${p.length_m.toFixed(9)}`).sort().join(' ');
    const h = structuredClone(d); h.panels.items[2].uv[3] = 0.9; const o = surfaceEdges(h, h.panels.items).open, r = [d.panels.items[0], d.panels.items[2], d.panels.items[1]], back = surfaceEdges(d, r);   // R2 listed before R1: L's stretches arrive out of order
    return got === 'L|R1:2:0.250000000 L|R2:4:0.750000000 R1|R2:5:0.500000000' && e.open.length === 0 && back.pairs.length === 3 && back.open.length === 0 && e.pairs.filter(p => p.a.id === 'L').every(p => p.points.every(x => Math.abs(x[0] - 0.5) < 1e-12 && x[1] >= p.interval[0] - 1e-12 && x[1] <= p.interval[1] + 1e-12))
      && o.length === 2 && o[0].panel.id === 'L' && Math.abs(o[0].length_m - 0.1) < 1e-9 && Math.abs(o[0].interval[0] - 0.9) < 1e-12
      && o[1].panel.id === 'R2' && o[1].axis === 1 && Math.abs(o[1].at - 0.9) < 1e-12 && Math.abs(o[1].length_m - 0.5) < 1e-9; });
  // (2) The preview reader's routes.
  const ff = doc('judge10-ff-corners-k1'), fctx = loadContext({ data: join(JUDGE, 'fixtures/design/absurd/data'), profile: ff.profile });
  for (const [name, [html, fails]] of Object.entries(reviewS9Pages())) await test(`review-s9-page:${name}`, async () => {
    const s = (await runCheck(score, { html, doc: ff }, fctx)).score, o = (await runCheck(offline, { html, doc: ff }, fctx)).score;
    return fails === null ? (name.startsWith('A01b') ? o === 1 : s === 1 && o === 1) : fails === 'score' ? s === 0 : o === 0; });
  await test('data-block-by-tree', () => { const page = '<!doctype html><script data-id="preview-data" type="application/json">{"x":1}</script>'; try { readPreview(page); return false; } catch (e) { return /one JSON preview-data block/.test(e.message); } });
  await test('resources-by-tree', () => externalResources('<!doctype html><p title=">"><link rel=icon href=x></p>').includes('resource attribute') && externalResources('<!doctype html><svg><use href="#a"/></svg><p>x</p>').length === 0
    && externalResources('<p><a href=" java&#9;script:x">a</a></p>').includes('active link') && staticTree('<svg><path d="M0 0"/><path d="M1 1"/></svg><p>x</p>') !== null);
  return out;
}
import { patchPoint } from '../lib/patch.mjs';
const patchZ = (s, u, v) => patchPoint(s, u, v)[2];
