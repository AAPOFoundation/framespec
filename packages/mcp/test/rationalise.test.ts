import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call, document, jobsFile, workspace } from './helpers.ts';

const free = jobsFile.jobs.find((j: any) => j.id === 'free').steps as [string, any][];
const asymmetric = { kind: 'patch', size_m: [6, 6], heights_m: [[0, 1, 1, 0], [1, 3, 3, 1], [1.4, 3, 3, 1], [0, 1, 1, 0.5]] };
async function build(profile: string, surface: any = free[0]![1].surface, ws = workspace()) {
  await call(ws, 'design_new', { name: 'form', profile, surface });
  await call(ws, 'frame_set', free[1]![1]);
  return { ws, result: await call(ws, 'panels_set', free[2]![1]) };
}

test('panels_set rationalises the free job under conventional-2026 and reports the counts, the worst fit, kink and divergence', async () => {
  const { result } = await build('conventional-2026'), r = result.rationalised;
  assert.equal(r.panels, 40);
  assert.ok(r.moulds >= 1 && r.moulds < 14, `${r.moulds} moulds`);
  assert.equal(Object.values(r.processes as Record<string, number>).reduce((a, b) => a + b, 0), 40);
  assert.ok(r.processes.moulded >= r.moulds);
  assert.ok(r.worst_fit_mm <= 3 && r.worst_kink_deg <= 3 && r.worst_divergence_mm <= 6, JSON.stringify(r));
  assert.equal(r.unformable, 0); assert.equal('first_unformable' in r, false);
});

test('under robotic-forming the same surface is formed by robot and cold bending, with no mould', async () => {
  const { result, ws } = await build('robotic-forming'), r = result.rationalised;
  assert.equal(r.moulds, 0); assert.ok(r.processes.robotic > 0); assert.equal(r.unformable, 0);
  assert.deepEqual((await document(ws)).panels.moulds, []);
});

test('a design conventional-2026 cannot form says which panel, by which process, the measured figure, and the remedy; robotic-forming forms it', async () => {
  const { result } = await build('conventional-2026', asymmetric), r = result.rationalised;
  assert.ok(r.unformable > 0, JSON.stringify(r));
  const first = r.first_unformable[0];
  assert.match(first.panel, /^P\d+$/); assert.equal(first.process, 'moulded');
  assert.match(first.figure, /family of 2/); assert.match(first.figure, /fits at [\d.]+ mm against 3 mm/);
  assert.match(r.remedy, /smaller panels/); assert.match(r.remedy, /max_width_m/); assert.match(r.remedy, /robotic-forming/);
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 8192);
  assert.equal((await build('robotic-forming', asymmetric)).result.rationalised.unformable, 0);
});

test('the schedule carries process and mould on every panel row and a mould depot with one row per mould', async () => {
  const { ws } = await build('conventional-2026'), out = await call(ws, 'design_export', { format: 'schedule' }), dir = (f: string) => join(ws, out.files.find((x: any) => x.path.endsWith(f)).path);
  const doc = await document(ws), lines = (f: string) => readFileSync(dir(f), 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
  const panels = lines('panels.csv'), depot = lines('moulds.csv');
  assert.equal(panels.length, doc.panels.items.length);
  assert.ok(readFileSync(dir('panels.csv'), 'utf8').split('\n')[0]!.startsWith('mark,type,kind,width_m,length_m,radius_m,area_m2,process,mould,'));
  assert.equal(depot.length, doc.panels.moulds.length);
  for (const row of depot) {
    const on = panels.filter(p => p[8] === row[0]);
    assert.equal(Number(row[1]), on.length); assert.deepEqual(row[2]!.split(' '), on.map(p => p[0]));
    assert.ok([3, 4, 5].every(k => Number(row[k]) > 0)); assert.equal(Number(row[6]), 0.003);
  }
  assert.equal(panels.filter(p => p[7] === 'moulded').length, panels.filter(p => p[8]).length);
  const rows = (await call(ws, 'design_describe', { list: 'panels', limit: 5 })).rows;
  assert.ok(rows.every((r: any) => r.process && 'mould' in r));
});

test('a design of cylinders alone records cold-bent on each, exports the process column with no mould and no depot', async () => {
  const ws = workspace(), vault = jobsFile.jobs[0].steps as [string, any][];
  for (const [tool, args] of vault.slice(0, 3)) await call(ws, tool, args);
  const out = await call(ws, 'design_export', { format: 'schedule' });
  assert.deepEqual(out.files.map((f: any) => f.path.split('/').at(-1)), ['members.csv', 'panels.csv', 'types.csv', 'parts.json', 'bending.csv', '*.nc1', 'preview.html']);
  assert.equal(out.files[5].count, 2);
  for (const name of ['M1.nc1', 'M2.nc1']) assert.ok(readFileSync(join(ws, out.files[5].path.replace('*.nc1', name))).length > 0);
  const lines = readFileSync(join(ws, out.files[1].path), 'utf8').split('\n'), rows = lines.slice(1).filter(l => /^P\d+,/.test(l)).map(l => l.split(','));
  assert.ok(lines[0]!.startsWith('mark,type,kind,width_m,length_m,radius_m,area_m2,process,mould,'));
  assert.ok(rows.length > 0 && rows.every(r => r[2] === 'cylinder' && r[7] === 'cold-bent' && r[8] === ''));
  assert.deepEqual((await document(ws)).panels.moulds, []);
});
