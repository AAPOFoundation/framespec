import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { briefFault } from '../lib/brief.mjs';
import { scoreEvidence } from './brief-score.mjs';
import { unseenTasks } from './replay-unseen.mjs';
import { perfectDocument, perfectTranscript } from './unseen-fixtures/perfect.mjs';

const read = name => JSON.parse(readFileSync(new URL(`./unseen-fixtures/${name}`, import.meta.url), 'utf8'));
const file = unseenTasks(), grounding = read('grounding.json'), provenance = read('provenance.json');
const root = fileURLToPath(new URL('../../', import.meta.url));
const keys = ['id', 'prompt', 'original', 'url', 'source', 'source_verified', 'expected_brief', 'split', 'targets'];

function numbers(value, path = '') {
  if (typeof value === 'number') return [[path, value]];
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, item]) => numbers(item, path ? `${path}.${key}` : key));
}
// The source contains literal Unicode escapes in two prompts. Decode those only
// for excerpt matching; preserve the original imported prompt bytes in the dataset.
const plain = s => s.replace(/\\u([a-f0-9]{4})/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
function converted(prompt, proof) {
  const match = plain(prompt).match(new RegExp(proof.pattern, 'i'));
  assert.ok(match, `prompt does not contain ${proof.pattern}`);
  const n = match.slice(1).map(Number), scale = proof.unit === 'm' ? 1 : 0.3048;
  assert.ok(n.length && n.every(Number.isFinite));
  if (proof.operation === 'side') return (proof.index === 0 ? n[0] : n[1] + (proof.unit === 'ft-in' ? n[2] / 12 : 0)) * scale;
  if (proof.operation === 'length') return n[0] * scale;
  if (proof.operation === 'sum') return n.reduce((a, b) => a + b, 0) * scale;
  if (proof.operation === 'area') return n[0] * scale ** 2;
  if (proof.operation === 'circle') return Math.PI * (n[0] * scale / 2) ** 2;
  assert.equal(proof.operation, 'rectangle');
  return n[0] * (n[1] + (proof.unit === 'ft-in' ? n[2] / 12 : 0)) * scale ** 2;
}

test('dev schema, unique IDs and unchanged input fields', () => {
  assert.deepEqual(Object.keys(file).sort(), ['dev', 'sealed']);
  assert.equal(file.dev.length, 15);
  assert.equal(new Set(file.dev.map(t => t.id)).size, 15);
  for (const task of file.dev) {
    assert.deepEqual(Object.keys(task).sort(), [...keys, ...(task.majority ? ['majority'] : [])].sort());
    assert.match(task.id, /^U\d{2}$/);
    for (const key of ['prompt', 'original', 'url', 'source']) assert.ok(typeof task[key] === 'string' && task[key].length);
    assert.equal(task.split, 'dev');
    assert.equal(typeof task.source_verified, 'boolean');
    if (task.majority !== undefined) assert.equal(task.majority, '2 of 3');
    assert.deepEqual(task.targets, task.expected_brief);
  }
  const imported = file.dev.map(({ targets, ...task }) => task);
  assert.equal(createHash('sha256').update(JSON.stringify(imported)).digest('hex'), provenance.imported_tasks_sha256);
});

test('sealed split counts and supplied hashes only', () => {
  assert.deepEqual(file.sealed, {
    'sealed-a': { count: 16, sha256: '4ab85d77a5532b690db06622bbd6310f00fbe678d22d6a0ddbf7ef96ed033373' },
    'sealed-b': { count: 7, sha256: '4040021c5fb2943d8874b051bee5d38ea990715813fd1c7fea27cd812343f1e5' },
  });
  for (const entry of Object.values(file.sealed)) assert.match(entry.sha256, /^[a-f0-9]{64}$/);
});

for (const task of file.dev) {
  test(`${task.id}: expected brief satisfies the frozen schema`, () => {
    assert.equal(briefFault(task.expected_brief), null);
  });
  test(`${task.id}: at least one field besides use`, () => {
    assert.ok(Object.keys(task.expected_brief).some(key => key !== 'use'), `${task.id} has only use in the supplied dev input`);
  });
  test(`${task.id}: every expected number is grounded in its prompt`, () => {
    const expected = numbers(task.expected_brief), proofs = grounding[task.id];
    assert.deepEqual(Object.keys(proofs).sort(), expected.map(([path]) => path).sort());
    for (const [path, value] of expected) {
      const derived = converted(task.prompt, proofs[path]);
      assert.ok(Math.abs(derived - value) <= 0.005 + 1e-10, `${path}: ${value} versus prompt conversion ${derived}`);
    }
  });
  test(`${task.id}: verified source has an API source or HTTP URL`, () => {
    if (!task.source_verified) return;
    assert.ok(task.source === 'diy.stackexchange' || /^https?:\/\//.test(task.url));
    if (task.source !== 'diy.stackexchange') assert.ok(new URL(task.url).hostname);
  });
  test(`${task.id}: synthetic perfect run is accepted`, async () => {
    const doc = await perfectDocument(task);
    const score = await scoreEvidence({ doc, transcript: perfectTranscript(task), exported: true }, task, { root });
    const low = ['fabrication', 'architecture'].flatMap(suite => (score[suite]?.rows ?? [])
      .filter(r => r.status !== 'n/a' && r.weight > 0 && r.score < 1)
      .map(r => `${suite}/${r.id}=${r.score}: ${r.fix ?? ''}`));
    assert.equal(score.accepted, true, JSON.stringify({ reasons: score.reasons,
      fabrication: score.fabrication?.total, architecture: score.architecture?.total, low }));
  });
}
