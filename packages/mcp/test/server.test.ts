import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { PassThrough, Readable, Writable } from 'node:stream';
import { join } from 'node:path';
import { createSession } from '../src/server.ts';
import { transport, MAX_FRAME_BYTES } from '../src/transport.ts';
import { result } from '../src/result.ts';
import { workspace as options } from '../src/workspace.ts';
import { jobsFile, root, tree, workspace } from './helpers.ts';

const request = (id: number | string | null, method: string, params?: any) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
async function wire(chunks: (string | Buffer)[]) {
  const output = new PassThrough(), captured: Buffer[] = [];
  output.on('data', (chunk: Buffer) => captured.push(chunk));
  await transport(createSession(workspace()), Readable.from(chunks), output);
  output.end();
  return Buffer.concat(captured).toString().trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
}

test('stdio initialize, discovery, ping and all five job calls drain before EOF', () => {
  const ws = workspace(), messages = [request(1, 'initialize', { protocolVersion: '2025-06-18' }),
    { jsonrpc: '2.0', method: 'notifications/initialized' }, request(2, 'tools/list'), request(3, 'ping'),
    ...jobsFile.jobs[0].steps.map(([name, args]: any, i: number) => request(i + 4, 'tools/call', { name, arguments: args }))];
  const run = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input: messages.map(m => JSON.stringify(m)).join('\n') + '\n', encoding: 'utf8', timeout: 10000,
  });
  assert.equal(run.error, undefined); assert.equal(run.status, 0, run.stderr); assert.equal(run.stderr, '');
  const responses = run.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(responses.map(r => r.id), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(responses[0].result.protocolVersion, '2025-06-18'); assert.match(responses[0].result.instructions, /preliminary/);
  assert.equal(responses[1].result.tools.length, 7); assert.deepEqual(responses[2].result, {});
  for (const response of responses.slice(3)) {
    assert.equal(response.result.isError, undefined); assert.equal(response.result.content.length, 1);
    assert.equal(response.result.content[0].type, 'text'); assert.ok(JSON.parse(response.result.content[0].text).id);
  }
  assert.equal(JSON.parse(responses.at(-1).result.content[0].text).accepted, 'yes');
});

test('CLI defaults to cwd and refuses invalid options without creating a workspace', () => {
  const ws = workspace(), server = join(root, 'packages/mcp/src/server.ts');
  const run = spawnSync(process.execPath, [server], { cwd: ws, encoding: 'utf8', timeout: 10000,
    input: JSON.stringify(request(1, 'tools/call', { name: 'design_new', arguments: jobsFile.jobs[0].steps[0][1] })) });
  assert.equal(run.status, 0); assert.ok(tree(ws)['designs/vault/state.json']);
  const before = tree(ws);
  for (const args of [['--workspace'], ['--unknown'], ['--workspace', join(ws, 'missing')]]) {
    const failed = spawnSync(process.execPath, [server, ...args], { cwd: ws, encoding: 'utf8', timeout: 10000 });
    assert.equal(failed.status, 2); assert.equal(failed.stdout, ''); assert.equal(failed.stderr, '');
  }
  assert.deepEqual(tree(ws), before);
  assert.equal(options([], ws), ws); assert.equal(options(['--workspace', '.'], ws), ws);
});

test('real tools/list exposes seven plain object schemas within the client contract budget', () => {
  const run = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', workspace()], {
    input: [request(1, 'initialize'), request(2, 'tools/list')].map(m => JSON.stringify(m)).join('\n') + '\n',
    encoding: 'utf8', timeout: 10000,
  });
  assert.equal(run.error, undefined); assert.equal(run.status, 0, run.stderr); assert.equal(run.stderr, '');
  const [initialized, listed] = run.stdout.trim().split('\n').map(line => JSON.parse(line).result);
  assert.equal(listed.tools.length, 7);
  for (const { name, inputSchema } of listed.tools) {
    assert.equal(inputSchema.type, 'object', name);
    assert.ok(inputSchema.properties && !Array.isArray(inputSchema.properties), name);
    assert.ok(Array.isArray(inputSchema.required), name);
    assert.equal(inputSchema.additionalProperties, false, name);
    for (const key of ['oneOf', 'allOf', 'anyOf', 'not', 'if', 'then', 'else', '$ref']) {
      assert.equal(Object.hasOwn(inputSchema, key), false, `${name}: top-level ${key}`);
    }
  }
  assert.ok(Buffer.byteLength(JSON.stringify(listed.tools) + initialized.instructions) <= 9000);
});

test('design_new refuses both or neither input alternatives without writes, then accepts either', async () => {
  const ws = workspace(), receive = createSession(ws), surface = jobsFile.jobs[0].steps[0][1].surface;
  for (const args of [{}, { surface, spec: { surface } }]) {
    const before = tree(ws), response: any = await receive(request(1, 'tools/call', { name: 'design_new', arguments: args }));
    assert.equal(response.result.isError, true);
    assert.match(response.result.content[0].text, args.spec ?
      /design_new\.surface: surface and spec both given; resend \{"spec":\{"surface":…\}\} \(spec carries its own surface\), or pass surface alone/ :
      /design_new\.surface: neither surface nor spec given; pass either surface alone, or spec with its surface inside, not both/);
    assert.deepEqual(tree(ws), before);
  }
  for (const args of [{ surface }, { spec: { surface } }]) {
    const response: any = await receive(request(2, 'tools/call', { name: 'design_new', arguments: args }));
    assert.equal(response.result.isError, undefined);
    assert.ok(JSON.parse(response.result.content[0].text).id);
  }
});

test('stream framing handles fragmented UTF-8, CRLF, empty lines and a final unterminated request', async () => {
  const bytes = Buffer.from(JSON.stringify(request('café', 'ping'))), split = bytes.indexOf(Buffer.from('é')) + 1;
  const responses = await wire([bytes.subarray(0, split), bytes.subarray(split), '\r\n\n', JSON.stringify(request(null, 'ping'))]);
  assert.deepEqual(responses, [{ jsonrpc: '2.0', id: 'café', result: {} }, { jsonrpc: '2.0', id: null, result: {} }]);
});

test('malformed and oversized frames recover at the next newline', async () => {
  const responses = await wire(['{oops\n', Buffer.alloc(MAX_FRAME_BYTES + 1, 120), '\n', JSON.stringify(request(9, 'ping'))]);
  assert.equal(responses[0].error.code, -32700); assert.equal(responses[1].error.code, -32600);
  assert.equal(responses[1].id, null); assert.deepEqual(responses[2], { jsonrpc: '2.0', id: 9, result: {} });
});

test('invalid envelopes, parameters and methods receive JSON-RPC errors', async () => {
  const receive = createSession(workspace());
  for (const bad of [null, [], { jsonrpc: '1.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: {}, method: 'ping' }]) {
    assert.equal((await receive(bad) as any).error.code, -32600);
  }
  assert.equal((await receive(request(1, 'ping', [])) as any).error.code, -32602);
  assert.equal((await receive(request(2, 'missing')) as any).error.code, -32601);
  assert.equal((await receive(request(3, 'initialize', { protocolVersion: 'unknown' })) as any).result.protocolVersion, '2025-11-25');
});

test('notifications stay silent and cannot edit designs', async () => {
  const ws = workspace(), receive = createSession(ws);
  assert.equal(await receive({ jsonrpc: '2.0', method: 'tools/call',
    params: { name: 'design_new', arguments: jobsFile.jobs[0].steps[0][1] } }), undefined);
  assert.deepEqual(tree(ws), {});
});

test('tool refusals are text results with isError and leave the connection usable', async () => {
  const receive = createSession(workspace());
  for (const params of [{ name: 'missing' }, { name: '__proto__' }, { name: 'design_new', arguments: null },
    { name: 'design_new', arguments: [] }, { name: 'design_new', arguments: {} }]) {
    const response: any = await receive(request(1, 'tools/call', params));
    assert.equal(response.result.isError, true); assert.equal(response.result.content.length, 1);
    assert.ok(Buffer.byteLength(response.result.content[0].text) <= 300);
  }
  assert.deepEqual(await receive(request(2, 'ping')), { jsonrpc: '2.0', id: 2, result: {} });
});

test('concurrent session calls serialize edits and copy caller arguments', async () => {
  const receive = createSession(workspace()), surface = jobsFile.jobs[0].steps[0][1].surface;
  const args = { surface }, before = JSON.stringify(args);
  const answers: any[] = await Promise.all([1, 2].map(id => receive(request(id, 'tools/call', { name: 'design_new', arguments: args }))));
  assert.deepEqual(answers.map(a => JSON.parse(a.result.content[0].text).id), ['design-1', 'design-2']);
  assert.equal(JSON.stringify(args), before);
});

test('transport awaits writes and handles a broken output without unhandled errors', async () => {
  let pending = false, writes = 0;
  const output = new Writable({ write(_chunk, _encoding, done) {
    assert.equal(pending, false); pending = true; writes++;
    setImmediate(() => { pending = false; done(); });
  } });
  await transport(createSession(workspace()), Readable.from([JSON.stringify(request(1, 'ping')) + '\n' + JSON.stringify(request(2, 'ping'))]), output);
  assert.equal(writes, 2); assert.equal(pending, false);
  const broken = new Writable({ write(_chunk, _encoding, done) { done(new Error('closed')); } });
  await transport(createSession(workspace()), Readable.from([JSON.stringify(request(1, 'ping'))]), broken);
});

test('result wraps one compact JSON object or the exact refusal', () => {
  assert.deepEqual(result({ id: 'vault', total: 0.5 }), { content: [{ type: 'text', text: '{"id":"vault","total":0.5}' }] });
  const text = 'design_score.design: no designs; call design_new first';
  assert.deepEqual(result(Error(text)), { content: [{ type: 'text', text }], isError: true });
});
