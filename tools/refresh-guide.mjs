// Rebuild published measurements through the stdio tools, without changing reference job inputs.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { loadContext } from '../judge/lib/api.mjs';
import { drivers, scoreDesign } from '../judge/lib/score.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const thresholds = JSON.parse(read('judge/thresholds.json'));
const jobs = JSON.parse(read('judge/jobs.json')).jobs;
const scratch = join(root, '.agent-work/fs-fix3');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'guide-'));
let guide = read('docs/AGENT-GUIDE.md'), reference = read('docs/DESIGN-DOC.md'), recipes = read('docs/RECIPES.md');
const blocks = text => [...text.matchAll(/^```json\n([\s\S]*?)^```/gm)].map(m => JSON.parse(m[1]));
// The per-kind recipes live in docs/RECIPES.md; the first four are the locked jobs, and only their Totals lines are rebuilt here (the later recipes are replayed by the docs tests).
assert.deepEqual(blocks(recipes).filter(Array.isArray).slice(0, jobs.length), jobs.map(j => j.steps));
assert.equal(blocks(guide).filter(Array.isArray).length, 0, 'the guide holds no recipe');
const report = { jobs: [], rationalisation: [] };
const measure = async doc => {
  const ctx = loadContext({ root, profile: doc.profile });
  return { card: await scoreDesign(doc, ctx), drivers: drivers(doc, ctx) };
};
for (const job of jobs) {
  const ws = join(run, job.id); mkdirSync(ws);
  const callAll = steps => {
    const messages = [{ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      ...steps.map(([name, args], i) => ({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name, arguments: args } }))];
    const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
      input: messages.map(m => JSON.stringify(m)).join('\n') + '\n', encoding: 'utf8', timeout: 30000, maxBuffer: 1 << 20,
    });
    assert.equal(child.error, undefined); assert.equal(child.status, 0, child.stderr); assert.equal(child.stderr, '');
    const answers = child.stdout.trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(answers.map(a => a.id), messages.map(m => m.id));
    assert.equal(answers[0].result.protocolVersion, '2025-06-18');
    return answers.slice(1).map(answer => {
      assert.equal(answer.error, undefined); assert.equal(answer.result.isError, undefined, answer.result.content?.[0]?.text);
      return JSON.parse(answer.result.content[0].text);
    });
  };
  const call = (tool, args = {}) => callAll([[tool, args]])[0];
  const document = async design => {
    const output = await call('design_export', { format: 'json', ...(design ? { design } : {}) });
    return JSON.parse(readFileSync(join(ws, output.files[0].path), 'utf8'));
  };
  const results = callAll(job.steps);
  const doc = await document(), measured = await measure(doc);
  report.jobs.push({ id: job.id, results, ...measured });
  if (job.id !== 'free') continue;
  const surface = blocks(guide).find(b => b.kind === 'extrude');
  await call('design_new', { name: 'repeated-arc', spec: { ...doc.spec, surface } });
  const repeated = await document('repeated-arc');
  await call('frame_set', { design: 'repeated-arc', ...doc.spec.frame, rib_spacing_m: 3 });
  const wider = await document('repeated-arc');
  for (const [i, d] of [doc, repeated, wider].entries()) {
    report.rationalisation.push({ label: ['Free recipe', 'Replace surface only', 'Widen ribs to 3 m'][i], ...await measure(d) });
  }
}
let index = 0;
recipes = recipes.replace(/^Totals: .+$/gm, line => {
  if (index >= jobs.length) return line;
  const { results } = report.jobs[index++], frame = results[1], panels = results[2];
  return `Totals: ${results.map(r => (r.score ?? r).total.toFixed(4)).join(', ')}. ` +
    `Frame: ${frame.members} members, ${frame.unique_types} types, ${frame.mass_kg.toFixed(2)} kg. ` +
    `Panels: ${panels.panels}, ${panels.unique_types} type${panels.unique_types === 1 ? '' : 's'}.`;
});
assert.equal(index, jobs.length);
guide = guide.replace(/^\{"profiles":[\s\S]*?(?=\n```)/m,
  JSON.stringify({ profiles: report.jobs.find(j => j.id === 'free').results[3].profiles }));
const ids = readdirSync(join(root, 'judge/checks/design')).filter(f => f.endsWith('.mjs')).map(f => f.slice(0, -4)).sort();
const documented = [];
guide = guide.replace(/^\| ([a-z][a-z-]+) \| \d+(?: C)? \| (.+) \|$/gm, (_, id, prose) => {
  documented.push(id);
  return `| ${id} | ${thresholds.checks[id].weight}${thresholds.suites.design.critical.includes(id) ? ' C' : ''} | ${prose} |`;
});
assert.deepEqual(documented.sort(), ids, 'provide prose for every design check exactly once');
for (const { label, card, drivers: costs } of report.rationalisation) {
  const row = id => card.rows.find(r => r.id === id);
  const line = `| ${label} | ${costs.unique_members} | ${costs.unique_panels} | ${row('developable-share').score} | ` +
    `${row('steel-intensity').evidence.kg_per_m2.toFixed(2)} | ${card.total.toFixed(4)} |`;
  guide = guide.replace(new RegExp(`^\\| ${label} \\| .+$`, 'm'), line);
}
const finalBeam = report.rationalisation[2].card.rows.find(r => r.id === 'prelim-purlin-deflection');
guide = guide.replace(/Final deflection: [\d.]+ mm against [\d.]+ mm\./,
  `Final deflection: ${finalBeam.evidence.deflection_mm} mm against ${finalBeam.evidence.allowed_mm} mm.`);
const [fragment] = blocks(reference), fragmentCard = (await measure(fragment)).card;
report.fragment = fragmentCard;
reference = reference.replace(/It scores [\d.]+ under conventional-2026/, `It scores ${fragmentCard.total.toFixed(4)} under conventional-2026`);
for (const [path, text] of [['docs/AGENT-GUIDE.md', guide], ['docs/DESIGN-DOC.md', reference]]) {
  const budget = thresholds.lint.size.doc[path];
  if (budget) { assert.ok(text.split('\n').length <= budget[0], `${path}: lines`); assert.ok(Buffer.byteLength(text) <= budget[1], `${path}: bytes`); }
}
assert.ok(Buffer.byteLength(recipes) <= 8192 && recipes.trimEnd().split('\n').length <= 60, 'docs/RECIPES.md: 8,192 bytes and 60 lines');
writeFileSync(join(root, 'docs/AGENT-GUIDE.md'), guide);
writeFileSync(join(root, 'docs/DESIGN-DOC.md'), reference);
writeFileSync(join(root, 'docs/RECIPES.md'), recipes);
writeFileSync(join(run, 'report.json'), JSON.stringify(report, null, 2) + '\n');
for (const { id, card } of report.jobs) console.log(`${id}: ${card.total.toFixed(4)}, accepted ${card.accepted}; ` +
  card.rows.filter(r => r.score !== null && r.score < 1).map(r => `${r.id} ${r.score}`).join('; '));
console.log(`Evidence: ${run.slice(root.length)}/report.json`);
