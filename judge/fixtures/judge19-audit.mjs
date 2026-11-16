// judge19-audit.mjs: sentinels for fs-judge19, run by selftest part 1.
//   stage-run      each cage stage row's run() on planted product trees (fixtures/cage-product/): the judge's stub as a product
//                  scores 1 with no advice; a wrong product scores at most bad_max and names the reference cages and the first
//                  fault; a product with no cage module reads n/a; a package's `cages` list sets the cages read
//   design-n/a     the three cage design rows read n/a on a document of another surface kind and apply to a cage
//   fixtures       the cage documents equal what fixtures/build-cage.mjs builds
//   names          the settled names of judge/CAGE-CONTRACT-NOTES.md
//   pinned         targeted wrong products, each scored on its row to four places (a share that one item moves): one cage
//                  vertex off, one lattice point off, a one-sided normal tilted 1e-4 rad beside a sharp irregular corner, a
//                  normal refused on one face, a volume 0.5 % high; and the planted wrong product on every row
import { join } from 'node:path';
import { JUDGE, loadContext, readJson, runCheck } from '../lib/api.mjs';
import { cageProbes, faceLimitKey, irregularKind, IRREGULAR_KINDS, VERTEX_CLASSES } from '../lib/cage.mjs';
import { regularBicubic } from '../checks/stage/cage-regular-bicubic.mjs';
import { limitMask } from '../checks/stage/cage-limit-mask.mjs';
import { normalAgreement } from '../checks/stage/cage-normal-agreement.mjs';
import { convergence } from '../checks/stage/cage-convergence.mjs';
import { watertight } from '../checks/stage/cage-watertight.mjs';
import { cageFixtureErrors } from './build-cage.mjs';
const ROWS = ['cage-regular-bicubic', 'cage-limit-mask', 'cage-normal-agreement', 'cage-convergence', 'cage-watertight'], CAGES = ['torus-6x4', 'box-3-2-1-open-bottom'];
const tilt = n => { const m = [n[0] + 1e-4, n[1], n[2]], l = Math.hypot(...m); return m.map(x => x / l); };
export async function products() {
  const stub = cageProbes(), bad = (await import('./cage-product/bad/packages/core/src/modules/cage/module.ts')).default.probes;
  const near = at => Math.min(...[[0, 0], [1, 0], [1, 1], [0, 1]].map(c => Math.max(Math.abs(at[0] - c[0]), Math.abs(at[1] - c[1])))) < 1e-3;
  const list = [
    { name: 'one-vertex-off', row: 'cage-limit-mask', f: limitMask, cages: CAGES, probes: { ...stub, 'cage.vertex': i => { const v = stub['cage.vertex'](i); return i.vertex === 0 ? { ...v, p: v.p.map(x => x + 1e-6) } : v; } } },
    { name: 'one-lattice-point-off', row: 'cage-regular-bicubic', f: regularBicubic, cages: CAGES, probes: { ...stub, 'cage.point': i => { const p = stub['cage.point'](i); return i.at[0] === 0.5 && i.at[1] === 0.5 && /-0-0$/.test(i.face) ? p.map(x => x + 1e-6) : p; } } },
    { name: 'one-lattice-point-off', row: 'cage-convergence', f: convergence, cages: CAGES, probes: { ...stub, 'cage.point': i => { const p = stub['cage.point'](i); return i.at[0] === 0.5 && i.at[1] === 0.5 && /-0-0$/.test(i.face) ? p.map(x => x + 1e-6) : p; } } },
    { name: 'one-sided-normal-tilted', row: 'cage-normal-agreement', f: normalAgreement, cages: ['box-3-3-2-skylight'], probes: { ...stub, 'cage.normal': i => { const n = stub['cage.normal'](i); return i.face === 'top-1-0' && near(i.at) ? tilt(n) : n; } } },
    { name: 'normal-refused-on-one-face', row: 'cage-normal-agreement', f: normalAgreement, cages: CAGES, probes: { ...stub, 'cage.normal': i => { if (i.face === 'top-0-0') throw Error('no normal'); return stub['cage.normal'](i); } } },
    { name: 'volume-half-a-percent-high', row: 'cage-watertight', f: watertight, cages: ['torus-6x4', 'box-3-2-1'], probes: { ...stub, 'cage.measure': i => { const m = stub['cage.measure'](i); return { ...m, volume_m3: m.volume_m3 * 1.005 }; } } },
  ];
  for (const row of ROWS) list.push({ name: 'planted-wrong-product', row, f: { 'cage-regular-bicubic': regularBicubic, 'cage-limit-mask': limitMask, 'cage-normal-agreement': normalAgreement, 'cage-convergence': convergence, 'cage-watertight': watertight }[row], cages: CAGES, probes: bad });
  return list;
}
// Scores measured on 16 Nov 2026 (fs-judge19): each is a cage's share through the ramp from bad_share to 1, blended over the
// cages, so one item more or less, a changed tolerance or a changed blend moves it.
// fs-judge20 (review s14 finding 6) re-pinned three: regular-bicubic reads three off-lattice points per regular face too (0.9918
// to 0.9921); cage-normal-agreement compares each normal with the judge's own at the same parameter, so the 1e-4 rad tilt within
// 1e-3 of a sharp corner is read at 2^-10 and 2^-12 along the diagonals there, each exponent its own share (0.2857 to 0), and the torus, which has no
// irregular vertex, now counts through its interior normals, so a refused face on the open box scores 0 there and the blend
// over the two cages is 0.2.
const PINNED = { 'cage-limit-mask:one-vertex-off': 0.1061, 'cage-regular-bicubic:one-lattice-point-off': 0.9921, 'cage-convergence:one-lattice-point-off': 0.7933,
  'cage-normal-agreement:one-sided-normal-tilted': 0, 'cage-normal-agreement:normal-refused-on-one-face': 0.2, 'cage-watertight:volume-half-a-percent-high': 0,
  ...Object.fromEntries(ROWS.map(row => [`${row}:planted-wrong-product`, 0])) };
export async function judge19Audit() {
  const thresholds = readJson(join(JUDGE, 'thresholds.json')), out = [], ok = (name, pass) => out.push({ name, ok: !!pass }), tree = k => join(JUDGE, 'fixtures', 'cage-product', k);
  for (const id of ROWS) {
    const row = (await import(`../checks/stage/${id}.mjs`)).default, ctx = { params: thresholds.checks[id].params, thresholds }, pkg = cages => ({ checks: { [id]: { cages } } });
    const good = await row.run({ root: tree('good'), package: pkg(CAGES) }, ctx), bad = await row.run({ root: tree('bad'), package: pkg(CAGES) }, ctx), plain = await row.run({ root: tree('plain'), package: pkg(CAGES) }, ctx);
    const one = await row.run({ root: tree('good'), package: pkg(['torus-6x4']) }, ctx);
    ok(`${id}:good-product`, good?.score === 1 && good.fix === '' && good.evidence.cages === 2 && good.evidence.items > 0 && good.evidence.below_1.length === 0 && good.evidence.first === null);
    ok(`${id}:wrong-product`, bad && bad.score <= thresholds.fixtures.bad_max && /REFERENCE_CAGES/.test(bad.fix) && bad.evidence.below_1.length > 0 && /=0\.\d{3}$/.test(bad.evidence.below_1[0]) && typeof bad.evidence.first === 'string' && bad.fix.includes(bad.evidence.first.slice(0, 20)));
    ok(`${id}:no-cage-module`, plain === null);
    ok(`${id}:package-cages`, one?.evidence.cages === 1);   // fs-judge20: cage-normal-agreement reads the torus too (interior normals)
  }
  const ctx = loadContext({ data: join(JUDGE, 'fixtures', 'data') }), vault = readJson(join(JUDGE, 'fixtures', 'design', 'base', 'vault-good.json')), torus = readJson(join(JUDGE, 'fixtures', 'design', 'base', 'cage-torus.json'));
  for (const id of ['cage-honest', 'cage-inputs', 'cage-curvature-flagged']) { const row = (await import(`../checks/design/${id}.mjs`)).default;
    ok(`${id}:not-applicable`, (await runCheck(row, vault, ctx)).status === 'n/a' && (await runCheck(row, torus, ctx)).status === 'ok'); }
  const stale = cageFixtureErrors(); ok(`cage-fixtures-current${stale.length ? ':' + stale.join(',') : ''}`, !stale.length);
  ok('names', VERTEX_CLASSES.join() === 'smooth-regular,sharp-regular,irregular' && IRREGULAR_KINDS.join() === 'smooth,dart,crease,corner' && [0, 1, 2, 3, 7].map(irregularKind).join() === 'smooth,dart,crease,corner,corner'
    && faceLimitKey({ box_m: [1, 1, 1] }) === 'divisions' && faceLimitKey({ extrude: [] }) === 'extrude');
  for (const p of await products()) { let score = null; try { score = p.f(p.probes, { cages: p.cages, params: thresholds.checks[p.row].params, mix: thresholds.aggregation })?.score ?? null; } catch { /* a row that throws fails its pin */ }
    const want = PINNED[`${p.row}:${p.name}`]; ok(`${p.row}:${p.name}`, score !== null && want !== undefined && Math.abs(score - want) <= 1e-4); }
  return out;
}
