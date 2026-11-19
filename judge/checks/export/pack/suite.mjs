import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { loadChecks, runCheck } from '../../../lib/api.mjs';
import { readPack } from './read.mjs';
const folder = fileURLToPath(new URL('..', import.meta.url));
export const packChecks = async () => (await loadChecks(folder)).filter(check => check.fabricator);
export async function packSuite(input) {
  const rows = [];
  for (const check of await packChecks()) rows.push(await runCheck(check, input, { thresholds: { checks: {} } }));
  return { rows, full_credit: rows.every(r => r.status === 'ok' && r.score === 1) };
}
// Nearest permitted CLI shape: the existing check-run.mjs is preview-specific and outside this package's edit authority.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2), file = args[args.indexOf('--input') + 1];
    if (!args.includes('--input') || !file || (args.includes('--suite') && args[args.indexOf('--suite') + 1] !== 'export'))
      throw Error('usage: node judge/checks/export/pack/suite.mjs --suite export --input <export-folder> [--json]');
    const result = await packSuite(readPack(resolve(file)));
    if (args.includes('--json')) console.log(JSON.stringify(result));
    else {
      for (const r of result.rows) console.log(`${r.score.toFixed(4)} ${r.id}: ${r.evidence?.reason ?? r.status}`);
      console.log(`fabricator read-back: ${result.rows.filter(r => r.score === 1).length}/${result.rows.length} full-credit rows (no fabrication or architecture total)`);
    }
    process.exitCode = result.full_credit ? 0 : 1;
  } catch (error) { console.error(error.message); process.exitCode = 2; }
}
