#!/usr/bin/env node
// stub/server.mjs: a tool table behind a stdio server, one JSON-RPC message per line, so the selftest can exercise the judge's
// client (lib/jobs.mjs) without the product. Usage: node stub/server.mjs --workspace <dir> [--table <file>] [--mute <tool>]
// --mute makes the server swallow calls to one tool without answering, the way a hung server does.
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JUDGE } from '../lib/api.mjs';
const argv = process.argv.slice(2), flag = name => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; };
const table = await import(pathToFileURL(resolve(flag('--table') ?? join(JUDGE, 'stub', 'table.mjs'))).href), workspace = resolve(flag('--workspace') ?? '.');
const say = (id, body) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...body }) + '\n'), text = (t, bad) => ({ result: { content: [{ type: 'text', text: t }], ...(bad ? { isError: true } : {}) } });
let queue = Promise.resolve();
for await (const line of createInterface({ input: process.stdin })) { let m; try { m = JSON.parse(line); } catch { continue; } if (m?.id === undefined) continue;
  if (m.method === 'initialize') say(m.id, { result: { protocolVersion: m.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'framespec-stub', version: '0' } } });
  else if (m.method === 'tools/list') say(m.id, { result: { tools: table.definitions } });
  else if (m.method === 'tools/call') { const { name, arguments: args = {} } = m.params ?? {}; if (name === flag('--mute')) continue;
    queue = queue.then(async () => { try { if (!Object.hasOwn(table.load, name)) throw Error(`unknown tool ${name}`); say(m.id, text(JSON.stringify(await (await table.load[name]()).default(structuredClone(args), { workspace, tool: name })))); } catch (e) { say(m.id, text(String(e?.message ?? e), true)); } }); }
  else say(m.id, { error: { code: -32601, message: 'Method not found' } }); }
await queue;
