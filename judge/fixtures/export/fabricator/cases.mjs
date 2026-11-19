// Known-goods are immutable product captures. Faults alter the exported bytes in memory only.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCheck } from '../../../lib/api.mjs';
import { packChecks } from '../../../checks/export/pack/suite.mjs';
import { csv, readPack } from '../../../checks/export/pack/read.mjs';
const here = fileURLToPath(new URL('.', import.meta.url));
const fixture = name => readPack(join(here, name));
const specifications = JSON.parse(readFileSync(join(here, 'cases.json'), 'utf8'));
const quote = value => /[",\n\r]/.test(String(value)) ? '"' + String(value).replaceAll('"', '""') + '"' : String(value);
function changeCsv(input, file, edit) {
  const table = csv(input.files[file]); edit(table.rows);
  input.files[file] = [table.header, ...table.rows.map(row => table.header.map(key => row[key.startsWith('notice:') ? 'notice' : key]))]
    .map(row => row.map(quote).join(',')).join('\n') + '\n';
}
export function seed(input, fault) {
  input = structuredClone(input);
  const m = JSON.parse(input.files['parts.json']);
  if (fault === 'missing-part') m.parts.shift();
  else if (fault === 'member-2mm-long') {
    const p = m.parts.find(p => p.id === 'purlin-1-1');
    p.geometry.centreline_mm.at(-1)[0] += 2;
    p.operations.find(op => op.operation === 'cut').length_mm += 2;
  } else if (fault === 'panel-before-purlin') {
    const index = m.parts.findIndex(p => p.id === 'P1'), [panel] = m.parts.splice(index, 1);
    m.parts.splice(m.parts.findIndex(p => p.id === 'purlin-1-1'), 0, panel);
    // Keep steps and declared predecessors consistent: only the actual support ordering is wrong.
    const placed = new Set();
    m.parts.forEach((p, i) => { p.assembly.step = i + 1; p.assembly.predecessors = p.assembly.predecessors.filter(id => placed.has(id)); placed.add(p.id); });
  } else if (fault === 'member-mass-20g-off') m.parts.find(p => p.kind === 'member').mass_kg += 0.02;
  else if (fault === 'placed-panel-2mm-off') m.parts.find(p => p.kind === 'panel').placement.origin_m[2] += 0.002;
  else if (fault === 'type-quantity-off') m.parts[0].type_quantity++;
  else if (fault === 'dxf-outline-open') {
    input.files['blanks.dxf'] = input.files['blanks.dxf'].replace(/(0\nLWPOLYLINE\n[\s\S]*?\n70\n)1\n/, '$10\n');
  } else if (fault === 'dxf-area-1percent-off') {
    const lines = input.files['blanks.dxf'].split('\n'); let outline = false, changed = false;
    for (let i = 0; i + 1 < lines.length; i += 2) {
      if (lines[i] === '0') {
        if (outline) break;
        outline = lines[i + 1] === 'LWPOLYLINE';
      } else if (outline && lines[i] === '10') { lines[i + 1] = String(Number(lines[i + 1]) * 1.01); changed = true; }
    }
    if (!changed) throw Error('no outline to seed');
    input.files['blanks.dxf'] = lines.join('\n');
  } else if (fault === 'dxf-insert-missing') {
    input.files['blanks.dxf'] = input.files['blanks.dxf'].replace(/0\nINSERT\n[\s\S]*?0\nSEQEND\n/, '');
  } else if (fault === 'sagitta-3mm-off' || fault === 'spatial-bend-3mm-off') {
    changeCsv(input, 'bending.csv', rows => {
      const r = rows.find(r => Number(r.station_mm) === 250), key = fault === 'sagitta-3mm-off' ? 'offset_mm' : 'out_of_plane_mm';
      r[key] = Number(r[key]) + 3;
    });
  } else if (fault === 'nc1-length-5mm-off') {
    const file = Object.keys(input.files).find(n => n.endsWith('.nc1')), lines = input.files[file].split('\n');
    const fields = lines.flatMap((line, i) => line.startsWith('  ') ? [i] : []);
    lines[fields[8]] = '  ' + (Number(lines[fields[8]]) + 5); input.files[file] = lines.join('\n');
  } else if (fault === 'nc1-type-missing') delete input.files[Object.keys(input.files).find(n => n.endsWith('.nc1'))];
  else if (fault === 'schedule-length-2mm-off') changeCsv(input, 'members.csv', rows => { rows[0].length_m = Number(rows[0].length_m) + 0.002; });
  else if (fault === 'panel-type-off') changeCsv(input, 'panels.csv', rows => { rows[0].type = 'T999'; });
  else throw Error(`unknown pack fault: ${fault}`);
  input.files['parts.json'] = JSON.stringify(m);
  return input;
}
export async function fabricatorCases() {
  const checks = await packChecks(), rows = [], context = { thresholds: { checks: {} } };
  for (const name of ['vault', 'free', 'entrance']) {
    const input = fixture(name), provenance = JSON.parse(input.files['provenance.json']);
    const hashesOK = Object.entries(provenance.sha256).every(([file, hash]) => createHash('sha256').update(input.files[file]).digest('hex') === hash);
    rows.push({ check: 'export:pack-provenance', case: name, kind: 'good', score: +hashesOK, ok: hashesOK });
    for (const check of checks) {
      const r = await runCheck(check, input, context);
      rows.push({ check: check.id, case: name, kind: 'good', score: r.score, ok: r.status === 'ok' && r.score === 1, reason: r.evidence?.reason });
    }
  }
  for (const c of specifications) {
    const check = checks.find(check => check.id === c.row), r = await runCheck(check, seed(fixture(c.fixture), c.fault), context);
    rows.push({ check: c.row, case: c.id, kind: 'bad', score: r.score, ok: r.status === 'ok' && r.score <= c.max, reason: r.evidence?.reason });
  }
  for (const check of checks) {
    const good = rows.some(r => r.check === check.id && r.kind === 'good'), bad = rows.some(r => r.check === check.id && r.kind === 'bad');
    rows.push({ check: 'export:pack-registration', case: check.id, kind: 'good', score: +(good && bad), ok: good && bad });
  }
  rows.push({ check: 'export:pack-registration', case: 'eight independent rows', kind: 'good', score: +(checks.length === 8), ok: checks.length === 8 });
  return rows;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rows = await fabricatorCases();
  for (const r of rows) console.log(`${r.ok ? 'ok' : 'MISS'} ${r.kind} ${r.score} ${r.check}/${r.case}: ${r.reason ?? 'registered/hash verified'}`);
  process.exitCode = rows.every(r => r.ok) ? 0 : 1;
}
