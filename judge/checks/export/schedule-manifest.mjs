import { byId, close, groups, manifest, number, row, schedule } from './pack/read.mjs';
import { cutLength, lengthOf } from './pack/geometry.mjs';
export default row('schedule-manifest', input => {
  const m = manifest(input), parts = byId(m.parts), issues = [], members = byId(schedule(input, 'members.csv'), 'mark');
  const panels = byId(schedule(input, 'panels.csv'), 'mark'), docs = byId(input.doc.panels.items);
  const equal = (ok, label) => { if (!ok) issues.push(label); };
  for (const p of parts.values()) {
    const r = (p.kind === 'member' ? members : panels).get(p.id);
    if (!r) { issues.push(`schedule missing part: ${p.id}`); continue; }
    if (p.kind === 'member') {
      equal(r.section === p.material.section && r.shape === p.geometry.shape, `member section/shape differs: ${p.id}`);
      equal(close(r.length_m, cutLength(p), 0.000001), `member cut length differs: ${p.id}`);
      equal(close(r.mass_kg, p.mass_kg, 0.000001), `member mass differs: ${p.id}`);
      if (r.radius_m !== '') equal(close(r.radius_m, p.operations.find(op => op.operation === 'roll')?.radius_mm / 1000, 0.000001), `member radius differs: ${p.id}`);
    } else {
      equal(r.type === p.type_mark && r.kind === p.geometry.kind, `panel type/kind differs: ${p.id}`);
      const d = docs.get(p.id);
      equal(close(r.width_m, d.developed.width_m, 0.000001) && close(r.length_m, d.developed.length_m, 0.000001), `panel dimensions differ from document: ${p.id}`);
      equal(close(r.area_m2, d.area_m2, 0.000001), `panel area differs: ${p.id}`);
      let sizes;
      if (p.geometry.kind === 'double') {
        const g = p.geometry.grid_mm;
        sizes = [Math.max(lengthOf(g[0]), lengthOf(g.at(-1))), Math.max(lengthOf(g.map(r => r[0])), lengthOf(g.map(r => r.at(-1))))]
          .map(n => n / 1000 - input.doc.panels.joint_m);
      } else if (p.geometry.kind !== 'cone' && !d.disc) {
        const points = p.operations.find(op => op.operation === 'cut').outline_mm;
        sizes = [0, 1].map(k => (Math.max(...points.map(q => q[k])) - Math.min(...points.map(q => q[k]))) / 1000);
      }
      if (sizes) equal(sizes.sort((a,b) => a-b).every((v,i) => close(v, [number(r.width_m), number(r.length_m)].sort((a,b) => a-b)[i], 0.001)), `panel blank dimensions differ from manifest: ${p.id}`);
      if (r.radius_m !== '') equal(close(r.radius_m, p.geometry.radius_mm / 1000, 0.000001), `panel radius differs: ${p.id}`);
    }
  }
  for (const r of [...members.values(), ...panels.values()]) if (!parts.has(r.mark)) issues.push(`extra schedule row: ${r.mark}`);
  equal(members.size === m.parts.filter(p => p.kind === 'member').length && panels.size === m.parts.filter(p => p.kind === 'panel').length, 'schedule counts differ');
  const grouped = groups(m.parts), rows = schedule(input, 'types.csv'), seen = new Set();
  for (const r of rows) {
    const key = r.kind + ':' + r.type, ps = grouped.get(key);
    if (seen.has(key) || !ps) { issues.push(`unexpected or repeated type row: ${key}`); continue; }
    seen.add(key);
    equal(close(r.count, ps.length, 0), `type count differs: ${key}`);
    equal(ps.every(p => r.section_or_sheet === (p.material.section ?? p.material.sheet)), `type material differs: ${key}`);
    if (r.kind === 'member') {
      equal(ps.every(p => close(r.length_m, cutLength(p), 0.001)), `type length differs: ${key}`);
      equal(close(r.total_mass_kg, ps.reduce((s,p) => s + number(p.mass_kg), 0), 0.01), `type mass differs: ${key}`);
    } else {
      const first = panels.get(ps[0].id);
      equal(close(r.length_m, first.length_m, 0.000001) && close(r.width_m, first.width_m, 0.000001), `type panel dimensions differ: ${key}`);
      equal(close(r.total_area_m2, ps.reduce((s,p) => s + number(panels.get(p.id).area_m2), 0), 0.00001), `type panel area differs: ${key}`);
    }
  }
  for (const key of grouped.keys()) if (!seen.has(key)) issues.push(`missing type row: ${key}`);
  return { issues, members: members.size, panels: panels.size, types: rows.length };
});
