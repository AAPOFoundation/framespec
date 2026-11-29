import type { DesignDoc, Point3 } from '../../model.ts';
import { JOINT_STIFFNESS_REQUIREMENT } from '../../model.ts';
import { DEFLECTION_MARGIN } from '../../deflection-margin.ts';
import type { File } from './format.ts';
import { fixed } from './format.ts';
import { cross, dot, sub } from './parts-geometry.ts';
import { add, scale, unit, ROBOT_CELL, robotAnalysis } from './robot-frame.ts';
import type { RobotSection, WaamNode } from './robot-frame.ts';

type Patch = { label: string; triangles: Point3[][] };
// STEP strings escape backslashes, control characters and UTF-16 code units, keeping the file ASCII.
const quote = (s: string): string => "'" + s.replace(/[\\'\x00-\x1f\x7f-\uffff]/g, c => c === "'" ? "''"
  : '\\X2\\' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + '\\X0\\') + "'";
const list = (items: string[]) => '(' + items.join(',') + ')';
const seedAxis = (t: Point3): Point3 => {
  const seed: Point3 = Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
  return unit(sub(seed, scale(t, dot(seed, t))));
};
/** Minimal Rodrigues rotation between successive tangents: no independent frame resets. */
function transport(x: Point3, from: Point3, to: Point3): Point3 {
  const v = cross(from, to), c = Math.max(-1, Math.min(1, dot(from, to)));
  const rotated = c < -1 + 1e-10 ? x : add(x, add(cross(v, x), scale(cross(v, cross(v, x)), 1 / (1 + c))));
  return unit(sub(rotated, scale(to, dot(rotated, to))));
}
function sleeve(label: string, path: Point3[], section: RobotSection): Patch[] {
  const points = path.filter((p, i) => !i || Math.hypot(...sub(p, path[i - 1]!)) > 1e-9);
  if (points.length < 2) throw new Error(`robot STEP: ${label} has no length; supply a nonzero centreline`);
  const { depth_mm: depth, width_mm: width, wall_mm: wall } = section;
  if (![depth, width, wall].every(Number.isFinite) || wall <= 0 || Math.min(depth, width) <= 2 * wall) {
    throw new Error(`robot STEP: ${label} needs positive outer dimensions and wall < half the smaller dimension`);
  }
  const tangents = points.map((p, i) => {
    if (!i) return unit(sub(points[1]!, p));
    if (i === points.length - 1) return unit(sub(p, points[i - 1]!));
    const incoming = unit(sub(p, points[i - 1]!)), outgoing = unit(sub(points[i + 1]!, p)), sum = add(incoming, outgoing);
    return Math.hypot(...sum) < 1e-10 ? outgoing : unit(sum);
  });
  let x = seedAxis(tangents[0]!);
  const frames = tangents.map((t, i) => { if (i) x = transport(x, tangents[i - 1]!, t); return [x, cross(t, x)]; });
  const perimeter = (d: number, w: number): [number, number][] => section.family === 'CHS'
    ? Array.from({ length: 8 }, (_, i) => [w / 2 * Math.cos(i * Math.PI / 4), d / 2 * Math.sin(i * Math.PI / 4)])
    : [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  // Outer and inner sleeves are separate connected open shells; tube ends remain open.
  return [false, true].map(inner => {
    const offsets = perimeter(depth - (inner ? 2 * wall : 0), width - (inner ? 2 * wall : 0));
    const rings = points.map((p, i) => offsets.map(([u, v]) => add(p, add(scale(frames[i]![0]!, u), scale(frames[i]![1]!, v)))));
    const triangles: Point3[][] = [];
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < offsets.length; j++) {
      const next = (j + 1) % offsets.length, a = rings[i]![j]!, b = rings[i]![next]!, c = rings[i + 1]![next]!, d = rings[i + 1]![j]!;
      const pair = [[a, b, c], [a, c, d]];
      triangles.push(...(inner ? pair.map(t => t.reverse()) : pair));
    }
    return { label: `${label}:${inner ? 'inner' : 'outer'}`, triangles };
  });
}
function nodePatches(node: WaamNode): Patch[] {
  const r = node.hub_radius_mm, p = (offset: Point3) => add(node.at_mm, scale(offset, r));
  const equator: Point3[] = [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]];
  // Two open hemispheres form an octahedral hub envelope, without asserting a fused solid.
  const hub: Patch[] = [1, -1].map(sign => ({ label: `node:${node.id}:hub:${sign}`, triangles: equator.map((q, i) => {
    const t = [p([0, 0, sign]), p(q), p(equator[(i + 1) % 4]!)]; return sign < 0 ? t.reverse() : t;
  }) }));
  return [...hub, ...node.rays.flatMap((ray, i) => sleeve(`node:${node.id}:stub:${i + 1}`,
    [node.at_mm, node.stub_tips_mm[i]!], { ...ray, wall_mm: node.wall_mm }))];
}
function localNode(patches: Patch[], node: WaamNode): Patch[] {
  const z = node.build_axis, x = seedAxis(z), y = cross(z, x);
  return patches.map(patch => ({ ...patch, triangles: patch.triangles.map(t => t.map(p => {
    const d = sub(p, node.at_mm); return [dot(d, x), dot(d, y), dot(d, z)] as Point3;
  })) }));
}
function step(doc: DesignDoc, name: string, patches: Patch[]): File {
  const rows: string[] = [], entity = (value: string) => { const id = `#${rows.length + 1}`; rows.push(`${id}=${value};`); return id; };
  const real = (n: number) => {
    if (!Number.isFinite(n)) throw new Error('robot STEP: non-finite geometry; correct member coordinates');
    return fixed(n, 9);
  };
  const point = (p: Point3) => entity(`CARTESIAN_POINT('',${list(p.map(real))})`);
  const direction = (p: Point3) => entity(`DIRECTION('',${list(p.map(real))})`);
  const app = entity("APPLICATION_CONTEXT('automotive design')");
  entity(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${app})`);
  const productContext = entity(`PRODUCT_CONTEXT('',${app},'mechanical')`);
  const product = entity(`PRODUCT(${quote(doc.id)},${quote(name)},'',(${productContext}))`);
  const formation = entity(`PRODUCT_DEFINITION_FORMATION('','',${product})`);
  const definitionContext = entity(`PRODUCT_DEFINITION_CONTEXT('part definition',${app},'design')`);
  const definition = entity(`PRODUCT_DEFINITION('design','',${formation},${definitionContext})`);
  const shape = entity(`PRODUCT_DEFINITION_SHAPE('','',${definition})`);
  const length = entity('(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.))');
  const angle = entity('(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.))');
  const solid = entity('(NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT())');
  const uncertainty = entity(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(0.01),${length},'distance_accuracy_value','')`);
  const context = entity(`(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${uncertainty})) ` +
    `GLOBAL_UNIT_ASSIGNED_CONTEXT((${length},${angle},${solid})) REPRESENTATION_CONTEXT('','3D'))`);
  const shells = patches.map(patch => {
    const vertices = new Map<string, { p: string; v: string }>(), edges = new Map<string, { id: string; start: string }>();
    const vertex = (p: Point3) => {
      const key = p.map(real).join(',');
      if (!vertices.has(key)) { const id = point(p); vertices.set(key, { p: id, v: entity(`VERTEX_POINT('',${id})`) }); }
      return vertices.get(key)!;
    };
    const faces = patch.triangles.map(([a, b, c]) => {
      const normal = unit(cross(sub(b!, a!), sub(c!, a!))), points = [a!, b!, c!], ids = points.map(vertex);
      const oriented = ids.map((start, i) => {
        const end = ids[(i + 1) % 3]!, key = [start.v, end.v].sort().join('/');
        if (!edges.has(key)) {
          const offset = sub(points[(i + 1) % 3]!, points[i]!);
          const vector = entity(`VECTOR('',${direction(unit(offset))},${real(Math.hypot(...offset))})`);
          const line = entity(`LINE('',${start.p},${vector})`), id = entity(`EDGE_CURVE('',${start.v},${end.v},${line},.T.)`);
          edges.set(key, { id, start: start.v });
        }
        const edge = edges.get(key)!;
        return entity(`ORIENTED_EDGE('',*,*,${edge.id},${edge.start === start.v ? '.T.' : '.F.'})`);
      });
      const loop = entity(`EDGE_LOOP('',${list(oriented)})`), bound = entity(`FACE_OUTER_BOUND('',${loop},.T.)`);
      const placement = entity(`AXIS2_PLACEMENT_3D('',${ids[0]!.p},${direction(normal)},${direction(unit(sub(b!, a!)))})`);
      const plane = entity(`PLANE('',${placement})`);
      return entity(`ADVANCED_FACE('',(${bound}),${plane},.T.)`);
    });
    return entity(`OPEN_SHELL(${quote(patch.label)},${list(faces)})`);
  });
  // An empty frame has no surface model; an axis placement is a valid representation item.
  const model = shells.length ? entity(`SHELL_BASED_SURFACE_MODEL('',${list(shells)})`)
    : entity(`AXIS2_PLACEMENT_3D('',${point([0, 0, 0])},${direction([0, 0, 1])},${direction([1, 0, 0])})`);
  const representation = entity(`MANIFOLD_SURFACE_SHAPE_REPRESENTATION('',(${model}),${context})`);
  entity(`SHAPE_DEFINITION_REPRESENTATION(${shape},${representation})`);
  const description = `${doc.notice}; spec_hash: ${doc.spec_hash ?? 'unavailable'}; ${ROBOT_CELL.id}; unverified faceted open surfaces`;
  return { name, text: ['ISO-10303-21;', 'HEADER;', `FILE_DESCRIPTION((${quote(description)}),'2;1');`,
    `FILE_NAME(${quote(name)},'2026-01-01T00:00:00',('Framespec'),(''),'Framespec','Framespec','');`,
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));", 'ENDSEC;', 'DATA;', ...rows, 'ENDSEC;', 'END-ISO-10303-21;', ''].join('\n') };
}
export function robot(doc: DesignDoc): File[] {
  const analysis = robotAnalysis(doc), { weld_seams, ...report } = analysis;
  const manifest = { framespec: 1, id: doc.id, spec_hash: doc.spec_hash ?? null, profile: doc.profile ?? null, preliminary: true, ...report,
    geometry_basis: 'Faceted open inner/outer sleeves; CHS uses 8 sides, SHS/RHS/I/custom use rectangular envelopes. I is a hollow envelope proxy, not an I profile.',
    assembly_basis: 'World millimetres; sampled centrelines with parallel-transport frames. Octahedral hubs and overlapping stubs are unfused; cope/tab cuts are not modelled.',
    node_pose_rule: 'Origin at connection; +Z = build_axis. X = normalized projection of world Z (world Y if abs(build_axis.z) >= 0.9); Y = Z cross X.',
    overhang_basis: 'Best of 66 sampled build axes; max acos(abs(dot(build_axis, ray))) in degrees. Downward stubs require repositioning; no support/toolpath simulation.',
    notice: doc.notice, joint_stiffness_requirement: JOINT_STIFFNESS_REQUIREMENT, interim_deflection_margin: DEFLECTION_MARGIN };
  const nodeGeometry = analysis.waam_nodes.map(node => ({ node, patches: nodePatches(node) }));
  const assembly = [...analysis.members.flatMap(m => sleeve(`member:${m.id}`, m.path_m.map(p => scale(p, 1000)), m)),
    ...nodeGeometry.flatMap(g => g.patches)];
  const nodes = nodeGeometry.map(({ node, patches }) => step(doc, node.step_file, localNode(patches, node)))
    .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return [{ name: 'robot-manifest.json', text: JSON.stringify(manifest) + '\n' },
    { name: 'weld-seams.json', text: JSON.stringify({ framespec: 1, id: doc.id, weld_seams, notice: doc.notice }) + '\n' },
    step(doc, 'frame-assembly.stp', assembly), ...nodes];
}
