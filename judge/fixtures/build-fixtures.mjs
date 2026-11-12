#!/usr/bin/env node
// build-fixtures.mjs: writes the base design documents under fixtures/design/base/ from builders.mjs and the fixture data.
// Orchestrator only. The bases are hash-locked; rerun this only when a brief changes the document format, then re-lock.
// Usage: node fixtures/build-fixtures.mjs [--check]     (--check compares without writing and exits 1 on a difference)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JUDGE, loadContext } from '../lib/api.mjs';
import { buildCone, buildDome, buildFree, buildJoint, buildShell, buildVault, CONE, DOME, FREE, SHELL, VAULT } from './builders.mjs';
const ctx = loadContext({ data: join(JUDGE, 'fixtures', 'data') }), out = join(JUDGE, 'fixtures', 'design', 'base');
const bases = {
  'vault-good': buildVault(ctx, VAULT),
  'cone-good': buildCone(ctx, CONE),
  // A free-form, double-curved shell: buildable under robotic-forming, not under conventional-2026.
  'shell-free': buildFree(ctx, FREE),
  // The same shell with its v-lines as purlins that run over all six ribs, connected at every crossing: a purlin is judged
  // bay by bay between the ribs that carry it, not as one span of its whole length.
  'free-purlins': buildFree(ctx, { ...FREE, id: 'free-purlins', purlins: true }),
  // A semicircle of 0.25 m radius framed in 100 mm SHS: far below the fixture roll limits for section and sheet.
  'vault-tight': buildVault(ctx, { ...VAULT, id: 'vault-tight', span_m: 0.5, rise_m: 0.25, length_m: 1.2, rib_spacing_m: 0.6, purlin_spacing_m: 0.3 }),
  // Mid-ramp cases with hand-worked scores (see the .cases.json files): radii at 0.75 of each roll limit, and single bays whose
  // purlins sit at 1.5 x the preliminary deflection limit (5.694 m) and 1.25 x the preliminary stress limit (12.97 m).
  'vault-mid-roll': buildVault(ctx, { ...VAULT, id: 'vault-mid-roll', span_m: 1.5, rise_m: 0.75, length_m: 2.4, rib_spacing_m: 1.2, purlin_spacing_m: 0.6 }),
  'vault-mid-form': buildVault(ctx, { ...VAULT, id: 'vault-mid-form', span_m: 0.9, rise_m: 0.45, length_m: 2.4, rib_spacing_m: 1.2, purlin_spacing_m: 0.6 }),
  'vault-mid-defl': buildVault(ctx, { ...VAULT, id: 'vault-mid-defl', length_m: 5.694, rib_spacing_m: 5.694 }),
  'vault-mid-bend': buildVault(ctx, { ...VAULT, id: 'vault-mid-bend', length_m: 12.97, rib_spacing_m: 12.97 }),
  // A three-centred arch (8 m span, 3 m rise, 1.5 m haunches; crown radius 13/3 m) in cylinder pieces: panels P2 and P10 start on a
  // tangent joint between the two radii, P1 and P9 end on one. A panel is judged against the arc it lies on, not the arc next door.
  'shell-joint': buildJoint(ctx, { id: 'shell-joint', span_m: 8, rise_m: 3, haunch_radius_m: 1.5, length_m: 1.5, crown_panels: 8, sheet: VAULT.sheet }),
  // The house shell of the `shell` job (8 m span, 3 m rise, 1.5 m haunches, 12 m long, ribs at 3 m): a purlin line on every seam,
  // the two tangent joints included, and pieces 1.5 m long. The second base leaves the purlin lines off the two joints.
  'shell-good': buildShell(ctx, SHELL),
  'shell-open-joints': buildShell(ctx, { ...SHELL, id: 'shell-open-joints', joint_purlins: false }),
  // A vault 36 m long on thirteen ribs at 3 m, each purlin line one piece of 36 m: sound as a continuous beam over the ribs,
  // and three stock lengths long, so it cannot be delivered or lifted as drawn.
  'vault-unspliced': buildVault(ctx, { ...VAULT, id: 'vault-unspliced', length_m: 36, whole_purlins: true }),
  // A hemispherical dome of 2 m radius closed at the crown: rafters and skin stop at a crown ring of 0.72 m radius, closed by a
  // flat cap disc. The radius sits in a narrow window: CHS88.9 rolls to 0.711 m at the tightest, and the cap, 1.43 m across
  // after the joint, must come out of a sheet 1.46 m wide between its edge allowances. The second base has an uncapped ring of
  // 1.2 m radius: wider than the 1 m the thresholds allow as an opening, so the skin inside it counts as bare.
  'dome-good': buildDome(ctx, DOME),
  'dome-wide-crown': buildDome(ctx, { ...DOME, id: 'dome-wide-crown', crown_ring_radius_m: 1.2, bands: 8, cap: false }),
  // One 9 m bay carried on 25 mm SHS purlins: far beyond the preliminary deflection and bending parameters.
  'vault-long-bay': buildVault(ctx, { ...VAULT, id: 'vault-long-bay', rib_spacing_m: 9, purlin_section: 'SHS25x25x2.0' }),
};
let changed = 0;
for (const [name, doc] of Object.entries(bases)) {
  const path = join(out, name + '.json'), text = JSON.stringify(doc, null, 1) + '\n';
  if (existsSync(path) && readFileSync(path, 'utf8') === text) continue;
  changed++;
  if (!process.argv.includes('--check')) writeFileSync(path, text);
  console.log(`${process.argv.includes('--check') ? 'differs' : 'wrote'} ${name}.json (${doc.frame.members.length} members, ${doc.panels.items.length} panels)`);
}
console.log(`build-fixtures: ${Object.keys(bases).length} bases, ${changed} ${process.argv.includes('--check') ? 'differ' : 'written'}`);
process.exit(process.argv.includes('--check') && changed ? 1 : 0);
