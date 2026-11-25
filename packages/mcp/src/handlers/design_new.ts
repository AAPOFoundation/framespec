import { registry } from '../../../core/src/design.ts';
import { after, structureNote, state, commit, handler, surfaceSummary } from '../common.ts';
import { designs, openDesign } from '../store.ts';
import { CALL_LIMIT_S, formfindSeconds, gridMessage } from '../../../core/src/budget.ts';
import { cageMeasurements } from '../reply.ts';
import { refuse } from '../validate.ts';

export default handler('design_new', async (args, env) => {
  if ((args.surface !== undefined) === (args.spec !== undefined)) {
    // Pilot agents passed a surface and a full spec together (five of seven runs): spec already carries its own surface, so the refusal
    // shows the corrected call, the same keys with the top-level surface dropped and each value as an ellipsis.
    if (args.spec !== undefined) {
      const same = JSON.stringify(args.spec.surface) === JSON.stringify(args.surface);
      const call = '{' + [...Object.keys(args).filter(k => k !== 'surface' && k !== 'spec').map(k => `"${k}":${k === 'name' && typeof args.name === 'string' ? JSON.stringify(args.name.slice(0, 40)) : '…'}`),
        `"spec":{${Object.keys(args.spec).map(k => `"${k}":…`).join(',')}}`].join(',') + '}';
      refuse(env.tool, 'surface', `surface and spec both given${same ? '' : ' (they differ)'}`, `resend ${call} (spec carries its own surface), or pass surface alone`);
    }
    refuse(env.tool, 'surface', 'neither surface nor spec given', 'pass either surface alone, or spec with its surface inside, not both');
  }
  const reg = await registry(), all = designs(env.workspace, env.tool);
  let index = 1;
  while (all.includes(`design-${index}`)) index++;
  const id = args.name ?? args.spec?.id ?? `design-${index}`;
  if (all.includes(id) && !args.replace) refuse(env.tool, 'name', 'design already exists', 'use replace: true or another name such as design-copy');
  if (args.keep && (!args.replace || !all.includes(id) || !args.surface))
    refuse(env.tool, 'keep', 'keep needs an existing surface replacement', 'supply name, replace:true, keep:true and surface');
  const previous = all.includes(id) ? openDesign(env.workspace, env.tool, id) : undefined;
  const stored = args.keep ? previous : undefined;
  const profile = args.profile ?? args.spec?.profile ?? stored?.profile ?? 'conventional-2026', profiles = reg.get('profiles').api!.list();
  if (!profiles.includes(profile)) refuse(env.tool, 'profile', 'unknown fabrication profile', `use ${profiles.join(', ')}`);
  // keep reruns geometry rules; a replacement's brief comes only from this call.
  const { brief: _brief, north_deg: _north, ...rules } = stored ?? {};
  const spec = { ...(args.spec ?? { ...rules, surface: args.surface }), id, profile,
    ...(args.brief !== undefined ? { brief: args.brief } : {}) };
  const converted = {};
  if (spec.brief !== undefined) spec.brief = reg.get('brief').api!.merge(undefined, spec.brief, converted);
  // Check dimensions before form finding, meshing, or judge work. Patch bounds
  // are the positive-weight control hull; swept bounds include arc extrema.
  const source = spec.surface, prefix = args.spec ? 'spec.surface' : 'surface', cage = source.kind === 'cage';
  const range = (value: number, field: string, low: number, high: number, flat = false) => {
    if (!Number.isFinite(value) || (value < low && !(flat && Math.abs(value) < 1e-9)) || value > high) {
      refuse(env.tool, `${prefix}.${field}`, `${value} m outside dimension limits`,
        `use ${low} to ${high} m${flat ? ', or 0 for a flat surface' : ''}; coordinates are metres, not millimetres`);
    }
  };
  if (source.kind === 'formfind') {
    source.plan.size_m.forEach((x: number, i: number) => range(x, `plan.size_m[${i}]`, 0.5, 60));
    range(source.rise_m, 'rise_m', 0.1, 30);
    // The judge's form-finding checks cost time that grows with the grid (61 x 61 took 36 s against the 20 s call budget): refuse before solving.
    const [nu, nv] = source.grid as number[];
    if (formfindSeconds(nu!, nv!) > CALL_LIMIT_S) {
      const [what = '', ...fix] = gridMessage(nu!, nv!).split('; ');
      refuse(env.tool, `${prefix}.grid`, what, fix.join('; '));
    }
  } else if (!cage) {
    for (const field of ['control', 'heights_m']) if (source[field]?.length > 64 || source[field]?.some((r: unknown[]) => r.length > 64)) {
      const grid = source[field], columns = grid.reduce((n: number, r: unknown[]) => Math.max(n, r.length), 0);
      refuse(env.tool, `${prefix}.${field}`, `control net ${grid.length} x ${columns} exceeds limit 64 x 64`, 'reduce rows and columns');
    }
    const [lo, hi] = reg.get('surface').api!.bounds(source);
    const span = source.kind === 'extrude' ? hi[0] - lo[0] : Math.max(hi[0] - lo[0], hi[1] - lo[1]);
    range(span, 'span_m', 0.5, 60);
    range(hi[2] - lo[2], 'rise_m', 0.1, 30, true);
    if (source.kind === 'extrude') range(source.length_m, 'length_m', 0.5, 200);
  }
  if (source.kind === 'revolve') {
    // A revolve closes only at the top. A profile that touches the axis at both ends (a sphere, a lens) or that closes on the
    // axis below its other end (a bowl, a funnel) used to build through every call and fail at scoring (review s8 finding 7).
    const [start, end] = [source.profile?.start, source.profile?.segments?.at(-1)?.to] as number[][];
    const axis = (p?: number[]) => Array.isArray(p) && Math.abs(p[0]!) < 1e-9;
    if (axis(start) && axis(end)) {
      refuse(env.tool, `${prefix}.profile`, 'both profile ends lie on the axis: a closed body, which is not supported',
        'start the profile at the foot (x > 0) and end it on the axis at the top, so the revolve is one open dome or cone');
    }
    for (const [at, other] of [[start, end], [end, start]] as number[][][]) if (axis(at) && !axis(other) && at![1]! < other![1]! - 1e-9) {
      refuse(env.tool, `${prefix}.profile`, `the profile closes on the axis at its low end (z ${Number(at![1]!.toFixed(3))} m, a bowl or funnel tip), but only the top of a revolve may close there`,
        `give that end x > 0 for an open bottom, for example [0.4, ${Number(at![1]!.toFixed(3))}], or draw the profile rising from the foot to the axis`);
    }
  }
  const result = await commit(spec, env), cageApi = cage ? reg.get('cage').api! : undefined;
  return { ...state(result.doc), ...(cageApi ? { ...cageApi.view(result.doc, true), measurements: cageMeasurements(result.doc) } : {}),
    id, hash: result.hash, summary: cageApi ? cageApi.inputs(result.doc.surface) : surfaceSummary(result.doc, reg),
    ...(Object.keys(converted).length ? { converted } : {}),
    legend: { units: result.doc.units,
      ...(cage ? { limits: { box_m: [0.5, 200], torus_m: [0.25, 100], divisions: [1, 12], extrude_entries: 16, by_m: [-50, 50], scale: [0, 4], faces: 400 } } : {}),
      data_verified: false }, score: cageApi && !(spec.frame && spec.panels) ? { stage_score: state(result.doc).status } : result.score, notes: result.doc.notes, structure_note: await structureNote(result.doc),
    next: after((result.score as { accepted?: string }).accepted, !spec.frame ? 'frame_set' : !spec.panels ? 'panels_set' : 'design_export') };
});
