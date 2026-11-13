// CLI regression tests: spawnSync uses pipes, as the mutation runner does.
// Run directly (optionally with a judge directory) or with node --test.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { JUDGE } from '../lib/api.mjs';
import { mutantsOf } from '../mutate.mjs';

const judge = resolve(process.argv[2] ?? JUDGE);
const scratch = join(JUDGE, '..', '.agent-work', 'fs-judge5-feedback', 'cli');
mkdirSync(scratch, { recursive: true });
const piped = (file, args = []) => {
  // A child CLI is not a nested node:test worker; it must run its own guard producer.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const result = spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', env, timeout: 120000, maxBuffer: 4_000_000 });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.stderr, '');
  return result;
};
const copyJudge = prefix => {
  const root = mkdtempSync(join(scratch, prefix)), copy = join(root, 'judge');
  mkdirSync(copy);
  for (const name of readdirSync(judge)) if (!name.startsWith('.scratch')) cpSync(join(judge, name), join(copy, name), { recursive: true });
  return copy;
};

test('piped selftest emits complete JSON and preserves its exit status', t => {
  const result = piped(join(judge, 'selftest.mjs'), ['--json', '--fast']);
  t.diagnostic(`selftest: status=${result.status}, bytes=${Buffer.byteLength(result.stdout)}`);
  const report = JSON.parse(result.stdout);
  assert.equal(report.intact, true);
  assert.equal(result.status, report.intact ? 0 : 3);
  assert.equal(report.killed, report.seeded);
  assert.equal(report.good_ok, report.good);
  assert.equal(report.graded_ok, report.graded);
  assert.ok(Buffer.byteLength(result.stdout) > 65536, 'fixture must exceed the pipe-sized regression boundary');
});

test('piped selftest also drains JSON when a seeded sentinel fails', t => {
  const copy = copyJudge('sentinel-'), file = join(copy, 'selftest.mjs'), source = readFileSync(file, 'utf8');
  assert.ok(source.includes("sentinel('ramp-mid',"));
  writeFileSync(file, source.replace("sentinel('ramp-mid',", "sentinel('ramp-mid', false &&"));
  const result = piped(file, ['--json', '--fast']), report = JSON.parse(result.stdout);
  t.diagnostic(`faulty selftest: status=${result.status}, bytes=${Buffer.byteLength(result.stdout)}`);
  assert.equal(report.intact, false);
  assert.equal(report.sentinels.find(s => s.id === 'ramp-mid').ok, false);
  assert.equal(result.status, 3);
  assert.ok(Buffer.byteLength(result.stdout) > 65536);
});

test('piped check-run emits a complete large report with unchanged status', t => {
  const root = mkdtempSync(join(scratch, 'score-'));
  const doc = JSON.parse(readFileSync(join(judge, 'fixtures', 'design', 'base', 'vault-good.json')));
  doc.id = 'large-report-' + 'x'.repeat(90000);
  const input = join(root, 'design.json'); writeFileSync(input, JSON.stringify(doc));
  const result = piped(join(judge, 'check-run.mjs'), ['--suite', 'design', '--input', input, '--json']);
  t.diagnostic(`check-run: status=${result.status}, bytes=${Buffer.byteLength(result.stdout)}`);
  const report = JSON.parse(result.stdout);
  assert.equal(report.reports[0].subject, `design:${doc.id}:conventional-2026`);
  assert.equal(result.status, report.absolute.length ? 3 : report.reports.every(r => r.accepted) ? 0 : 1);
  assert.ok(Buffer.byteLength(result.stdout) > 65536);
});

test('piped mutation listing is complete and does not start a mutation run', t => {
  const files = ['selftest.mjs', 'lib/geom.mjs', 'lib/seeded.mjs', 'lib/fdm.mjs', 'lib/formfind.mjs', 'lib/preview.mjs'];
  const lines = files.flatMap(file => mutantsOf(readFileSync(join(judge, file), 'utf8')).map(m => `${file}:${m.line} ${m.kind} ${m.from} -> ${m.to}`));
  const expected = [...lines, `mutate: ${lines.length} mutants in ${files.length} files`].join('\n') + '\n';
  const result = piped(join(judge, 'mutate.mjs'), ['--files', files.join(','), '--list']);
  t.diagnostic(`mutate --list: status=${result.status}, bytes=${Buffer.byteLength(result.stdout)}, expected=${Buffer.byteLength(expected)}`);
  assert.equal(result.status, 0);
  assert.ok(Buffer.byteLength(expected) > 65536);
  assert.ok(result.stdout === expected, 'listing must include every candidate and the final count');
});

test('piped lock verification drains every change and keeps failure status', t => {
  const copy = copyJudge('lock-');
  // Seed removed paths in a scratch copy only. Never invoke the lock command.
  const entries = Array.from({ length: 1000 }, (_, i) => `${'0'.repeat(64)}  code  judge:removed-${i}-${'x'.repeat(80)}`);
  writeFileSync(join(copy, 'LOCK.sha256'), readFileSync(join(copy, 'LOCK.sha256'), 'utf8') + entries.join('\n') + '\n');
  const result = piped(join(copy, 'lock.mjs'), ['verify']);
  t.diagnostic(`lock verify: status=${result.status}, bytes=${Buffer.byteLength(result.stdout)}`);
  assert.equal(result.status, 1);
  assert.ok(Buffer.byteLength(result.stdout) > 65536);
  assert.equal(result.stdout.split('\n').filter(line => line.startsWith('removed code judge:removed-')).length, entries.length);
  assert.match(result.stdout, /lock: \d+ change\(s\) since the lock\n$/);
});
