import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = join(root, '.agent-work/fs-fix6/tool-tests'); mkdirSync(scratch, { recursive: true });
const frame = { rib_section: 'SHS150x150x6.0', rib_spacing_m: 0.6, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 0.6 };

test('10 m horn frame and mm patch creation refuse within one second and the stdio server still answers', async () => {
  const child = spawn(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', mkdtempSync(join(scratch, 'ws-'))]);
  let id = 0;
  const pending = new Map<number, (value: any) => void>();
  createInterface({ input: child.stdout }).on('line', line => { const value = JSON.parse(line); pending.get(value.id)?.(value); });
  const rpc = (method: string, params: object) => new Promise<any>((resolve, reject) => {
    const serial = ++id, timeout = setTimeout(() => { pending.delete(serial); reject(Error('stdio response timed out')); }, 2000);
    pending.set(serial, value => { clearTimeout(timeout); pending.delete(serial); resolve(value); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: serial, method, params }) + '\n');
  });
  const server = {
    start: async () => !!(await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'repair-test', version: '1' } })).result,
    call: async (name: string, args: object) => {
      const value = await rpc('tools/call', { name, arguments: args }), text = value.result?.content?.[0]?.text;
      return value.result?.isError ? { error: text } : { result: JSON.parse(text) };
    },
    close: () => new Promise<void>(resolve => { child.once('exit', () => resolve()); child.stdin.end(); setTimeout(() => child.kill(), 1000).unref(); }),
  };
  try {
    assert.equal(await server.start(), true);
    for (const [name, surface, rules] of [
      ['horn', { kind: 'revolve', profile: { start: [10, 0], segments: [{ to: [0, 10], radius_m: 10, bulge: 'left' }] } }, frame],
      ['mm-patch', { kind: 'patch', size_m: [6000, 6000], heights_m: [[0, 1000, 1000, 0], [1000, 3000, 3000, 1000], [1000, 3000, 3000, 1000], [0, 1000, 1000, 0]] },
        { ...frame, rib_spacing_m: 1.2, purlin_spacing_m: 1.2 }],
    ] as const) {
      const start = performance.now();
      const created = await server.call('design_new', { name, surface });
      const response = name === 'mm-patch' ? created : await server.call('frame_set', { design: name, ...rules });
      assert.ok(performance.now() - start < 1000, JSON.stringify(response));
      assert.match(response.error, name === 'horn' ? /End the profile at the ring.*pointed cap section/ : /dimension limits.*coordinates are metres/);
      const alive = await server.call('catalog_find', { kind: 'sheets' }); assert.ok(!alive.error, alive.error);
    }
  } finally { await server.close(); }
});
