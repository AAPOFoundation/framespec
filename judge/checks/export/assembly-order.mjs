import { byId, manifest, row } from './pack/read.mjs';
import { boundary, closedLine, memberLine, touches } from './pack/geometry.mjs';
export default row('assembly-order', input => {
  const parts = byId(manifest(input).parts), issues = [], paths = new Map(), kinds = new Map();
  for (const m of input.doc.frame.members) { paths.set(m.id, memberLine(m)); kinds.set(m.id, 'member'); }
  for (const p of input.doc.panels.items) { paths.set(p.id, closedLine(boundary(p, input.doc))); kinds.set(p.id, 'panel'); }
  const ids = [...paths.keys()], graph = new Map(ids.map(id => [id, new Set()]));
  // Contact comes from document geometry, never the manifest's predecessors, groups or disconnected_starts.
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = ids[i], b = ids[j];
    if (touches(paths.get(a), paths.get(b))) { graph.get(a).add(b); graph.get(b).add(a); }
  }
  const component = new Map(); let components = 0;
  for (const id of ids) if (!component.has(id)) {
    const pending = [id]; component.set(id, ++components);
    while (pending.length) for (const neighbour of graph.get(pending.pop()))
      if (kinds.get(neighbour) === kinds.get(id) && !component.has(neighbour)) { component.set(neighbour, components); pending.push(neighbour); }
  }
  const ordered = [...parts.values()].sort((a, b) => a.assembly.step - b.assembly.step), placed = new Set(), started = new Set();
  for (const [i, p] of ordered.entries()) {
    if (!graph.has(p.id)) { issues.push(`unknown assembly part: ${p.id}`); continue; }
    if (p.assembly.step !== i + 1) issues.push(`assembly step missing or repeated: ${p.id}`);
    const neighbours = graph.get(p.id), group = component.get(p.id);
    if (started.has(group) && ![...neighbours].some(id => placed.has(id) && component.get(id) === group)) issues.push(`no earlier touching part in group: ${p.id}`);
    if (kinds.get(p.id) === 'panel') {
      const missing = [...neighbours].filter(id => kinds.get(id) === 'member' && !placed.has(id));
      if (missing.length) issues.push(`panel ${p.id} precedes supporting member ${missing[0]}`);
    }
    for (const id of p.assembly.predecessors)
      if (!placed.has(id) || !neighbours.has(id)) issues.push(`predecessor absent, late or not touching: ${p.id}/${id}`);
    placed.add(p.id); started.add(group);
  }
  for (const id of ids) if (!placed.has(id)) issues.push(`part missing from assembly: ${id}`);
  return { issues, parts: ordered.length, groups: components };
});
