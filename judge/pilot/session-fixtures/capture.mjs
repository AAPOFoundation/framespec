// Regenerate only into fresh paths; retain task scratch and archive old fixtures.
// node judge/pilot/session-fixtures/capture.mjs <fresh scratch> [existing dry-run root]
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { captureRun, sessionTasks } from '../score-session.mjs';
const here = dirname(fileURLToPath(import.meta.url)), scratch = resolve(process.argv[2] ?? '.agent-work/session-capture');
const existing = process.argv[3] && resolve(process.argv[3]);
if (existsSync(scratch)) throw Error('archive previous scratch first');
mkdirSync(scratch, { recursive: true });
function copyEvidence(from, to) {
  if (existsSync(to)) throw Error(`archive old fixture first: ${to}`);
  mkdirSync(to, { recursive: true });
  function walk(source, target) {
    for (const entry of readdirSync(source, { withFileTypes: true })) {
      if (entry.name === 'import-source' || entry.name === 'preview.html') continue;
      const a = join(source, entry.name), b = join(target, entry.name);
      if (entry.isDirectory()) { mkdirSync(b, { recursive: true }); walk(a, b); }
      else copyFileSync(a, b);
    }
  }
  walk(from, to);
}
const rows = [], revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
for (const task of sessionTasks().tasks) {
  const bad = existing ? join(existing, task.id) : join(scratch, task.id + '-bad');
  if (!existing) await captureRun(bad, task.id);
  copyEvidence(bad, join(here, task.id, 'bad'));
  const good = join(scratch, task.id + '-good');
  if (task.kind === 'session') {
    const result = await captureRun(good, task.id, { control: true });
    rows.push(result); console.log(`${task.id} control: ${result.accepted ? 'ACCEPT' : 'REFUSED'} ${result.reasons.join(', ')}`);
  } else {
    mkdirSync(good);
    let text = readFileSync(join(bad, 'SKILL.md'), 'utf8');
    if (task.id === 'skill-growth') text = text.replace('For growth use 1.2 × asked area, or measured usable area if unasked.',
      'For p% growth multiply stored asked area by (1 + p/100); use measured usable area if asked area is absent. For 20%, the factor is 1.2.');
    else text = text.replace('Read both score (fabrication) and architecture: total, accepted (yes/no), limited_by. Require both.',
      'For a design with a stored brief, require both score (fabrication) and architecture: total, accepted (yes/no), limited_by. For pure geometry without a brief, report fabrication and state that architectural requirements were not scored. For exact geometry or a named profile combined with architectural requirements, retain those requirements in design_new spec.brief.')
      .replace('report both totals honestly.', 'report applicable totals honestly.');
    writeFileSync(join(good, 'SKILL.md'), text);
    writeFileSync(join(good, 'provenance.json'), JSON.stringify({ source: 'synthetic documentation control; changed only the finding-specific sentences in the captured skill', product_revision: revision }, null, 2) + '\n');
  }
  copyEvidence(good, join(here, task.id, 'good'));
}
const files = {};
function hashes(folder) {
  for (const e of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, e.name);
    if (e.isDirectory()) hashes(path);
    else files[path.slice(here.length + 1)] = createHash('sha256').update(readFileSync(path)).digest('hex');
  }
}
for (const task of sessionTasks().tasks) hashes(join(here, task.id));
writeFileSync(join(here, 'manifest.json'), JSON.stringify({ product_revision: revision, node: process.version,
  note: 'Good session controls use supported MCP recoveries, with original replies/state/JSON unchanged. Bad sessions are direct failing reproductions. Envelope and migration explanation are scripted, not model output. Documentation goods are synthetic text controls. No timings/tokens claimed.', sha256: files }, null, 2) + '\n');
writeFileSync(join(scratch, 'controls.json'), JSON.stringify(rows, null, 2) + '\n');
if (rows.some(r => !r.accepted)) process.exitCode = 1;
