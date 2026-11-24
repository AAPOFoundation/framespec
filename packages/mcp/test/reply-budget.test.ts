import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { definitions, instructions } from '../src/tools/index.ts';

type Call = [string, any];
const root = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = join(root, '.agent-work/fs-reply');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'budget-'));
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const blocks = [...read('docs/RECIPES.md').matchAll(/^```json\n([\s\S]*?)^```/gm)].map(m => JSON.parse(m[1]!));
const recipes: Call[][] = blocks.filter(Array.isArray);
const briefs: [string, any][] = [
  ['b01', { use: 'studio', area_m2: 40, headroom_m: 2.4, form: ['vault'], openings: [{ id: 'door', kind: 'door', side: 'n' }] }],
  ['b02', { use: 'shelter', area_m2: 18, headroom_m: 2.1, form: ['vault'], site: { size_m: [5, 8], long_axis: 'ns' }, openings: [{ id: 'door', kind: 'door', side: 's' }] }],
  ['b06', { use: 'studio', area_m2: 50, headroom_m: 2.4, height_max_m: 4, form: ['shell'], openings: [{ id: 'door', kind: 'door', side: 's' }] }],
  ['b09', { use: 'room', area_m2: 30, headroom_m: 2.4, form: ['dome'], openings: [{ id: 'door', kind: 'door', side: 'e' }, { id: 'skylight', kind: 'skylight', side: 'top' }] }],
  ['b16', { use: 'pavilion', height_max_m: 4, site: { size_m: [8, 6] }, openings: [{ id: 'door', kind: 'door', side: 's' }, { id: 'window', kind: 'window', side: 'e' }] }],
  ['b17', { use: 'room', area_m2: 20, headroom_m: 2.4, height_max_m: 3.5, form: ['box'], openings: [{ id: 'door', kind: 'door', side: 's' }, { id: 'window', kind: 'window', side: 'e' }, { id: 'window-2', kind: 'window', side: 'w' }] }],
];
const cageCalls = (name: string, surface: object): Call[] => recipes[3]!.map(([tool, args]) => [tool,
  tool === 'design_new' ? { ...args, name, surface } : tool === 'frame_set' ? {
    rib_section: args.rib_section, purlin_section: args.purlin_section, rib_spacing_m: 3, purlin_spacing_m: 1.5,
  } : args]);
const cases: [string, Call[]][] = recipes.map(calls => [calls[0]![1].name, calls]);
for (const block of blocks.filter(b => !Array.isArray(b))) {
  for (const [id, surface] of block.kind ? [[block.box_m ? 'cage' : 'ring', block]] : Object.entries(block)) cases.push([id, cageCalls(id, surface as object)]);
}
for (const [id, brief] of briefs) cases.push([id, [['brief_set', { design: id, brief }], ['design_score', {}], ['design_export', { format: 'json' }]]]);
const records: { case: string; tool: string; args: any; bytes: number; paged: boolean; reply: any }[] = [];
const stats = (rows: typeof records) => {
  const sizes = rows.map(r => r.bytes).sort((a, b) => a - b), mid = Math.floor(sizes.length / 2);
  return { count: sizes.length, median: sizes.length % 2 ? sizes[mid]! : (sizes[mid - 1]! + sizes[mid]!) / 2, max: Math.max(...sizes) };
};

/** One live MCP stdio session per workflow; each reply can supply the next call. */
async function session(id: string, work: (call: (tool: string, args?: any) => Promise<any>) => Promise<void>) {
  const ws = mkdtempSync(join(run, 'ws-'));
  const child = spawn(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '', serial = 0;
  child.stderr.setEncoding('utf8'); child.stderr.on('data', text => { stderr += text; });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const exited = new Promise<number | null>((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
  const call = async (tool: string, args: any = {}) => {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++serial, method: 'tools/call', params: { name: tool, arguments: args } }) + '\n');
    const line = await lines.next(); assert.equal(line.done, false, `${id}: server ended: ${stderr}`);
    const response = JSON.parse(line.value!); assert.equal(response.id, serial); assert.equal(response.error, undefined);
    const reply = response.result; assert.equal(reply.isError, undefined, `${id}/${tool}: ${reply.content[0].text}`);
    const text = reply.content[0].text;
    if (tool === 'catalog_find') assert.doesNotMatch(text, /https?:\/\//, 'catalogue replies keep source URLs in data files');
    records.push({ case: id, tool, args, bytes: Buffer.byteLength(text), reply: JSON.parse(text), paged: tool === 'catalog_find' || (tool === 'design_describe' && (args.list !== undefined || args.limit !== undefined)) });
    return JSON.parse(text);
  };
  try { await work(call); } finally { child.stdin.end(); assert.equal(await exited, 0, stderr); assert.equal(stderr, ''); }
}

const jobs = JSON.parse(read('judge/jobs.json')).jobs;
// The target-height Free recipe changes only its controls and adds the JSON export.
assert.deepEqual(recipes.slice(0, 3), jobs.slice(0, 3).map((j: any) => j.steps));
assert.deepEqual({ ...recipes[3]![0]![1], surface: jobs[3].steps[0][1].surface }, jobs[3].steps[0][1]);
assert.deepEqual(recipes[3]![0]![1].surface, { kind: 'patch', size_m: [6, 6], heights_m: [[1, 1, 1, 1], [1, 4.6, 4.6, 1], [1, 4.6, 4.6, 1], [1, 1, 1, 1]] });
assert.deepEqual(recipes[3]!.slice(1, 4), jobs[3].steps.slice(1, 4));
assert.deepEqual(recipes[3]!.slice(4), [['design_export', { format: 'json' }], ['design_export', { format: 'schedule', out: 'pack' }]]);
assert.equal(cases.length, 18);
let offered = 0;

const replayTry = async (reply: any, call: (tool: string, args?: any) => Promise<any>) => {
  if (!reply.try) return;
  offered++;
  const fixed = await call(reply.try.tool, reply.try.arguments);
  const arch = reply.architecture?.accepted === 'no';
  const before = arch ? reply.architecture.total : (reply.score ?? reply).total;
  const after = arch ? (fixed.architecture ?? fixed.score?.architecture)?.total : (fixed.score ?? fixed).total;
  assert.ok(after > before, `try must improve ${arch ? 'architecture' : 'fabrication'} total: ${before} -> ${after}`);
};
for (const [id, calls] of cases) await test(`${id}: documented workflow over MCP stdio`, async () => session(id, async call => {
  // Preserve the published sequence. Replay suggestions immediately; these recipes offer none unless a total needs repair.
  for (const [tool, args] of calls) await replayTry(await call(tool, args), call);
  await call('design_describe');
  await call('design_describe', { list: 'types', limit: 3 });
  if (id === 'vault') for (const kind of ['sections', 'sheets', 'limits', 'profiles']) await call('catalog_find', { kind });
}));
await test('paged diagnostics retain full measurements and weighted checks', async () => session('details', async call => {
  for (const [tool, args] of recipes[0]!) await call(tool, args);
  const score = await call('design_score');
  let offset: number | null = 0; const rows: any[] = [];
  do {
    const page = await call('design_describe', { limit: 8, offset });
    assert.equal(page.list, 'details'); assert.ok(page.rows.length > 0);
    rows.push(...page.rows); offset = page.next_offset;
  } while (offset !== null);
  const checks = rows.filter(r => r.field === 'checks').map(r => r.value);
  assert.deepEqual(checks.map(({ id, score }: any) => ({ id, score })), score.checks.map(({ id, score }: any) => ({ id, score })));
  assert.ok(checks.every(r => typeof r.weight === 'number'));
  assert.ok(rows.some(r => r.field === 'drivers'));
}));
await test('an offered try raises the total over MCP stdio', async () => {
  // The reachable repair in steer.test.ts prevents the try assertion from passing vacuously.
  await session('repair', async call => {
    await call('brief_set', { design: 'repair', brief: briefs[0]![1] });
    const rules = (await call('design_describe')).frame;
    await call('frame_set', { ...rules, purlin_section: 'SHS50x50x3.0', rib_spacing_m: 5 });
    const reply = await call('brief_set', { brief: {} });
    assert.equal(reply.try?.tool, 'frame_set'); await replayTry(reply, call);
  });
  assert.ok(offered > 0);
});
await test('all recorded replies fit the size budget and the contract stays within 9,000 bytes', t => {
  const corpus = records.filter(r => cases.some(([id]) => id === r.case));
  const report = { corpus: stats(corpus), corpusOrdinary: stats(corpus.filter(r => !r.paged)), all: stats(records), ordinary: stats(records.filter(r => !r.paged)), offered,
    tools: Object.fromEntries([...new Set(records.map(r => r.tool))].map(tool => [tool, stats(records.filter(r => r.tool === tool))])), records };
  writeFileSync(join(run, 'sizes.json'), JSON.stringify(report, null, 2) + '\n');
  t.diagnostic(`sizes: ${join(run, 'sizes.json')}`);
  t.diagnostic(JSON.stringify({ all: report.all, ordinary: report.ordinary, offered }));
  for (const row of records.filter(r => !r.paged)) assert.ok(row.bytes <= 2500, `${row.case}/${row.tool}: ${row.bytes} B > 2500`);
  assert.ok(report.corpus.median <= 1500, `corpus median ${report.corpus.median} B > 1500`);
  assert.ok(report.corpusOrdinary.median <= 1500, `ordinary corpus median ${report.corpusOrdinary.median} B > 1500`);
  assert.ok(report.all.median <= 1500, `median ${report.all.median} B > 1500`);
  assert.ok(report.ordinary.median <= 1500, `ordinary median ${report.ordinary.median} B > 1500`);
  assert.ok(Buffer.byteLength(JSON.stringify(definitions) + instructions) <= 9000, 'contract exceeds 9,000 bytes');
});
