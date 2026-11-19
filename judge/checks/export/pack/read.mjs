// Independent readers for the current, documented fabrication pack formats.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function readPack(folder) {
  const files = Object.fromEntries(readdirSync(folder).filter(n => /\.(json|csv|dxf|nc1)$/.test(n))
    .map(n => [n, readFileSync(join(folder, n), 'utf8')]));
  return { pack: true, doc: JSON.parse(files['design.json']), files };
}
export function manifest(input) {
  const value = JSON.parse(required(input, 'parts.json'));
  if (!Array.isArray(value.parts)) throw Error('parts.json has no parts array');
  return value;
}
export function required(input, name) {
  if (typeof input.files?.[name] !== 'string') throw Error(`missing ${name}`);
  return input.files[name];
}
export function csv(text) {
  // Tokenise fields as a CSV grammar, including escaped quotes and quoted newlines.
  const records = []; let row = [], at = 0;
  while (at < text.length) {
    if (!row.length && text[at] === '#') { const end = text.indexOf('\n', at); at = end < 0 ? text.length : end + 1; continue; }
    let field = '';
    if (text[at] === '"') {
      at++; let ended = false;
      while (at < text.length) {
        if (text[at] !== '"') { field += text[at++]; continue; }
        if (text[at + 1] === '"') { field += '"'; at += 2; continue; }
        at++; ended = true; break;
      }
      if (!ended) throw Error('unterminated CSV quote');
    } else {
      const begin = at;
      while (at < text.length && !',\r\n'.includes(text[at])) at++;
      field = text.slice(begin, at);
    }
    row.push(field);
    if (text[at] === ',') { at++; continue; }
    if (text[at] === '\r') at++;
    if (at < text.length && text[at] !== '\n') throw Error('invalid CSV separator');
    if (text[at] === '\n') at++;
    records.push(row); row = [];
  }
  if (row.length) records.push([...row, '']);
  const header = records.shift();
  if (!header?.length) throw Error('missing CSV header');
  return { header, rows: records.map(values => {
    if (values.length !== header.length) throw Error('CSV row width differs from header');
    return Object.fromEntries(header.map((key, i) => [key.startsWith('notice:') ? 'notice' : key, values[i]]));
  }) };
}
export const schedule = (input, name) => csv(required(input, name)).rows;
export function number(value) {
  if (value === '' || value == null || !Number.isFinite(Number(value))) throw Error('missing or non-finite number');
  return Number(value);
}
export const close = (a, b, tolerance) => Math.abs(number(a) - number(b)) <= tolerance + 1e-9;
export function byId(items, key = 'id') {
  const out = new Map();
  for (const item of items) {
    if (typeof item[key] !== 'string' || !item[key] || out.has(item[key])) throw Error(`missing or repeated ${key}: ${item[key]}`);
    out.set(item[key], item);
  }
  return out;
}
export function groups(parts) {
  const out = new Map();
  for (const p of parts) {
    if (!p.type_mark) throw Error(`missing type mark: ${p.id}`);
    const key = p.kind + ':' + p.type_mark;
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(p);
  }
  return out;
}
export function row(id, measure) {
  return { id, fabricator: true, applies: input => input.pack === true, run(input) {
    try {
      const { issues, ...evidence } = measure(input);
      const reason = issues.length ? issues[0] : 'all read-back comparisons agree';
      return { score: issues.length ? 0 : 1, evidence: { ...evidence, failures: issues.length, reason: reason.slice(0, 200) },
        fix: issues.length ? 'regenerate the fabrication pack from the supplied design; ' + reason.slice(0, 160) : '' };
    } catch (error) {
      return { score: 0, evidence: { reason: String(error.message).slice(0, 200) }, fix: 'supply a complete, readable fabrication pack matching design.json' };
    }
  } };
}

export function dxf(text) {
  const lines = text.trimEnd().split(/\r?\n/);
  if (lines.length % 2) throw Error('incomplete DXF group pair');
  const pairs = [];
  for (let i = 0; i < lines.length; i += 2) pairs.push([number(lines[i].trim()), lines[i + 1].trim()]);
  const entities = []; let entity;
  for (const pair of pairs) {
    if (pair[0] === 0) { entity = { kind: pair[1], pairs: [] }; entities.push(entity); }
    else if (entity) entity.pairs.push(pair);
  }
  const unitsAt = pairs.findIndex(([code, value]) => code === 9 && value === '$INSUNITS');
  if (unitsAt < 0 || pairs[unitsAt + 1]?.[0] !== 70 || pairs[unitsAt + 1]?.[1] !== '4') throw Error('DXF units are not millimetres');
  if (entities.at(-1)?.kind !== 'EOF') throw Error('DXF has no EOF');
  const blocks = [], inserts = []; let section, block, insert;
  for (const e of entities) {
    if (e.kind === 'SECTION') section = field(e, 2);
    if (e.kind === 'ENDSEC') { section = null; block = null; insert = null; }
    if (section === 'BLOCKS') {
      if (e.kind === 'BLOCK') { block = { name: field(e, 2), outlines: [] }; blocks.push(block); }
      if (e.kind === 'LWPOLYLINE') {
        if (!block) throw Error('outline outside a DXF block');
        const points = []; let x;
        for (const [code, value] of e.pairs) {
          if (code === 10) { if (x !== undefined) throw Error('DXF vertex missing y'); x = number(value); }
          if (code === 20) { if (x === undefined) throw Error('DXF vertex missing x'); points.push([x, number(value)]); x = undefined; }
          if (code === 42 && number(value) !== 0) throw Error('expected straight polygon edges in blank');
        }
        if (x !== undefined || points.length !== number(field(e, 90))) throw Error('DXF vertex count differs');
        block.outlines.push({ points, closed: (number(field(e, 70)) & 1) === 1 });
      }
      if (e.kind === 'ENDBLK') block = null;
    }
    if (section === 'ENTITIES') {
      if (e.kind === 'INSERT') { insert = { name: field(e, 2), marks: [], scale: [41, 42, 43].map(c => number(field(e, c) ?? 1)) }; inserts.push(insert); }
      if (e.kind === 'ATTRIB' && insert && field(e, 2) === 'MARK') insert.marks.push(field(e, 1));
      if (e.kind === 'SEQEND') insert = null;
    }
  }
  return { blocks, inserts };
}
export const field = (entity, code) => entity.pairs.find(p => p[0] === code)?.[1];
export const polygonArea = points => Math.abs(points.reduce((sum, a, i) => {
  const b = points[(i + 1) % points.length]; return sum + a[0] * b[1] - b[0] * a[1];
}, 0)) / 2;

export function nc1(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  if (lines.at(-1) === '') lines.pop();
  const records = lines.filter(l => !l.trimStart().startsWith('**')).map(l => l.trim());
  if (records.shift() !== 'ST' || records.pop() !== 'EN' || records.length !== 20) throw Error('NC1 blank needs ST, 20 header fields and EN');
  const [order, drawing, phase, mark, grade, count, profile, code, length, ...numeric] = records;
  numeric.forEach(number);
  return { order, drawing, phase, mark, grade, count: number(count), profile, code, length_mm: number(length), dimensions: numeric.slice(0, 5).map(number) };
}
