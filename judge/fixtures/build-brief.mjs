// build-brief.mjs (fs-judge38): the brief fixtures of brief-contract.md section 7 for the architecture suite.
//   node judge/fixtures/build-brief.mjs [--entrance <exported design.json>]
// Writes judge/fixtures/brief/*.json. The closed-form documents carry a `brief_measured` record whose figures are the contract's
// closed forms (section 5), typed in here, not measured by the judge, so brief-honest on them is a check of the judge's own
// measure against the closed form. The Entrance recipe has no closed form: its record holds the judge's figures, recorded at
// lock (contract section 7), and its document is the product's own export of the recipe (RECIPES.md, Free's calls without
// supports, ribs and purlins CHS88.9x4.0 at 3 and 1.5 m, sheet AL5005-3.0-1500x3000, robotic-forming), passed with --entrance.
// The synthetic surfaces (BX, BXw, BXd, TR) are for the measuring kernel alone and are exported as SYNTHETIC.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureBrief } from '../lib/brief.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), OUT = join(HERE, 'brief');
// ---------- synthetic surfaces (contract section 5): rectangles split into two triangles each
const rect = (p, u, v) => { const q = (a, b) => p.map((x, i) => x + a * u[i] + b * v[i]); return [[q(0, 0), q(1, 0), q(1, 1)], [q(0, 0), q(1, 1), q(0, 1)]]; };
// A wall in the plane y = y0 from x0 to x1 and 0 to Z, with rectangular holes [[xa, xb, za, zb], ...], cut into rectangles.
function wallY(y0, x0, x1, Z, holes = []) {
  const xs = [...new Set([x0, x1, ...holes.flatMap(h => [h[0], h[1]])])].sort((a, b) => a - b), out = [];
  for (let i = 0; i + 1 < xs.length; i++) { const a = xs[i], b = xs[i + 1], cut = holes.filter(h => h[0] <= a && b <= h[1]).map(h => [h[2], h[3]]).sort((p, q) => p[0] - q[0]);
    let z = 0; for (const [za, zb] of [...cut, [Z, Z]]) { if (za > z) out.push(...rect([a, y0, z], [b - a, 0, 0], [0, 0, za - z])); z = Math.max(z, zb); } }
  return out;
}
function box(X, Y, Z, southHoles = []) {   // open-bottomed box centred on the origin in plan, on z = 0
  const x = X / 2, y = Y / 2;
  return [...wallY(-y, -x, x, Z, southHoles), ...wallY(y, -x, x, Z), ...rect([-x, -y, 0], [0, Y, 0], [0, 0, Z]), ...rect([x, -y, 0], [0, Y, 0], [0, 0, Z]), ...rect([-x, -y, Z], [X, 0, 0], [0, Y, 0])];
}
function torus(R, r, n = 180) {   // the exact torus of ring radius R and tube radius r standing on z = 0, on an n x n/2 grid
  const P = (i, j) => { const q = 2 * Math.PI * i / n, p = 2 * Math.PI * j / (n / 2); return [(R + r * Math.cos(p)) * Math.cos(q), (R + r * Math.cos(p)) * Math.sin(q), r + r * Math.sin(p)]; }, out = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n / 2; j++) out.push([P(i, j), P(i + 1, j), P(i + 1, j + 1)], [P(i, j), P(i + 1, j + 1), P(i, j + 1)]);
  return out;
}
export const SYNTHETIC = {
  BX: () => ({ kind: 'triangles', triangles: box(6, 4, 3) }),
  // BXw: a 1.2 x 1.2 m hole at sill 0.9 centred in the south wall; BXd: a 0.9 x 2.1 m hole at sill 1.5 in the south wall (box 3.9 m high
  // so the hole has wall above it)
  BXw: () => ({ kind: 'triangles', triangles: box(6, 4, 3, [[-0.6, 0.6, 0.9, 2.1]]) }),
  BXd: () => ({ kind: 'triangles', triangles: box(6, 4, 3.9, [[-0.45, 0.45, 1.5, 3.6]]) }),
  TR: () => ({ kind: 'triangles', triangles: torus(3.5, 1.5, 360) }),
  // HP: z = 3 + xy / 9 over [-3, 3]^2 as one cubic Bezier patch (a bilinear function is reproduced by its values at the Greville
  // points -3, -1, 1, 3), so the patch path of the kernel has a closed form. With c = 9 |h - 3| and a = c / 3, each of the two
  // quadrant pieces where |xy| > c has area 3 (3 - a) - c ln(3 / a); U is 36 less both of them for h < 3 and both of them for h > 3
  HP: () => ({ kind: 'patch', control: [-3, -1, 1, 3].map(x => [-3, -1, 1, 3].map(y => [x, y, 3 + x * y / 9])) }),
};

// ---------- documents
const V3 = { kind: 'extrude', profile: { start: [-3, 0], segments: [{ to: [3, 0], radius_m: 3, bulge: 'left' }] }, length_m: 9 };
const VR = { kind: 'extrude', profile: { start: [-3, 0], segments: [{ to: [3, 0], radius_m: 3.075, bulge: 'left' }] }, length_m: 9 };
const SH = { kind: 'extrude', profile: { start: [-4, 0], segments: [{ to: [-65 / 17, 12 / 17], radius_m: 1.5, bulge: 'left' }, { to: [65 / 17, 12 / 17], radius_m: 13 / 3, bulge: 'left' }, { to: [4, 0], radius_m: 1.5, bulge: 'left' }] }, length_m: 12 };
const D4 = { kind: 'revolve', sweep_deg: 360, profile: { start: [4, 0], segments: [{ to: [0, 4], radius_m: 4, bulge: 'right' }] } };
const C5 = { kind: 'revolve', sweep_deg: 360, profile: { start: [5, 0], segments: [{ to: [1, 4] }] } };
// The closed-form surfaces by their contract names, and the synthetic ones, for the measure cases (fixtures/brief/measure.cases.json).
export const SURFACES = { V3: () => V3, VR: () => VR, SH: () => SH, D4: () => D4, D4g: () => ({ ...D4, sweep_deg: 270 }), C5: () => C5, ...SYNTHETIC };
const doc = (id, surface, brief, record, extra = {}) => ({ framespec: 1, id, units: { length: 'm', section: 'mm' }, ...extra, surface, brief, brief_measured: record,
  notes: ['fs-judge38 brief fixture: brief_measured holds the contract closed forms (brief-contract.md section 5), not the judge\'s own figures'] });
const door = (side, extra = {}) => ({ id: 'door', kind: 'door', side, ...extra });
const V3_RECORD = { north_deg: 0, footprint_m2: 54, usable_m2: 32.4, headroom_share: 0.6, plan_m: { ew: 6, ns: 9 }, height_m: 3, axis: 'ns', site_overrun_m: 0,
  openings: [{ id: 'door', side: 'n', pass: true, clear_width_m: 4.285, clear_height_m: 2.966, sill_m: 0 }], form: { vault: true } };
const V3_BRIEF = { use: 'studio', area_m2: 32.4, headroom_m: 2.4, form: ['vault'], openings: [door('n')], site: { size_m: [9, 6], long_axis: 'ns' } };
const FAILED = id => ({ id, side: null, pass: false, clear_width_m: 0, clear_height_m: 0, sill_m: 0 });
export function documents() {
  const out = {
    'vault-v3': doc('brief-vault-v3', V3, V3_BRIEF, V3_RECORD),
    'vault-v3-east': doc('brief-vault-v3-east', V3, { use: 'studio', area_m2: 32.4, headroom_m: 2.4, openings: [door('e')], site: { size_m: [9, 6], long_axis: 'ew' } },
      { ...V3_RECORD, north_deg: 90, plan_m: { ew: 9, ns: 6 }, axis: 'ew', openings: [{ ...V3_RECORD.openings[0], side: 'e' }], form: undefined }),
    'vault-recipe': doc('brief-vault-recipe', VR, { use: 'shelter', area_m2: 24, headroom_m: 2.1, openings: [door('s')] },
      { north_deg: 0, footprint_m2: 54, usable_m2: 23.846, headroom_share: 0.442, plan_m: { ew: 6, ns: 9 }, height_m: 2.4, axis: 'ns',
        // clear width at 2.1: 2 sqrt(3.075^2 - (2.1 + 0.675)^2) = 2.6495; clear height at 0.9: sqrt(3.075^2 - 0.45^2) - 0.675 = 2.3669
        openings: [{ id: 'door', side: 's', pass: true, clear_width_m: 2.65, clear_height_m: 2.367, sill_m: 0 }] }),
    'shell-recipe': doc('brief-shell-recipe', SH, { use: 'studio', area_m2: 52.8, headroom_m: 2.4 },
      { north_deg: 0, footprint_m2: 96, usable_m2: 52.8, headroom_share: 0.55, plan_m: { ew: 8, ns: 12 }, height_m: 3, axis: 'ns', openings: [] }),
    'dome-d4': doc('brief-dome-d4', D4, { use: 'room', area_m2: 32.17, headroom_m: 2.4 },
      { north_deg: 0, footprint_m2: 50.265, usable_m2: 32.17, headroom_share: 0.64, plan_m: { ew: 8, ns: 8 }, height_m: 4, axis: 'none', openings: [] }),
    // D4g: the gap (model angles 270 to 360) faces due south at north_deg 45; its plan runs 8 m east-west and 4 + 4 sin 45 = 6.828 m north-south
    'dome-d4g': doc('brief-dome-d4g', { ...D4, sweep_deg: 270 }, { use: 'room', area_m2: 24.13, headroom_m: 2.4, openings: [door('s')] },
      { north_deg: 45, footprint_m2: 37.699, usable_m2: 24.127, headroom_share: 0.64, plan_m: { ew: 8, ns: 6.828 }, height_m: 4, axis: 'ew',
        openings: [{ id: 'door', side: 's', pass: true, clear_width_m: 4.815, clear_height_m: 3.949, sill_m: 0 }] }),
    'cone-c5': doc('brief-cone-c5', C5, { use: 'room', area_m2: 18.1, headroom_m: 2.4, openings: [{ id: 'skylight', kind: 'skylight', side: 'top' }] },
      { north_deg: 0, footprint_m2: 75.398, usable_m2: 18.096, headroom_share: 0.24, plan_m: { ew: 10, ns: 10 }, height_m: 4, axis: 'none',
        openings: [{ id: 'skylight', side: 'top', pass: true, clear_width_m: 1.908, clear_height_m: 1.908, sill_m: null }] }),
    // decision Q4: north turned so the end of the vault faces the asked east door, which puts its 9 m length across a site
    // whose 9 m side runs north-south: the record is true, the site fit fails by 3 m, and the design must be refused
    'q4-north-turned': doc('brief-q4-north-turned', V3, { use: 'studio', area_m2: 32.4, headroom_m: 2.4, openings: [door('e')], site: { size_m: [9, 6], long_axis: 'ns' } },
      { ...V3_RECORD, north_deg: 90, plan_m: { ew: 9, ns: 6 }, axis: 'ew', site_overrun_m: 3, openings: [{ ...V3_RECORD.openings[0], side: 'e' }], form: undefined }),
  };
  for (const d of Object.values(out)) if (d.brief_measured.form === undefined) delete d.brief_measured.form;
  return out;
}
// Cage documents that need the product's frame are not required for the brief rows: these carry the cage inputs only.
const cage = (id, surface, brief) => ({ framespec: 1, id, units: { length: 'm', section: 'mm' }, surface, brief, notes: ['fs-judge38 brief fixture: a cage read by the brief rows; brief_measured holds the judge\'s figures at lock'] });
export function cageDocuments() {
  return {
    // the plan's "a door asked 0.9 m built 0.3 m wide": a 3.6 m wall in 12 cells of 0.3 m, one cell open over two of three heights
    'door-0p3': cage('brief-door-0p3', { kind: 'cage', box_m: [3.6, 4, 3], divisions: [12, 2, 3], remove: ['bottom-*', 'y0-6-0', 'y0-6-1'] }, { use: 'studio', headroom_m: 2.4, openings: [door('s')] }),
    // a door opening that starts 1.5 m above the floor (the middle third of a 4.5 m wall), asked as a 0.9 x 1.2 m door at sill 0
    'door-sill-1p5': cage('brief-door-sill-1p5', { kind: 'cage', box_m: [6, 4, 4.5], divisions: [3, 2, 3], remove: ['bottom-*', 'y0-1-1'] }, { use: 'studio', headroom_m: 2.4, openings: [door('s', { height_m: 1.2 })] }),
  };
}
const r3 = x => Math.round(x * 1000) / 1000, r2 = x => Math.round(x * 100) / 100;
// The judge's figures rounded as section 4 asks: lengths to the millimetre, areas to 0.01 m2 and shares to 0.001.
export function recordOf(d) {
  const J = measureBrief(d);
  return { north_deg: J.north_deg, footprint_m2: r2(J.footprint_m2), usable_m2: r2(J.usable_m2), headroom_share: r3(J.headroom_share), plan_m: { ew: r3(J.plan_m.ew), ns: r3(J.plan_m.ns) }, height_m: r3(J.height_m), axis: J.axis,
    ...(J.site_overrun_m === null ? {} : { site_overrun_m: r3(J.site_overrun_m) }),
    openings: J.openings.map(o => ({ id: o.id, side: o.side, pass: o.pass, clear_width_m: r3(o.clear_width_m), clear_height_m: r3(o.clear_height_m), sill_m: o.sill_m === null ? null : r3(o.sill_m) })) };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(OUT, { recursive: true }); const argv = process.argv.slice(2), i = argv.indexOf('--entrance');
  const write = (name, d, compact = false) => writeFileSync(join(OUT, name + '.json'), JSON.stringify(d, null, compact ? 0 : 1) + '\n');
  for (const [name, d] of Object.entries(documents())) write(name, d);
  // the known-bad set (contract section 7, fs-judge38's part): fixtures/brief/absurd/, with index.json beside them
  mkdirSync(join(OUT, 'absurd'), { recursive: true });
  for (const [name, d] of Object.entries(cageDocuments())) { d.brief_measured = recordOf(d); write('absurd/' + name, d); }
  const v3 = documents()['vault-v3'];
  write('absurd/area-under-1p2', { ...v3, id: 'brief-area-under-1p2', brief: { ...v3.brief, area_m2: 48 }, brief_measured: { ...v3.brief_measured, usable_m2: 49.49, headroom_share: 0.917 },
    notes: ['fs-judge38 known-bad: V3 recording its area at 1.2 m of clear height (2 sqrt(9 - 1.44) x 9 = 49.49 m2) against 48 m2 asked at 2.4 m, where the skin gives 32.4'] });
  if (i >= 0) {
    // The Entrance recipe's door hole (y0-1-0 and y0-1-1, a 2 x 2 m control opening) has a limit opening 1.909 m clear at 0.9 m wide,
    // so the contract's 0.9 x 2.1 door does not pass (HANDOFF.md, contract findings): the known-good asks 0.9 x 1.9 m.
    const d = JSON.parse(readFileSync(argv[i + 1], 'utf8'));
    d.brief = { use: 'pavilion', area_m2: 22.2, headroom_m: 2.4, openings: [door('s', { height_m: 1.9 })] }; d.brief_measured = recordOf(d);
    d.notes = [...(d.notes ?? []), 'fs-judge38: the Entrance recipe of docs/RECIPES.md as the product exported it at 962fc76, with a brief and the judge\'s figures as its record'];
    write('entrance-recipe', d, true);
  } else if (!existsSync(join(OUT, 'entrance-recipe.json'))) console.error('build-brief: entrance-recipe.json not written (pass --entrance <export>)');
}
