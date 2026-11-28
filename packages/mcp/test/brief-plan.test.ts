import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { root } from './helpers.ts';
const scratch = join(root, '.agent-work/r69-product/tests'); mkdirSync(scratch, { recursive: true });

function openServer(ws: string) {
  const child = spawn(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], { stdio: ['pipe', 'pipe', 'pipe'] });
  let serial = 0, stderr = '';
  child.stderr.on('data', text => { stderr += text; });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const exited = new Promise(resolve => child.on('close', resolve));
  const request = async (method: string, params: object) => {
    const id = ++serial; child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const line = await lines.next(); assert.equal(line.done, false, stderr);
    const reply = JSON.parse(line.value!); assert.equal(reply.id, id); assert.equal(reply.error, undefined); return reply.result;
  };
  return {
    start: async () => Boolean((await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'r69-test', version: '1' } })).serverInfo),
    call: async (name: string, args: object) => {
      const reply = await request('tools/call', { name, arguments: args });
      return reply.isError ? { error: reply.content[0].text } : { result: JSON.parse(reply.content[0].text) };
    },
    close: async () => { child.stdin.end(); assert.equal(await exited, 0); assert.equal(stderr, ''); },
  };
}

test('R69 reachable MCP route: create, taller, door move, grow, area replacement, side replacement and refusals', async t => {
  const ws = mkdtempSync(join(scratch, 'route-')), server = openServer(ws);
  const sizes: number[] = [], times: number[] = [];
  const call = async (brief: object) => {
    const start = performance.now(), raw = await server.call('brief_set', { brief }); times.push((performance.now() - start) / 1000);
    assert.equal(raw.error, undefined); sizes.push(Buffer.byteLength(JSON.stringify(raw.result))); return raw.result;
  };
  const state = () => JSON.parse(readFileSync(join(ws, 'designs/design-1/state.json'), 'utf8'));
  try {
    assert.equal(await server.start(), true);
    const first = await call({ area_m2: { rect: [{ ft: 12 }, { ft: 20 }] }, use: 'pavilion', form: ['vault'] });
    assert.deepEqual(first.built.plan_m, { ew: 3.66, ns: 6.1 }); assert.deepEqual(first.fields.plan_m, { met: true });
    assert.deepEqual(Object.keys(first.converted), ['plan_m[0]', 'plan_m[1]']);
    assert.deepEqual(state().brief.plan_m, [3.66, 6.1]); assert.equal(state().brief.area_m2, undefined);
    assert.equal(first.architecture.accepted, 'yes'); assert.ok(times[0]! < 15);
    const taller = await call({ headroom_m: 2.6 }); assert.deepEqual(taller.built.plan_m, first.built.plan_m);
    assert.ok(taller.built.height_m > first.built.height_m);
    await call({ openings: [{ kind: 'door', side: 'n' }] });
    const turned = await call({ openings: [{ id: 'door', side: 'w' }] });
    assert.deepEqual(turned.built.plan_m, { ew: 6.1, ns: 3.66 });
    const grown = await call({ plan_m: [3.66 * Math.sqrt(1.2), 6.1 * Math.sqrt(1.2)] });
    assert.deepEqual(state().brief.plan_m, [4.01, 6.68]); assert.equal(state().brief.area_m2, undefined);
    assert.deepEqual(grown.built.plan_m, { ew: 6.68, ns: 4.01 });
    const area = await call({ area_m2: 30 }); assert.equal(state().brief.plan_m, undefined); assert.equal(state().brief.area_m2, 30);
    assert.deepEqual(area.changes.plan, [[6.68, 4.01], [area.built.plan_m.ew, area.built.plan_m.ns]]);
    const sides = await call({ plan_m: [4.01, 6.68] }); assert.equal(state().brief.area_m2, undefined);
    assert.deepEqual(sides.changes.plan, [[area.built.plan_m.ew, area.built.plan_m.ns], [6.68, 4.01]]);
    const file = join(ws, 'designs/design-1/state.json'), saved = readFileSync(file, 'utf8');
    for (const brief of [{ area_m2: 30, plan_m: [4, 7] }, { plan_m: [4, 4], axis: 'ns' },
      { site: { size_m: [3, 8] } }, { form: ['box'] }, { form: ['cage'] },
      { plan_m: null, diameter_m: 5, form: ['dome'], headroom_m: 2.4 },
      { plan_m: null, diameter_m: 7, form: ['dome'], headroom_m: 2.8, height_max_m: 2.8 }]) {
      const reply = await server.call('brief_set', { brief }); assert.match(reply.error, /brief\./);
      if ('form' in brief && brief.form?.[0] === 'cage') assert.equal(reply.error,
        'brief_set.brief.plan_m: sides not yet supported for cage; use vault or shell, or give area_m2');
      assert.ok(Buffer.byteLength(reply.error) <= 300); assert.equal(readFileSync(file, 'utf8'), saved);
    }
    assert.ok(sizes.every(n => n < 1500), sizes.join(',')); assert.ok(times.every(n => n < 15), times.join(','));
    t.diagnostic(`R69 max reply ${Math.max(...sizes)} B; first ${times[0]} s; slowest ${Math.max(...times)} s`);
  } finally { await server.close(); }
});

test('R69 diameter infers dome, respects the cap, and grows without storing area', async t => {
  const ws = mkdtempSync(join(scratch, 'diameter-')), server = openServer(ws), times: number[] = [];
  try {
    assert.equal(await server.start(), true);
    for (const [brief, diameter, height] of [
      [{ diameter_m: 7, height_max_m: 3.2, use: 'shelter' }, 7, 3.2],
      [{ diameter_m: 7 * Math.sqrt(1.2) }, 7.67, 3.2],
    ] as const) {
      const start = performance.now(), reply = await server.call('brief_set', { brief }); times.push((performance.now() - start) / 1000);
      assert.equal(reply.error, undefined); const result = reply.result;
      assert.equal(result.built.kind, 'revolve'); assert.deepEqual(result.built.plan_m, { ew: diameter, ns: diameter });
      assert.equal(result.built.height_m, height); assert.equal(result.architecture.accepted, 'yes');
      const saved = JSON.parse(readFileSync(join(ws, 'designs/design-1/state.json'), 'utf8'));
      assert.deepEqual(saved.brief, { diameter_m: diameter, height_max_m: 3.2, use: 'shelter' });
      assert.ok(Buffer.byteLength(JSON.stringify(result)) < 1500);
    }
    assert.ok(times.every(n => n < 15)); t.diagnostic(`R69 diameter first ${times[0]} s; slowest ${Math.max(...times)} s`);
  } finally { await server.close(); }
});
