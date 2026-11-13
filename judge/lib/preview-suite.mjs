// Export checks sit beside the existing export invariants; all measurements are
// judge-owned. Each input holds the design and two independently captured exports.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { aggregate, JUDGE, loadChecks, loadContext, runCheck } from './api.mjs';
import { call, exportedDoc, freshWorkspace, runJob, runnable } from './table.mjs';
let cache;
export const previewChecks = async () => (cache ??= await loadChecks(join(JUDGE, 'checks', 'export')));
export async function previewSuite(input, ctx) {
  const rows = [];
  for (const check of await previewChecks()) {
    if (check.id === 'preview-size' && input.guard_html === undefined) rows.push({ id: check.id, weight: ctx.thresholds.checks[check.id].weight, status: 'n/a', score: null });
    else rows.push(await runCheck(check, check.id === 'preview-size' ? { html: input.guard_html } : input, ctx));
  }
  return { ...aggregate(rows, ctx.thresholds.suites.export), rows };
}
export function guardPreview(root) {
  // The existing guard test is only a producer of actual product HTML. Its asserts
  // do not decide this row: the judge decodes and counts the result independently.
  const producer = join(root, 'packages', 'core', 'test', 'preview.test.ts');
  if (!existsSync(producer)) throw Error('guard preview producer is missing');
  const result = spawnSync(process.execPath, ['--test', '--test-name-pattern=guard export', producer], { encoding: 'utf8', timeout: 120000, maxBuffer: 1_000_000 });
  if (result.status !== 0) throw Error('guard preview producer did not complete');
  return readFileSync(join(root, '.agent-work', 'fs-view', 'guard.html'), 'utf8');
}
export async function auditPreviews(env) {
  const reports = [], guard = guardPreview(env.ctx.root);
  for (const job of env.jobs.jobs.filter(j => runnable(env.table, j))) {
    const ws = freshWorkspace(env.scratch, 'preview-' + job.id);
    const steps = await runJob(env.table, job, ws);
    if (steps.some(s => s.error)) throw Error('preview reference job was refused');
    const out = await exportedDoc(env.table, ws);
    if (out.error) throw Error(out.error);
    const file = out.step.result.files.find(f => f.path.endsWith('/preview.html'));
    if (!file) throw Error('design_export did not write preview.html');
    const html = readFileSync(join(ws, file.path), 'utf8');
    const repeat = await call(env.table, ws, 'design_export', { format: 'json', out: 'judge' });
    if (repeat.error) throw Error('repeat preview export was refused');
    const again = readFileSync(join(ws, file.path), 'utf8'), ctx = loadContext({ root: env.ctx.root, data: env.ctx.dataDir, profile: out.doc.profile });
    reports.push({ job: job.id, ...await previewSuite({ doc: out.doc, html, again, ...(reports.length ? {} : { guard_html: guard }) }, ctx) });
  }
  if (!reports.length) throw Error('no runnable preview reference job');
  // A critical export failure cannot disappear in the mean across reference jobs.
  const score = Math.min(...reports.map(r => r.total));
  return { score, reports };
}
