import { byId, close, manifest, row } from './pack/read.mjs';
import { memberGeom } from '../../lib/geom.mjs';
import { boundary, closedLine, cross, cutLength, dist, dot, len, memberLine, panelPoints, pointLineDist, world } from './pack/geometry.mjs';
export default row('parts-geometry', input => {
  const parts = byId(manifest(input).parts), issues = []; let max_error_m = 0;
  const compare = (id, error) => { max_error_m = Math.max(max_error_m, error); if (!(error <= 0.001)) issues.push(`geometry differs by ${(error * 1000).toFixed(3)} mm: ${id}`); };
  for (const part of parts.values()) {
    const f = part.placement, axes = [f.x_axis, f.y_axis, f.z_axis];
    if (axes.some(a => !close(len(a), 1, 1e-6)) || Math.abs(dot(axes[0], axes[1])) > 1e-6 || dist(cross(axes[0], axes[1]), axes[2]) > 1e-6)
      issues.push(`placement is not an orthonormal right-handed frame: ${part.id}`);
  }
  for (const member of input.doc.frame.members) {
    const p = parts.get(member.id), actual = p.geometry.centreline_mm.map(q => world(p, q)), expected = memberLine(member);
    if (actual.length < 2) throw Error(`empty member path: ${member.id}`);
    compare(member.id, Math.max(dist(actual[0], member.start), dist(actual.at(-1), member.end),
      ...actual.map(q => pointLineDist(q, expected)), ...expected.map(q => pointLineDist(q, actual))));
    compare(member.id + ' cut length', Math.abs(cutLength(p) - memberGeom(member).length));
  }
  for (const panel of input.doc.panels.items) {
    const p = parts.get(panel.id), local = panel.kind === 'double' ? p.geometry.grid_mm.flat() : p.geometry.corners_mm;
    const expected = panelPoints(panel);
    if (local.length !== expected.length) { issues.push(`panel point count differs: ${panel.id}`); continue; }
    compare(panel.id, Math.max(...local.map((q, i) => dist(world(p, q), expected[i]))));
    const outline = p.geometry.outline_mm.map(q => world(p, q)), edge = boundary(panel, input.doc);
    if (outline.length < 3) throw Error(`empty panel outline: ${panel.id}`);
    // Outlines sample curved edges coarsely; test their vertices against the document curve,
    // and require the document corners/grid boundary vertices to be present on the outline.
    compare(panel.id + ' outline', Math.max(...outline.map(q => pointLineDist(q, closedLine(edge)))));
    const corners = panel.kind === 'double' ? [panel.grid[0][0], panel.grid[0].at(-1), panel.grid.at(-1)[0], panel.grid.at(-1).at(-1)] : panel.corners;
    compare(panel.id + ' corners', Math.max(...corners.map(q => pointLineDist(q, closedLine(outline)))));
  }
  return { issues, parts: parts.size, max_error_mm: max_error_m * 1000 };
});
