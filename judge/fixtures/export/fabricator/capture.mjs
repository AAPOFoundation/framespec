// Reproduce the three documented packs through the real MCP stdio boundary.
// No product imports; the scorer never executes this fixture producer.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openServer } from '../../../lib/jobs.mjs';

const here = fileURLToPath(new URL('.', import.meta.url)), root = resolve(here, '../../../..');
const recipes = readFileSync(join(root, 'docs/RECIPES.md'), 'utf8');
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const recipe = title => {
  const section = recipes.split(`### ${title}:`)[1];
  if (!section) throw Error(`missing recipe ${title}`);
  return JSON.parse(section.match(/```json\n([\s\S]*?)\n```/)[1]);
};
const vault = recipe('Vault'), free = recipe('Free'), entrance = structuredClone(free);
const surfaces = JSON.parse(recipes.split('### Entrance,')[1].match(/```json\n([\s\S]*?)\n```/)[1]);
entrance[0][1].name = 'entrance'; entrance[0][1].surface = surfaces.entrance;
entrance[1][1].rib_spacing_m = 3; entrance[1][1].purlin_spacing_m = 1.5;
delete entrance[1][1].supports;
for (const [name, calls] of [['vault', vault], ['free', free], ['entrance', entrance]]) {
  const target = join(here, name), workspace = join(root, '.agent-work/fs-judge41/capture', name);
  if (existsSync(target) || existsSync(workspace)) throw Error(`archive previous capture before repeating ${name}`);
  mkdirSync(target, { recursive: true }); mkdirSync(workspace, { recursive: true });
  const server = openServer(join(root, 'packages/mcp/src/server.ts'), workspace, { wait_ms: 180000 });
  const transcript = [], hashes = {};
  try {
    if (!await server.start()) throw Error('MCP initialize failed');
    for (const [tool, args] of [...calls, ['design_export', { format: 'dxf' }], ['design_export', { format: 'json' }]]) {
      const reply = await server.call(tool, args);
      if (reply.error) throw Error(`${name}/${tool}: ${reply.error}`);
      transcript.push({ tool, arguments: args, result: reply.result });
      for (const file of reply.result.files ?? []) {
        // Each format also emits the same preview. The pack checks read the named fabrication outputs only.
        if (basename(file.path) === 'preview.html') continue;
        const bytes = readFileSync(join(workspace, file.path)), filename = basename(file.path);
        if (hashes[filename]) throw Error(`repeated export filename ${filename}`);
        writeFileSync(join(target, filename), bytes);
        hashes[filename] = createHash('sha256').update(bytes).digest('hex');
      }
      console.log(`${name}: ${tool}${args.format ? ' ' + args.format : ''} completed`);
    }
  } finally { await server.close(); }
  writeFileSync(join(target, 'provenance.json'), JSON.stringify({
    source: 'docs/RECIPES.md; MCP stdio initialize then tools/call; unchanged product exports',
    product_revision: revision,
    recipe_sha256: createHash('sha256').update(recipes).digest('hex'),
    excluded: ['preview.html (not a fabricator read-back input)'], transcript, sha256: hashes,
  }, null, 2) + '\n');
}
