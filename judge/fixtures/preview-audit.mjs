// A synthetic exporting tool table exercises the actual capture/aggregation route.
// Its tiny guard producer is test-owned; no product module is imported.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JUDGE, loadContext, readJson } from '../lib/api.mjs';
import { ROWS } from '../invariants.mjs';
import { previewFixture } from './preview-fixtures.mjs';
export async function auditFixture(mode) {
  const root = join(JUDGE, '..', '.agent-work', 'judge-preview-fixture', String(process.pid), mode);
  const testDir = join(root, 'packages', 'core', 'test'), artifactDir = join(root, '.agent-work', 'fs-view');
  mkdirSync(testDir, { recursive: true }); mkdirSync(artifactDir, { recursive: true });
  const ctx = loadContext({ root, data: join(JUDGE, 'fixtures', 'data'), profile: 'conventional-2026' });
  const doc = readJson(join(JUDGE, 'fixtures', 'design', 'base', 'vault-good.json'));
  const ordinary = await previewFixture(doc, ctx, {}), guard = await previewFixture(doc, ctx, { guard: true });
  const source = join(root, 'guard-input.html'), target = join(artifactDir, 'guard.html');
  writeFileSync(source, guard.html);
  writeFileSync(join(testDir, 'preview.test.ts'), `import { test } from 'node:test';\nimport { copyFileSync } from 'node:fs';\ntest('guard export', () => { ${mode === 'producer-fail' ? "throw Error('seeded producer failure');" : `copyFileSync(${JSON.stringify(source)}, ${JSON.stringify(target)});`} });\n`);
  const states = new Map();
  const table = { source: 'product', capabilities: null, load: {
    design_new: async () => ({ default: (args, { workspace }) => { states.set(workspace, { id: args.name, calls: 0 }); return {}; } }),
    design_export: async () => ({ default: (_, { workspace }) => {
      const state = states.get(workspace); state.calls++;
      const changed = mode === 'unequal' && state.id === 'second' && state.calls === 2;
      writeFileSync(join(workspace, 'design.json'), JSON.stringify(doc));
      writeFileSync(join(workspace, 'preview.html'), ordinary.html + (changed ? ' ' : ''));
      return { files: [{ path: './design.json' }, { path: './preview.html' }] };
    } }),
  } };
  const jobs = { jobs: ['first', 'second'].map(id => ({ id, steps: [['design_new', { name: id }]] })) };
  const env = { ctx, table, jobs, scratch: join(root, 'workspaces') }, row = ROWS.find(r => r.id === 'preview');
  return { ...await row.run(env), applicable: row.applies(env), stub_applies: row.applies({ ...env, table: { ...table, source: 'stub' } }) };
}
