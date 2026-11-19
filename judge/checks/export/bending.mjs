import { byId, close, manifest, number, row, schedule } from './pack/read.mjs';
import { memberGeom } from '../../lib/geom.mjs';
import { add, cross, dist, dot, memberLine, mul, pointLineDist, sub, unit, world } from './pack/geometry.mjs';
export default row('bending', input => {
  const parts = byId(manifest(input).parts), members = byId(input.doc.frame.members), rows = schedule(input, 'bending.csv');
  const tables = new Map(), covered = new Set(), issues = []; let max_error_m = 0;
  for (const r of rows) {
    const ids = JSON.parse(r.part_ids);
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) throw Error('invalid bending part_ids');
    const key = JSON.stringify([r.mark, ids, r.plane_operation]);
    if (!tables.has(key)) tables.set(key, { ids, rows: [] });
    tables.get(key).rows.push(r);
  }
  for (const table of tables.values()) for (const id of table.ids) {
    const p = parts.get(id), m = members.get(id);
    if (!m || p?.kind !== 'member' || covered.has(id)) { issues.push(`missing or repeated bending member: ${id}`); continue; }
    covered.add(id);
    const r0 = table.rows[0], local = p.geometry.centreline_mm, start = local[0], end = local.at(-1);
    const operation = number(r0.plane_operation);
    if (!Number.isInteger(operation)) throw Error('bending plane operation is not an integer');
    const normal = p.operations[operation]?.plane?.normal;
    if (!normal) throw Error(`bending plane missing: ${id}`);
    const c = unit(sub(end, start)), s = unit(cross(normal, c)), t = cross(c, s);
    const expected = memberLine(m), chord = dist(m.start, m.end), direction = unit(sub(m.end, m.start));
    const projected = expected.map(q => dot(sub(q, m.start), direction));
    // Free's serialized endpoint can be emitted twice: an exact 250 mm station and
    // the rounded chord end. Coalesce only byte-equivalent rows; a changed offset still fails.
    const samples = table.rows.filter((r, i, all) => i === 0 || JSON.stringify(r) !== JSON.stringify(all[i - 1]));
    let previous = -Infinity;
    for (const r of samples) {
      const station = number(r.station_mm) / 1000;
      if (station <= previous || station < 0 || station > chord + 0.000001) issues.push(`invalid station order/range: ${id}`);
      previous = station;
      if (r.mark !== p.type_mark || r.section !== p.material.section || !close(r.developed_length_mm, memberGeom(m).length * 1000, 1))
        issues.push(`bending mark, section or developed length differs: ${id}`);
      const localPoint = add(start, add(mul(c, station * 1000), add(mul(s, number(r.offset_mm)), mul(t, number(r.out_of_plane_mm)))));
      const rebuilt = world(p, localPoint);
      let target;
      for (let i = 1; i < projected.length; i++) if (station >= projected[i - 1] - 1e-6 && station <= projected[i] + 1e-6) {
        const fraction = Math.max(0, Math.min(1, (station - projected[i - 1]) / (projected[i] - projected[i - 1])));
        target = add(expected[i - 1], mul(sub(expected[i], expected[i - 1]), fraction)); break;
      }
      if (!target) { issues.push(`station has no document intersection: ${id}`); continue; }
      const error = dist(rebuilt, target); max_error_m = Math.max(max_error_m, error);
      if (!(error <= 0.001)) issues.push(`bending station differs by ${(error * 1000).toFixed(3)} mm: ${id}`);
    }
    const stations = samples.map(r => number(r.station_mm));
    if (!close(stations[0], 0, 0.001) || !close(stations.at(-1), chord * 1000, 0.002)) issues.push(`bending table omits an endpoint: ${id}`);
    if (stations.length !== Math.ceil((chord * 1000 - 0.002) / 250) + 1 || stations.slice(0, -1).some((n, i) => !close(n, i * 250, 0.002)))
      issues.push(`bending table omits a 250 mm station: ${id}`);
  }
  for (const m of members.values()) {
    const curved = memberLine(m).some(q => pointLineDist(q, [m.start, m.end]) > 1e-7);
    if (curved && !covered.has(m.id)) issues.push(`missing curved member table: ${m.id}`);
  }
  return { issues, tables: tables.size, members: covered.size, max_error_mm: max_error_m * 1000 };
});
