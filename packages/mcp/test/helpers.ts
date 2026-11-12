import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from '../src/tools/index.ts';

export const root = fileURLToPath(new URL('../../../', import.meta.url));
export const jobsFile = JSON.parse(readFileSync(join(root, 'judge/jobs.json'), 'utf8'));
const scratch = join(root, '.agent-work/s3');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'tests-'));
export function workspace() { return mkdtempSync(join(run, 'ws-')); }
export const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export async function call(workspace: string, tool: string, args: any = {}): Promise<any> {
  const before = JSON.stringify(args);
  const output = await (await load[tool]()).default(args, { workspace, tool });
  assert.equal(JSON.stringify(args), before, 'handler mutated its input');
  assert.ok(Buffer.byteLength(JSON.stringify(output)) <= 8192, `${tool} exceeds result budget`);
  return output;
}
export async function jobRun(job = jobsFile.jobs[0], ws = workspace()) {
  const results = [];
  for (const [tool, args] of job.steps) results.push(await call(ws, tool, args));
  return { ws, results };
}
export async function document(ws: string, design?: string) {
  const exported = await call(ws, 'design_export', { format: 'json', ...(design ? { design } : {}) });
  return JSON.parse(readFileSync(join(ws, exported.files[0].path), 'utf8'));
}
export function tree(dir: string): Record<string, string> {
  const entries: [string, string][] = [];
  const visit = (path: string) => {
    for (const e of readdirSync(join(dir, path), { withFileTypes: true })) {
      const name = join(path, e.name);
      if (e.isDirectory()) visit(name);
      else entries.push([name, sha(readFileSync(join(dir, name)))]);
    }
  };
  visit(''); return Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
}
