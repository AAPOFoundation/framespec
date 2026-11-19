import { byId, dxf, groups, manifest, polygonArea, required, row } from './pack/read.mjs';
import { blankArea } from './pack/geometry.mjs';
export default row('dxf-blanks', input => {
  const parsed = dxf(required(input, 'blanks.dxf')), docs = byId(input.doc.panels.items), issues = [];
  const types = groups(manifest(input).parts.filter(p => p.kind === 'panel' && docs.get(p.id)?.kind !== 'double'));
  const blocks = byId(parsed.blocks, 'name'), seenMarks = new Set(); let max_area_error_ratio = 0;
  for (const [key, parts] of types) {
    const name = parts[0].type_mark, block = blocks.get(name);
    if (!block) { issues.push(`missing block: ${name}`); continue; }
    if (block.outlines.length !== 1) { issues.push(`expected one outline in block: ${name}`); continue; }
    const outline = block.outlines[0];
    if (!outline.closed || outline.points.length < 3) issues.push(`open or empty outline: ${name}`);
    const area_m2 = polygonArea(outline.points) / 1e6;
    for (const part of parts) {
      const expected = blankArea(docs.get(part.id), input.doc.panels.joint_m), error = Math.abs(area_m2 / expected - 1);
      max_area_error_ratio = Math.max(max_area_error_ratio, error);
      if (!(expected > 0 && error <= 0.005)) issues.push(`blank area differs by ${(error * 100).toFixed(3)}%: ${part.id}`);
    }
    if (parsed.inserts.filter(p => p.name === name).length !== parts.length) issues.push(`INSERT quantity differs: ${key}`);
  }
  for (const name of blocks.keys()) if (!types.has('panel:' + name)) issues.push(`unexpected block: ${name}`);
  for (const insert of parsed.inserts) {
    const parts = types.get('panel:' + insert.name);
    if (!parts || insert.marks.length !== 1 || !parts.some(p => p.id === insert.marks[0]) || seenMarks.has(insert.marks[0])) issues.push(`wrong or repeated INSERT mark: ${insert.name}`);
    if (insert.scale.some(s => s !== 1)) issues.push(`INSERT scales a millimetre blank: ${insert.name}`);
    seenMarks.add(insert.marks[0]);
  }
  return { issues, blocks: blocks.size, inserts: parsed.inserts.length, max_area_error_ratio };
});
