import { byId, close, groups, manifest, row, schedule } from './pack/read.mjs';
export default row('parts-once', input => {
  const m = manifest(input), parts = byId(m.parts), expected = [
    ...input.doc.frame.members.map(p => ({ ...p, kind: 'member' })),
    ...input.doc.panels.items.map(p => ({ ...p, kind: 'panel' })),
  ], issues = [];
  for (const p of expected) if (parts.get(p.id)?.kind !== p.kind) issues.push(`missing or wrong kind: ${p.id}`);
  const ids = new Set(expected.map(p => p.id));
  for (const p of parts.values()) if (!ids.has(p.id)) issues.push(`unexpected part: ${p.id}`);
  const types = groups(m.parts), rows = schedule(input, 'types.csv'), seen = new Set();
  for (const r of rows) {
    const key = r.kind + ':' + r.type, group = types.get(key);
    if (seen.has(key) || !group || !close(group.length, r.count, 0)) issues.push(`type quantity differs: ${key}`);
    seen.add(key);
  }
  for (const [key, parts] of types) {
    if (!seen.has(key)) issues.push(`type absent from types.csv: ${key}`);
    if (parts.some(p => p.type_quantity !== parts.length)) issues.push(`manifest type quantity differs: ${key}`);
  }
  for (const [key, expectedCount] of Object.entries({ members: input.doc.frame.members.length, panels: input.doc.panels.items.length,
    parts: expected.length, member_types: [...types.keys()].filter(k => k.startsWith('member:')).length,
    panel_types: [...types.keys()].filter(k => k.startsWith('panel:')).length }))
    if (m.counts?.[key] !== expectedCount) issues.push(`manifest count differs: ${key}`);
  return { issues, parts: parts.size, types: types.size };
});
