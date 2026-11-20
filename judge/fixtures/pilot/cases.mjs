// Immutable real MCP captures plus focused synthetic faults and steering-measure controls.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareBrief, scoreDocument, scoreEvidence, steeringCheck, taskFile, taskOf } from '../../pilot/brief-score.mjs';
import { readTranscript } from '../../pilot/metrics.mjs';
import { scriptedTranscript } from '../../pilot/scripted.mjs';
const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../../..');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
export function fixture(name) {
  const folder = join(here, name);
  return { doc: read(join(folder, 'workspace/designs/design-1/exports/latest/design.json')),
    transcript: readFileSync(join(folder, 'transcript.jsonl'), 'utf8'), exported: true };
}
const transcript = (count = 2, exported = true) => scriptedTranscript(Array.from({ length: count }, (_, i) => [{
  name: `mcp__framespec__${exported && i === count - 1 ? 'design_export' : 'brief_set'}`, bytes: 800 }]), { tokens: { input: 0, cache_creation: 0, cache_read: 0, output: 0 } });
export function seed(id) {
  if (id === 'stored-brief-easier') return fixture('area30');
  const input = fixture('B01');
  if (id === 'no-export') return { ...input, transcript: transcript(1, false), exported: false };
  if (id === 'door-did-not-move') {
    input.before = fixture('B01'); input.doc.brief.openings[0].side = 'w';
    input.transcript = transcript(); return input;
  }
  throw Error(`unknown pilot fault ${id}`);
}
export async function briefCases() {
  const rows = [], add = (name, ok, kind = 'good', detail = {}) => rows.push({ check: 'pilot:brief', case: name, kind, score: +ok, ok, ...detail });
  const tasks = taskFile();
  add('eight task fields and three independent steering sequences', tasks.tasks.map(t => t.id).join(',') === 'B01,B02,B06,B09,B14,B16,B17,B21' && tasks.steering.length === 3 && tasks.tasks.every(t => compareBrief(t.expected_brief, t.targets).ok));
  for (const name of ['B01', 'B16', 'area30']) {
    const folder = join(here, name), p = read(join(folder, 'provenance.json'));
    const hash = bytes => createHash('sha256').update(bytes).digest('hex');
    add(`${name} unchanged stdio provenance`, Object.entries(p.sha256).every(([f, h]) => hash(readFileSync(join(folder, f))) === h) && hash(readFileSync(join(folder, 'transcript.jsonl'))) === p.transcript_sha256);
  }
  for (const id of ['B01', 'B16']) {
    const r = await scoreEvidence(fixture(id), taskOf(id), { root });
    // A replay candidate failing on this base stays visible as a MISS, never
    // relabelled a good fixture by repairing its product record in the judge.
    add(`${id} known-good stdio replay`, r.accepted, 'good', { verdict: r.accepted ? 'ACCEPT' : 'REFUSED', fabrication: r.fabrication.total, architecture: r.architecture.total, reasons: r.reasons });
  }
  for (const c of read(join(here, 'cases.json'))) {
    const r = await scoreEvidence(seed(c.id), taskOf(c.task), { root });
    const specific = c.id === 'stored-brief-easier' ? !r.stored_brief.ok && r.architecture.rows.find(x => x.id === 'brief-floor-area').score === 0 :
      c.id === 'door-did-not-move' ? r.baseline.accepted && !r.steering.target.ok : r.reasons.includes('no export');
    add(c.id, !r.accepted && specific, 'bad', { verdict: r.accepted ? 'ACCEPT' : 'REFUSED', fabrication: r.fabrication?.total, architecture: r.architecture?.total, reasons: r.reasons });
  }
  const easy = fixture('area30').doc;
  add('easier design would pass its own stored brief', (await scoreDocument(easy, { targets: easy.brief, expected_brief: easy.brief }, { root })).accepted);
  const expected = taskOf('B01').expected_brief, rounded = structuredClone(expected);
  rounded.area_m2 += 0.009; rounded.headroom_m += 0.0004;
  add('stored fields inside existing brief agreement', compareBrief(rounded, expected).ok);
  rounded.headroom_m += 0.001;
  add('stored fields outside agreement refused', !compareBrief(rounded, expected).ok, 'bad');
  const a = fixture('B01').doc, door = structuredClone(a), doorTask = taskOf('B01-door');
  door.brief = doorTask.targets; door.brief_measured.north_deg = 90;
  const two = readTranscript(transcript()), three = readTranscript(transcript(3));
  add('west passage moved with other measures held', steeringCheck(a, door, doorTask, two).ok);
  add('third call refuses an otherwise valid steering move', !steeringCheck(a, door, doorTask, three).calls_ok, 'bad');
  const held = structuredClone(door); held.surface.length_m *= 1.06;
  add('unasked measure beyond five percent refused', !steeringCheck(a, held, doorTask, two).held.every(h => h.ok), 'bad');
  const tall = structuredClone(a), heightTask = taskOf('B01-height');
  tall.brief = heightTask.targets; tall.surface.profile.start[1] += 0.4;
  for (const s of tall.surface.profile.segments) s.to[1] += 0.4;
  // Measure control only: a lifted skin is not a fabricated/accepted building.
  add('height measure moves 0.4 m with floor and plan held', steeringCheck(a, tall, heightTask, two).ok);
  add('headroom field alone does not raise interior', !steeringCheck(a, { ...a, brief: heightTask.targets }, heightTask, two).target.ok, 'bad');
  const big = structuredClone(a), areaTask = taskOf('B01-area'); big.surface.length_m *= 1.2; big.brief = areaTask.targets;
  add('area twenty percent larger on fixed site', steeringCheck(a, big, areaTask, two).ok);
  const offSite = structuredClone(big); offSite.surface.length_m = 11;
  add('enlargement outside fixed site refused', !steeringCheck(a, offSite, areaTask, two).site_ok, 'bad');
  const missing = fixture('B01'); missing.before = { transcript: transcript(1, false), exported: false };
  const absent = await scoreEvidence(missing, doorTask, { root });
  add('missing pre-sentence export refused', !absent.accepted && absent.reasons.includes('pre-sentence B01 has no export'), 'bad');
  return rows;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rows = await briefCases();
  for (const r of rows) console.log(`${r.ok ? 'ok' : 'MISS'} ${r.kind} ${r.case}${r.verdict ? `: ${r.verdict}; fabrication ${r.fabrication ?? '-'}; architecture ${r.architecture ?? '-'}; ${(r.reasons ?? []).join('; ')}` : ''}`);
  process.exitCode = rows.every(r => r.ok) ? 0 : 1;
}
