import { definitions, instructions, load } from './tools/index.ts';
import { result } from './result.ts';
import { transport } from './transport.ts';
import { workspace } from './workspace.ts';
import { workspaceSummary } from './workspace-summary.ts';
import { isObject, refuse } from './validate.ts';

export const VERSION = '0.1.0';
const protocols = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export function createSession(folder: string) {
  let calls = Promise.resolve();
  return async (message: unknown): Promise<object | undefined> => {
    const object = isObject(message), hasId = object && Object.hasOwn(message, 'id');
    const validId = hasId && (message.id === null || typeof message.id === 'string' ||
      (typeof message.id === 'number' && Number.isFinite(message.id)));
    const id = validId ? message.id : null;
    const error = (code: number, text: string) => ({ jsonrpc: '2.0', id, error: { code, message: text } });
    const reply = (value: object) => ({ jsonrpc: '2.0', id, result: value });
    if (!object || message.jsonrpc !== '2.0' || typeof message.method !== 'string' || (hasId && !validId)) {
      return error(-32600, 'Invalid Request');
    }
    // Notifications have no response and cannot perform edits without a request id.
    if (!hasId) return;
    if (message.params !== undefined && !isObject(message.params)) return error(-32602, 'Params must be an object');
    const params = message.params ?? {};
    switch (message.method) {
      case 'initialize': return reply({ protocolVersion: protocols.includes(params.protocolVersion) ? params.protocolVersion : protocols[0],
        capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'framespec', version: VERSION }, instructions: instructions + workspaceSummary(folder) });
      case 'tools/list': return reply({ tools: definitions });
      case 'ping': return reply({});
      case 'tools/call': {
        const run = async () => {
          try {
            const name = params.name;
            if (typeof name !== 'string' || !Object.hasOwn(load, name)) {
              refuse('tools_call', 'name', 'unknown tool', `use ${Object.keys(load).join(', ')}`);
            }
            const handler = (await load[name]()).default;
            const args = params.arguments === undefined ? {} : params.arguments;
            return reply(result(await handler(structuredClone(args), { workspace: folder, tool: name })));
          } catch (failure) {
            return reply(result(failure instanceof Error ? failure : Error('tools_call.arguments: invalid request; use tools/list')));
          }
        };
        const answer = calls.then(run);
        calls = answer.then(() => {}, () => {});
        return answer;
      }
      default: return error(-32601, 'Method not found');
    }
  };
}

export async function startServer(args = process.argv.slice(2)): Promise<void> {
  const folder = workspace(args, process.cwd());
  await transport(createSession(folder));
}

// Configuration/stream failures exit quietly: stdout is reserved for transport frames.
if (import.meta.main) startServer().catch(() => { process.exitCode = 2; });
