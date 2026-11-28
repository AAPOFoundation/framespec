// Synthetic geometry controls, never live replay evidence. Dimensions come from
// fixed task targets; the roof is built directly, without the brief planner.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
// Product builder loaded by path (judge-independence rule), as lib/probes.mjs::loadProduct does.
const { buildDoc, registry } = await import(pathToFileURL(join(fileURLToPath(new URL('../../..', import.meta.url)), 'packages', 'core', 'src', 'design.ts')).href);
import { headroomOf, measureBrief, measureForm, measureProportion } from '../../lib/brief.mjs';

export async function perfectDocument(task) {
  const brief = structuredClone(task.expected_brief), h = headroomOf(brief);
  const area = brief.area_m2 ?? 40, height = brief.height_max_m ?? 3.5;
  let surface;
  if (brief.diameter_m !== undefined) {
    const radius_m = brief.diameter_m / 2;
    surface = { kind: 'revolve', sweep_deg: 360, profile: { start: [radius_m, 0],
      segments: [{ to: [0, radius_m], radius_m, bulge: 'right' }] } };
  } else if (brief.plan_m !== undefined) {
    const [span, length_m] = [...brief.plan_m].sort((a, b) => a - b), half = span / 2;
    // Explicit controls, not the product planner: a stated vault is semicircular;
    // otherwise an open-ended rectangular extrusion has the exact stated plan.
    surface = { kind: 'extrude', length_m, profile: brief.form?.includes('vault')
      ? { start: [-half, 0], segments: [{ to: [half, 0], radius_m: half, bulge: 'left' }] }
      : { start: [-half, 0], segments: [{ to: [-half, height] }, { to: [half, height] }, { to: [half, 0] }] } };
  } else if (brief.form?.includes('dome')) {
    // A spherical cap: usable radius at z=h is sqrt(area/pi).
    const rise = height - h, radius_m = (area / Math.PI + rise * rise) / (2 * rise);
    const base = Math.sqrt(2 * radius_m * height - height * height);
    surface = { kind: 'revolve', sweep_deg: 360, profile: { start: [base, 0],
      segments: [{ to: [0, height], radius_m, bulge: 'right' }] } };
  } else {
    // A segmental vault: solve the usable chord at z=h, then its extrusion length.
    const half = height + 0.5, radius_m = (half * half + height * height) / (2 * height);
    const width = 2 * Math.sqrt(radius_m * radius_m - (h - height + radius_m) ** 2);
    surface = { kind: 'extrude', length_m: area / width, profile: { start: [-half, 0],
      segments: [{ to: [half, 0], radius_m, bulge: 'left' }] } };
  }
  const reg = await registry();
  // No brief is passed to the product builder: these are explicit geometry controls.
  const built = buildDoc({ id: `synthetic-${task.id}`, profile: 'conventional-2026', surface,
    frame: brief.form?.includes('dome')
      ? { rib_section: 'SHS75x75x4.0', purlin_section: 'CHS88.9x4.0', rib_spacing_m: 1.2, purlin_spacing_m: 2.5 }
      : { rib_section: 'SHS100x100x5.0', purlin_section: 'SHS75x75x4.0', rib_spacing_m: 3, purlin_spacing_m: 1.2 },
    panels: { sheet: 'AL5005-3.0-1500x3000', joint_m: 0.01 } }, reg);
  const doc = { ...built, brief };
  const { z_min_m, headroom_m, site_overrun_m, ...measured } = measureBrief(doc);
  doc.brief_measured = { ...measured, lowest_m: z_min_m,
    ...(site_overrun_m === null ? {} : { site_overrun_m }),
    ...measureForm(doc), proportions: measureProportion(doc) };
  return doc;
}

export function perfectTranscript(task) {
  const calls = [
    ['brief_set', { brief: task.expected_brief }, { id: `synthetic-${task.id}` }],
    ['design_export', { format: 'json' }, { files: [{ path: 'synthetic/design.json' }] }],
  ];
  const events = calls.flatMap(([tool, input, reply], i) => [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: `call-${i}`, name: `mcp__framespec__${tool}`, input }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `call-${i}`, content: JSON.stringify(reply) }] } },
  ]);
  events.push({ type: 'result', subtype: 'success', is_error: false, num_turns: 2 });
  return events.map(e => JSON.stringify(e)).join('\n') + '\n';
}
