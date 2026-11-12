#!/usr/bin/env node
// build-fixtures.mjs: writes the base design documents under fixtures/design/base/ from builders.mjs and the fixture data.
// Orchestrator only. The bases are hash-locked; rerun this only when a brief changes the document format, then re-lock.
// Usage: node fixtures/build-fixtures.mjs [--check]     (--check compares without writing and exits 1 on a difference)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JUDGE, loadContext } from '../lib/api.mjs';
import { buildCone, buildFree, buildVault, CONE, FREE, VAULT } from './builders.mjs';
const ctx = loadContext({ data: join(JUDGE, 'fixtures', 'data') }), out = join(JUDGE, 'fixtures', 'design', 'base');
const bases = {
  'vault-good': buildVault(ctx, VAULT),
  'cone-good': buildCone(ctx, CONE),
  // A free-form, double-curved shell: buildable under robotic-forming, not under conventional-2026.
  'shell-free': buildFree(ctx, FREE),
  // A semicircle of 0.25 m radius framed in 100 mm SHS: far below the fixture roll limits for section and sheet.
  'vault-tight': buildVault(ctx, { ...VAULT, id: 'vault-tight', span_m: 0.5, rise_m: 0.25, length_m: 1.2, rib_spacing_m: 0.6, purlin_spacing_m: 0.3 }),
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
