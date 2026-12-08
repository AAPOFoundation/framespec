import type { DesignDoc, Point3 } from '../../model.ts';
import { JOINT_STIFFNESS_REQUIREMENT } from '../../model.ts';
import { DEFLECTION_MARGIN } from '../../deflection-margin.ts';
import type { File } from './format.ts';
import { fixed } from './format.ts';
import { ISF_CELL, isfAnalysis } from './isf.ts';
import type { IsfPanel } from './isf.ts';

// Part 21 strings: apostrophes double; non-ASCII UTF-16 code units use X2 encoding.
const quote = (s: string): string => "'" + s.replace(/[\\'\x00-\x1f\x7f-\uffff]/g, c => c === "'" ? "''"
  : '\\X2\\' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + '\\X0\\') + "'";
const list = (values: string[]) => '(' + values.join(',') + ')';

/** One open, zero-thickness bicubic face. Boundary curves share the surface control points. */
export function stepIsf(doc: DesignDoc, panel: IsfPanel, filename: string): File {
  const rows: string[] = [];
  const entity = (value: string): string => { const id = `#${rows.length + 1}`; rows.push(`${id}=${value};`); return id; };
  const point = (p: Point3) => entity(`CARTESIAN_POINT('',${list(p.map(x => fixed(x, 9)))})`);
  const app = entity("APPLICATION_CONTEXT('automotive design')");
  entity(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${app})`);
  const productContext = entity(`PRODUCT_CONTEXT('',${app},'mechanical')`);
  const product = entity(`PRODUCT(${quote(panel.type)},${quote(panel.type)},'',(${productContext}))`);
  const formation = entity(`PRODUCT_DEFINITION_FORMATION('','',${product})`);
  const definitionContext = entity(`PRODUCT_DEFINITION_CONTEXT('part definition',${app},'design')`);
  const definition = entity(`PRODUCT_DEFINITION('design','',${formation},${definitionContext})`);
  const shape = entity(`PRODUCT_DEFINITION_SHAPE('','',${definition})`);
  const length = entity('(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.))');
  const angle = entity('(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.))');
  const solidAngle = entity('(NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT())');
  const uncertainty = entity(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(0.01),${length},'distance_accuracy_value','')`);
  const context = entity(`(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${uncertainty})) ` +
    `GLOBAL_UNIT_ASSIGNED_CONTEXT((${length},${angle},${solidAngle})) REPRESENTATION_CONTEXT('','3D'))`);
  const control = panel.control_mm.map(row => row.map(point));
  const surface = entity(`B_SPLINE_SURFACE_WITH_KNOTS('',3,3,${list(control.map(list))},` +
    '.UNSPECIFIED.,.F.,.F.,.F.,(4,1,4),(4,1,4),(0.,0.5,1.),(0.,0.5,1.),.UNSPECIFIED.)');
  const corners = [control[0]![0]!, control[4]![0]!, control[4]![4]!, control[0]![4]!];
  const vertices = corners.map(p => entity(`VERTEX_POINT('',${p})`));
  const boundaries = [control.map(row => row[0]!), control[4]!, control.map(row => row[4]!).reverse(), [...control[0]!].reverse()];
  const edges = boundaries.map((points, i) => {
    const curve = entity(`B_SPLINE_CURVE_WITH_KNOTS('',3,${list(points)},.UNSPECIFIED.,.F.,.F.,(4,1,4),(0.,0.5,1.),.UNSPECIFIED.)`);
    const edge = entity(`EDGE_CURVE('',${vertices[i]},${vertices[(i + 1) % 4]},${curve},.T.)`);
    return entity(`ORIENTED_EDGE('',*,*,${edge},.T.)`);
  });
  const loop = entity(`EDGE_LOOP('',${list(edges)})`), bound = entity(`FACE_OUTER_BOUND('',${loop},.T.)`);
  const face = entity(`ADVANCED_FACE('',(${bound}),${surface},.T.)`);
  const shell = entity(`OPEN_SHELL('',(${face}))`), model = entity(`SHELL_BASED_SURFACE_MODEL('',(${shell}))`);
  const representation = entity(`MANIFOLD_SURFACE_SHAPE_REPRESENTATION('',(${model}),${context})`);
  entity(`SHAPE_DEFINITION_REPRESENTATION(${shape},${representation})`);
  const description = `${doc.notice}; spec_hash: ${doc.spec_hash ?? 'unavailable'}; ${ISF_CELL.id}; unverified; zero thickness`;
  return { name: filename, text: ['ISO-10303-21;', 'HEADER;', `FILE_DESCRIPTION((${quote(description)}),'2;1');`,
    `FILE_NAME(${quote(filename)},'2026-01-01T00:00:00',('Framespec'),(''),'Framespec','Framespec','');`,
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));", 'ENDSEC;', 'DATA;', ...rows, 'ENDSEC;', 'END-ISO-10303-21;', ''].join('\n') };
}

export function isf(doc: DesignDoc): File[] {
  const analysis = isfAnalysis(doc), used = new Set<string>();
  const types = analysis.types.map(({ representative, ...metrics }) => {
    const clean = metrics.type.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^[^a-zA-Z0-9]+/, 'T') || 'T';
    const stem = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? `T-${clean}` : clean;
    let step_file = `${stem}.stp`, suffix = 2;
    // Windows names are case insensitive; sanitization must never overwrite another type.
    while (used.has(step_file.toLowerCase())) step_file = `${stem}-${suffix++}.stp`;
    used.add(step_file.toLowerCase());
    return { ...metrics, step_file, representative };
  });
  const manifest = { framespec: 1, id: doc.id, spec_hash: doc.spec_hash ?? null, profile: doc.profile ?? null, preliminary: true,
    sheet: doc.panels.sheet, thickness_mm: analysis.thickness_mm, cell: ISF_CELL, summary: analysis.summary,
    geometry_basis: 'Nominal 5x5 samples; DFM uses triangle normals. The bicubic interpolant may differ between samples. No clamping border or skirt geometry is modelled.',
    reconstruction: 'Without arc_mid, cylinders use the minor arc on +chord cross ruling. Mirror cone ambiguity uses the axis nearest world Z.',
    pose_rule: 'world_m = frame.origin + x_m * frame.uAxis + y_m * frame.vAxis + z_m * frame.nAxis; grid_m is in the forming frame',
    types: types.map(({ representative, ...row }) => ({ ...row, representative_panel: representative.id })),
    panels: analysis.panels.map(({ control_mm, ...row }) => row), notice: doc.notice,
    joint_stiffness_requirement: JOINT_STIFFNESS_REQUIREMENT, interim_deflection_margin: DEFLECTION_MARGIN };
  const files = types.map(row => stepIsf(doc, row.representative, row.step_file));
  files.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return [{ name: 'isf-manifest.json', text: JSON.stringify(manifest) + '\n' }, ...files];
}
