#!/usr/bin/env node
// One-command offline Framespec demo: builds a double-curved shell, runs robotic ISF + WAAM DFM checks,
// steers failing panels to 100% pass, and writes real ISO-10303-21 .stp files + interactive preview.html.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDoc, registry } from '../packages/core/src/design.ts';
import { problemPanels } from '../packages/core/src/modules/export/problems.ts';
import { loadContext } from '../judge/lib/api.mjs';
import { scoreDesign } from '../judge/lib/score.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, '.agent-work', 'demo');
mkdirSync(outDir, { recursive: true });

const reg = await registry();
const exporter = reg.get('export').api;
const ctx = loadContext({ root, profile: 'robotic-forming' });

const baseSpec = {
  id: 'demo-shell',
  profile: 'robotic-forming',
  north_deg: 90,
  brief: { use: 'shelter', area_m2: 30, form: ['free'], openings: [{ id: 'door', kind: 'door', side: 's' }] },
  surface: {
    kind: 'formfind', grid: [8, 8], load_kpa: 1, rise_m: 3.5, q_ratio: [1, 1], edge_q_ratio: 2,
    plan: { size_m: [9.184453382723357, 9.184453382723357] },
    supports: { corners: [], edges: ['v0', 'v1'] },
  },
  frame: { rib_section: 'CHS88.9x4.0', purlin_section: 'CHS88.9x4.0', rib_spacing_m: 1.2, purlin_spacing_m: 1.2, supports: 'low' },
  panels: { sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01 },
};

async function runPass(label, spec) {
  const doc = buildDoc(spec, reg);
  const card = await scoreDesign(doc, ctx);
  const problems = await problemPanels(doc, ctx, card);
  const isf = exporter.isfSummary(doc);
  const robot = exporter.robotSummary(doc);
  const folder = join(outDir, label);
  mkdirSync(folder, { recursive: true });
  const preview = exporter.preview(doc, { total: card.total, problems, bar: card.bar, accepted: card.accepted });
  writeFileSync(join(folder, preview.name), preview.text);
  const isfFiles = exporter.formats.isf(doc);
  const robotFiles = exporter.formats.robot(doc);
  for (const f of [...isfFiles, ...robotFiles]) writeFileSync(join(folder, f.name), f.text);
  return { folder, doc, card, isf, robot, stpCount: [...isfFiles, ...robotFiles].filter(f => f.name.endsWith('.stp')).length };
}

console.log('Framespec offline demo — compiling double-curved robotic shelter...\n');
const step1 = await runPass('1-initial-fail', baseSpec);
console.log(`[1] Initial layout : ${step1.doc.panels.items.length} panels | ISF pass ${step1.isf.passed}/${step1.isf.total_panels} (${step1.isf.failed} failed) | worst: ${step1.isf.worst_panel}`);
if (step1.isf.fix) console.log(`    DFM fix hint   : ${step1.isf.fix}`);

const steeredSpec = { ...baseSpec, panels: { ...baseSpec.panels, max_width_m: 0.9, max_length_m: 3.0 } };
const step2 = await runPass('2-steered-pass', steeredSpec);
console.log(`[2] Steered layout : ${step2.doc.panels.items.length} panels | ISF pass ${step2.isf.passed}/${step2.isf.total_panels}` +
  ` (${step2.isf.failed} failed) | max wall ${step2.isf.worst_wall_angle_deg.toFixed(2)} deg | min t ${step2.isf.min_thickness_mm.toFixed(2)} mm`);
console.log(`    Robot frame    : ${step2.robot.members_passed}/${step2.robot.members_total} members | ${step2.robot.waam_nodes} WAAM nodes | min angle ${step2.robot.worst_angle_deg.toFixed(1)} deg | ${step2.stpCount} .stp files written`);
console.log(`\nOpen the interactive 3D build & DFM playback in your browser:`);
console.log(`  Initial (fail) : ${join(step1.folder, 'preview.html')}`);
console.log(`  Steered (pass) : ${join(step2.folder, 'preview.html')}`);
console.log(`\nPreliminary design data. Not certified. A licensed structural engineer must verify before fabrication or construction.`);
