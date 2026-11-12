// table.mjs: load a tool table (the product's, or the stub) and replay reference jobs against it in a scratch workspace.
// A table exports { definitions, load, instructions, capabilities? }; a handler is (args, { workspace, tool }) -> object and
// refuses by throwing Error('tool.arg: what; fix'). A table without `capabilities` is taken to support every job.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JUDGE, readJson } from './api.mjs';
export const PRODUCT_TABLE = 'packages/mcp/src/tools/index.ts';
export async function loadTable(root, override) {
  const product = join(root, PRODUCT_TABLE), file = override ? resolve(override) : existsSync(product) ? product : join(JUDGE, 'stub', 'table.mjs');
  const t = await import(pathToFileURL(file).href);
  if (!Array.isArray(t.definitions) || !t.load) throw Error(`${file}: a tool table exports definitions and load`);
  return { definitions: t.definitions, load: t.load, instructions: t.instructions ?? '', capabilities: t.capabilities ?? null, file, source: file.startsWith(join(JUDGE, 'stub')) ? 'stub' : 'product' };
}
export const jobsFile = () => readJson(join(JUDGE, 'jobs.json'));
export const runnable = (table, item) => !table.capabilities || (item.requires ?? []).every(c => table.capabilities.includes(c));
export const bytes = value => Buffer.byteLength(JSON.stringify(value) ?? '');
export async function call(table, workspace, tool, args) {
  if (!Object.hasOwn(table.load, tool)) return { tool, error: `unknown tool ${tool}`, bytes: 0, unknown: true };
  try { const result = await (await table.load[tool]()).default(structuredClone(args), { workspace, tool }); return { tool, result, bytes: bytes(result) }; }
  catch (error) { return { tool, error: String(error?.message ?? error), bytes: Buffer.byteLength(String(error?.message ?? error)) }; }
}
let counter = 0;
export function freshWorkspace(scratch, label = 'ws') { const dir = join(scratch, `${label}-${process.pid}-${counter++}`, 'ws'); mkdirSync(dir, { recursive: true }); return dir; }
export async function runJob(table, job, workspace, overrides = {}) {
  const steps = [];
  for (const [tool, args] of job.steps) steps.push(await call(table, workspace, tool, { ...args, ...(overrides[tool] ?? {}) }));
  return steps;
}
export function tree(dir, base = dir) {   // relative path -> sha256, for comparing two workspaces
  const out = {};
  for (const name of readdirSync(dir).sort()) { const p = join(dir, name);
    if (statSync(p).isDirectory()) Object.assign(out, tree(p, base)); else out[relative(base, p)] = createHash('sha256').update(readFileSync(p)).digest('hex'); }
  return out;
}
// The design document a job leaves behind: exported as json into its own folder, then read back from the workspace.
export async function exportedDoc(table, workspace, design) {
  const step = await call(table, workspace, 'design_export', { format: 'json', out: 'judge', ...(design ? { design } : {}) });
  const file = step.result?.files?.find(f => f.path.endsWith('design.json'));
  if (!file) return { error: step.error ?? 'design_export json returned no design.json' };
  return { doc: readJson(join(workspace, file.path)), step };
}
