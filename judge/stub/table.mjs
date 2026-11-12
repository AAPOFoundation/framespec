// STUB tool table. It implements the seven-tool contract of plan.md for one case only (an extruded segmental arch), on top of
// the fixture builder and the fixture data, so that invariants.mjs, taste-rubric.mjs and ab.mjs run before the product exists.
// It is a test double for the judge. The product's table is packages/mcp/src/tools/index.ts and must not be copied from here:
// the product builds through its registry modules and reads data/.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JUDGE, loadContext } from '../lib/api.mjs';
import { scoreDesign, scoreProfiles, scoreSummary } from '../lib/score.mjs';
import { buildVault, NOTICE } from '../fixtures/builders.mjs';

export const capabilities = ['extrude', 'segmental'];
export const instructions = 'Design a curved shell: design_new (surface), frame_set (steel), panels_set (aluminium), then design_export. Each edit returns score: total, bar and the lowest checks with a fix. Lengths are metres, sections millimetres. Structural figures are preliminary; nothing here is certified.';
const ctx = loadContext({ data: join(JUDGE, 'fixtures', 'data') });
const names = map => [...map.keys()].join(', ');
const num = (min, max, description) => ({ type: 'number', minimum: min, maximum: max, ...(description ? { description } : {}) });
const id = { type: 'string', pattern: '^[a-z][a-z0-9-]{0,39}$' }, object = properties => ({ type: 'object', properties, additionalProperties: false });
export const definitions = [
  { name: 'design_new', description: 'Create a design from a surface. Stub: extrude of a segmental arch only. Default name design-N. Returns hash, summary and the legend of units, limits, sections and sheets.',
    inputSchema: { ...object({ name: id, replace: { type: 'boolean' }, spec: { type: 'object', description: 'A spec from design_export json, to recreate a design.' },
      surface: object({ kind: { type: 'string', enum: ['extrude'] }, arch: object({ span_m: num(0.5, 60), rise_m: num(0.1, 30, 'At most half the span.') }), length_m: num(0.5, 200) }) }) } },
  { name: 'frame_set', description: 'Set the steel frame: rolled ribs along the profile at rib_spacing_m, straight purlins at purlin_spacing_m along the arc. Returns counts, mass_kg and score.',
    inputSchema: { ...object({ design: id, rib_section: { type: 'string' }, rib_spacing_m: num(0.3, 12), purlin_section: { type: 'string' }, purlin_spacing_m: num(0.3, 6) }), required: ['rib_section', 'rib_spacing_m', 'purlin_section', 'purlin_spacing_m'] } },
  { name: 'panels_set', description: 'Panelise the surface in one sheet. Defaults: the sheet usable size as max_width_m and max_length_m, joint_m 0.01. Returns count, unique_types, pattern_m and score.',
    inputSchema: { ...object({ design: id, sheet: { type: 'string' }, max_width_m: num(0.2, 3), max_length_m: num(0.2, 12), joint_m: num(0, 0.05) }), required: ['sheet'] } },
  { name: 'design_score', description: 'Full scorecard under the default fabrication profile: total, bar, accepted, each check with score, weight and fix; totals under every profile and the cost drivers. Structural checks are preliminary.', inputSchema: object({ design: id }) },
  { name: 'design_describe', description: 'Summary of a design: surface, frame and panel counts, hash and score total. Default: the only design in the workspace.', inputSchema: object({ design: id }) },
  { name: 'catalog_find', description: 'List sections, sheets or limits with their units, source and verified flag. Default kind sections.',
    inputSchema: object({ kind: { type: 'string', enum: ['sections', 'sheets', 'limits'] } }) },
  { name: 'design_export', description: 'Write files and return paths, sizes and hashes. json: the design document; schedule: member and panel CSV. out defaults to latest.',
    inputSchema: { ...object({ design: id, format: { type: 'string', enum: ['json', 'schedule'] }, out: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,39}$' } }), required: ['format'] } },
];

const refuse = text => { throw Error(text); };
const sha = text => createHash('sha256').update(text).digest('hex');
const canon = v => Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v);
const dir = (ws, name) => join(ws, 'designs', name), list = ws => existsSync(join(ws, 'designs')) ? readdirSync(join(ws, 'designs')).sort() : [];
function strict(tool, args) {
  const def = definitions.find(d => d.name === tool).inputSchema;
  for (const key of Object.keys(args)) if (!def.properties[key]) refuse(`${tool}.${key}: unknown argument; use ${Object.keys(def.properties).join(', ')}`);
  for (const key of def.required ?? []) if (args[key] === undefined) refuse(`${tool}.${key}: required; ${def.properties[key].minimum !== undefined ? `use a number from ${def.properties[key].minimum} to ${def.properties[key].maximum}` : 'see catalog_find for names'}`);
  for (const [key, schema] of Object.entries(def.properties)) if (schema.minimum !== undefined && args[key] !== undefined && !(args[key] >= schema.minimum && args[key] <= schema.maximum))
    refuse(`${tool}.${key}: ${JSON.stringify(args[key])} is outside ${schema.minimum} to ${schema.maximum}; use a number in that range`);
}
function open(ws, tool, name) {
  const all = list(ws);
  if (!name && all.length !== 1) refuse(`${tool}.design: ${all.length ? `several designs (${all.join(', ')}); name one` : 'no design in this workspace; call design_new first'}`);
  const pick = name ?? all[0];
  if (!all.includes(pick)) refuse(`${tool}.design: "${pick}" does not exist; use ${all.join(', ') || 'design_new first'}`);
  return JSON.parse(readFileSync(join(dir(ws, pick), 'state.json'), 'utf8'));
}
// The hash covers the spec without its name, so a design recreated from an exported spec keeps its hash.
const specHash = ({ id, ...rest }) => sha(canon(rest)).slice(0, 16);
function save(ws, spec) { mkdirSync(dir(ws, spec.id), { recursive: true }); writeFileSync(join(dir(ws, spec.id), 'state.json'), JSON.stringify(spec)); return specHash(spec); }
function build(spec) {
  const f = spec.frame ?? { rib_section: 'SHS100x100x5.0', rib_spacing_m: spec.surface.length_m, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 6 };
  const p = spec.panels ?? { sheet: 'AL5005-3.0-1500x3000' };
  const doc = buildVault(ctx, { id: spec.id, ...spec.surface.arch, length_m: spec.surface.length_m, ...f, sheet: p.sheet, joint_m: p.joint_m, panel_width_m: p.max_width_m, panel_length_m: p.max_length_m });
  if (!spec.frame) { doc.frame.members = []; doc.frame.supports = []; doc.connections = []; }
  if (!spec.panels) doc.panels.items = [];
  return { ...doc, spec, spec_hash: specHash(spec) };
}
const scored = async spec => scoreSummary(await scoreDesign(build(spec), ctx));

const handlers = {
  async design_new(args, { workspace }) {
    strict('design_new', args);
    const name = args.name ?? args.spec?.id ?? `design-${list(workspace).length + 1}`;
    if (list(workspace).includes(name) && !args.replace) refuse(`design_new.name: "${name}" exists; pass replace:true or another name`);
    let spec = args.spec ? { ...args.spec, id: name } : null;
    if (!spec) {
      const s = args.surface ?? refuse('design_new.surface: required; use {"kind":"extrude","arch":{"span_m":6,"rise_m":2.4},"length_m":9}');
      if (s.kind !== 'extrude' || !s.arch) refuse('design_new.surface.kind: the stub builds an extrude with arch only; use {"kind":"extrude","arch":{"span_m":6,"rise_m":2.4},"length_m":9}');
      for (const [key, lo, hi, v] of [['arch.span_m', 0.5, 60, s.arch.span_m], ['arch.rise_m', 0.1, 30, s.arch.rise_m], ['length_m', 0.5, 200, s.length_m]])
        if (!(v >= lo && v <= hi)) refuse(`design_new.surface.${key}: ${JSON.stringify(v)} is outside ${lo} to ${hi} m; use a number in that range`);
      if (s.arch.rise_m > s.arch.span_m / 2) refuse(`design_new.surface.arch.rise_m: ${s.arch.rise_m} m is above half the ${s.arch.span_m} m span; use rise_m <= ${s.arch.span_m / 2}`);
      spec = { id: name, surface: { kind: 'extrude', arch: { span_m: s.arch.span_m, rise_m: s.arch.rise_m }, length_m: s.length_m } };
    }
    const hash = save(workspace, spec), { span_m, rise_m } = spec.surface.arch, radius = (span_m ** 2 / 4 + rise_m ** 2) / (2 * rise_m);
    return { id: name, hash, summary: { kind: 'extrude', curvature: 'single', span_m, rise_m, length_m: spec.surface.length_m, radius_m: +radius.toFixed(4),
      area_m2: +(2 * radius * Math.asin(span_m / 2 / radius) * spec.surface.length_m).toFixed(3) },
      legend: { units: { length: 'm', section: 'mm', mass: 'kg', load: 'kPa' }, limits: { span_m: [0.5, 60], rise_m: [0.1, 30], length_m: [0.5, 200], rib_spacing_m: [0.3, 12], purlin_spacing_m: [0.3, 6] },
        sections: [...ctx.catalog.keys()], sheets: [...ctx.cladding.keys()], data_verified: false }, next: 'frame_set' };
  },
  async frame_set(args, { workspace }) {
    strict('frame_set', args); const spec = open(workspace, 'frame_set', args.design);
    for (const key of ['rib_section', 'purlin_section']) if (!ctx.catalog.has(args[key])) refuse(`frame_set.${key}: "${args[key]}" is not in the catalogue; use one of ${names(ctx.catalog)}`);
    const { design, ...rules } = args; spec.frame = rules;
    const hash = save(workspace, spec), doc = build(spec), m = doc.frame.members, sum = key => +m.reduce((n, x) => n + x[key], 0).toFixed(2);
    return { id: spec.id, hash, members: m.length, ribs: m.filter(x => x.role === 'rib').length, purlins: m.filter(x => x.role === 'purlin').length,
      length_m: sum('length_m'), mass_kg: sum('mass_kg'), rib_radius_m: m[0].radius_m, score: await scored(spec), next: spec.panels ? 'design_export' : 'panels_set' };
  },
  async panels_set(args, { workspace }) {
    strict('panels_set', args); const spec = open(workspace, 'panels_set', args.design);
    if (!ctx.cladding.has(args.sheet)) refuse(`panels_set.sheet: "${args.sheet}" is not in the cladding data; use one of ${names(ctx.cladding)}`);
    const { design, ...rules } = args; spec.panels = rules;
    const hash = save(workspace, spec), items = build(spec).panels.items;
    return { id: spec.id, hash, panels: items.length, unique_types: new Set(items.map(p => `${p.developed.width_m}x${p.developed.length_m}`)).size,
      pattern_m: [items[0].developed.width_m, items[0].developed.length_m], score: await scored(spec), next: 'design_export' };
  },
  async design_score(args, { workspace }) {
    strict('design_score', args); const spec = open(workspace, 'design_score', args.design), doc = build(spec), r = await scoreDesign(doc, ctx);
    return { id: spec.id, hash: specHash(spec), profile: r.profile, total: r.total, bar: r.bar, accepted: r.accepted, limited_by: r.limited_by, ...(await scoreProfiles(doc, { data: ctx.dataDir })), notice: NOTICE,
      checks: r.rows.filter(x => x.status !== 'n/a').map(x => ({ id: x.id, score: x.score, weight: x.weight, ...(x.preliminary ? { preliminary: true } : {}), ...(x.score < 1 ? { fix: x.fix } : {}) })) };
  },
  async design_describe(args, { workspace }) {
    strict('design_describe', args); const spec = open(workspace, 'design_describe', args.design), doc = build(spec);
    return { id: spec.id, hash: doc.spec_hash, surface: spec.surface, frame: spec.frame ?? null, panels: spec.panels ?? null, members: doc.frame.members.length, panel_count: doc.panels.items.length, score: await scored(spec) };
  },
  async catalog_find(args) {
    strict('catalog_find', args); const kind = args.kind ?? 'sections';
    if (kind === 'sheets') return { kind, verified: false, sheets: [...ctx.cladding.values()].map(s => ({ name: s.name, thickness_mm: s.thickness_mm, width_m: s.width_m, length_m: s.length_m, min_roll_radius_m: s.min_roll_radius_m })), source: 'judge fixture' };
    if (kind === 'limits') return { kind, verified: false, limits: { stock_length_m: ctx.lim('roll.stock_length_m'), edge_allowance_m: ctx.lim('cladding.edge_allowance_m'), roof_live_kpa: ctx.lim('prelim.roof_live_kpa') }, source: 'judge fixture' };
    return { kind, verified: false, source: 'judge fixture', sections: [...ctx.catalog.values()].map(s => ({ name: s.name, family: s.family, depth_mm: s.props.depth_mm, area_mm2: +s.props.area_mm2.toFixed(1),
      ix_mm4: Math.round(s.props.ix_mm4), mass_kg_m: +s.props.mass_kg_m.toFixed(2), min_radius_m: +(ctx.lim(`roll.min_radius_per_depth.${s.family}`) * s.props.depth_mm / 1000).toFixed(3) })) };
  },
  async design_export(args, { workspace }) {
    strict('design_export', args); const spec = open(workspace, 'design_export', args.design), out = args.out ?? 'latest';
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(out)) refuse('design_export.out: must be a simple folder name inside the design\'s exports folder; use "latest"');
    if (!['json', 'schedule'].includes(args.format)) refuse(`design_export.format: "${args.format}" is not available in the stub; use json or schedule`);
    const doc = build(spec), folder = join(dir(workspace, spec.id), 'exports', out), files = []; mkdirSync(folder, { recursive: true });
    const put = (name, text) => { writeFileSync(join(folder, name), text); files.push({ path: join('designs', spec.id, 'exports', out, name), bytes: Buffer.byteLength(text), sha256: sha(text).slice(0, 16) }); };
    if (args.format === 'json') put('design.json', JSON.stringify(doc));
    else {
      put('members.csv', ['mark,role,section,shape,length_m,radius_m,mass_kg', ...doc.frame.members.map(m => [m.id, m.role, m.section, m.shape, m.length_m, m.radius_m ?? '', m.mass_kg].join(','))].join('\n') + `\n# ${NOTICE}\n`);
      put('panels.csv', ['mark,type,kind,width_m,length_m,radius_m,area_m2', ...doc.panels.items.map(p => [p.id, p.type, p.kind, p.developed.width_m, p.developed.length_m, p.radius_m ?? '', p.area_m2].join(','))].join('\n') + `\n# ${NOTICE}\n`);
    }
    const s = await scored(spec);
    return { id: spec.id, hash: doc.spec_hash, files, total: s.total, accepted: s.accepted, notice: NOTICE };
  },
};
export const load = Object.fromEntries(Object.entries(handlers).map(([name, handler]) => [name, async () => ({ default: handler })]));
