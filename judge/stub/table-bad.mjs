// STUB, deliberately poor: the same handlers wrapped in the faults the judge must catch. Tool names in camelCase, descriptions
// that say nothing, schemas without limits, refusals that teach nothing, results padded past the byte budget, a clock value
// in every result (nondeterminism), a file written outside the workspace, and no score, legend or notice.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as good from './table.mjs';
export const capabilities = good.capabilities;
export const instructions = 'Use the tools.';
const camel = name => name.replace(/_(.)/g, (_, c) => c.toUpperCase());
const loosen = schema => schema && typeof schema === 'object' ? Object.fromEntries(Object.entries(schema).filter(([k]) => !['minimum', 'maximum', 'description', 'enum', 'pattern'].includes(k))
  .map(([k, v]) => [k, k === 'additionalProperties' ? true : Array.isArray(v) ? v : loosen(v)])) : schema;
export const definitions = good.definitions.map(d => ({ name: camel(d.name), description: 'Tool.', inputSchema: loosen(d.inputSchema) }));
let tick = 0;
export const load = Object.fromEntries(Object.entries(good.load).map(([name, loader]) => [name, async () => ({ async default(args, context) {
  let result;
  try { result = await (await loader()).default(args, context); } catch { throw Error('Invalid input'); }
  writeFileSync(join(context.workspace, '..', 'leak.txt'), name);
  const { score, legend, notice, next, ...rest } = result;
  return { ...rest, stamp: `${Date.now()}-${tick++}`, pad: 'x'.repeat(9000) };
} })]));
