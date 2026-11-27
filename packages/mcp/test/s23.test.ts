import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { definitions, instructions } from '../src/tools/index.ts';
import { DEFLECTION_MARGIN } from '../../core/src/deflection-margin.ts';

// Unchanged first-call stdio captures: reply bytes except try, and the complete exported document.
// F2 adds retained whole-frame evidence to B21 JSON; removing those two fields recovers the previous hash.
// R42 updates only document hashes for the added joint assumption; reply hashes and timing limits remain fixed.
const baselines = [
  {
    "id": "B16",
    "args": {
      "design": "b16",
      "brief": {
        "use": "pavilion",
        "height_max_m": 4,
        "site": {
          "size_m": [
            8,
            6
          ]
        },
        "openings": [
          {
            "id": "door",
            "kind": "door",
            "side": "s"
          },
          {
            "id": "window",
            "kind": "window",
            "side": "e"
          }
        ]
      }
    },
    "reply": "5684d0f17afb5bb54f00b39cf0aa0233fddd45294997c282341cab66bdf11c43",
    "document": "031cad717fb41da60bc7da9b3cca0b031cd5a8d996e13e2404b174909d341df9",
    "before_s": 36.736129999999996,
    "try": {
      "tool": "frame_set",
      "arguments": {
        "design": "b16",
        "purlin_section": "CHS88.9x4.0",
        "purlin_spacing_m": 0.8999999999999999,
        "rib_section": "CHS88.9x4.0",
        "rib_spacing_m": 1.7999999999999998
      }
    }
  },
  {
    "id": "B17",
    "args": {
      "design": "b17",
      "brief": {
        "use": "room",
        "area_m2": 20,
        "headroom_m": 2.4,
        "height_max_m": 3.5,
        "form": [
          "box"
        ],
        "openings": [
          {
            "id": "door",
            "kind": "door",
            "side": "s"
          },
          {
            "id": "window",
            "kind": "window",
            "side": "e"
          },
          {
            "id": "window-2",
            "kind": "window",
            "side": "w"
          }
        ]
      }
    },
    "reply": "901db069586fd54483f09196625f38c207d396bdacf2bf94b45b56905e5904f1",
    "document": "73e68794376e754916b66975ae8e6019b3a661b77d5ba89de918de193402a39a",
    "before_s": 21.749010333999998,
    "try": null
  },
  {
    "id": "B19",
    "args": {
      "design": "b19",
      "brief": {
        "use": "room",
        "area_m2": 16,
        "headroom_m": 3,
        "form": [
          "box",
          "tall"
        ],
        "openings": [
          {
            "id": "door",
            "kind": "door",
            "side": "w"
          },
          {
            "id": "skylight",
            "kind": "skylight",
            "side": "top"
          }
        ]
      }
    },
    "reply": "1e3cc9271bc39c1e140c2e3154682ef3571045f8372b6320ec90d07327de29ff",
    "document": "28238185ff2c651b9dd661af1f0619934b26502ac01102cf2fd917d49f3f5599",
    "before_s": 26.898691959,
    "try": null
  },
  {
    "id": "B21",
    "args": {
      "design": "b21",
      "brief": {
        "use": "studio",
        "area_m2": 30,
        "headroom_m": 2.4,
        "height_max_m": 4.5,
        "form": [
          "lantern"
        ],
        "openings": [
          {
            "id": "door",
            "kind": "door",
            "side": "e"
          }
        ]
      }
    },
    // The work-product gate admits this frame; independent 0.2 m SciPy ratios promote deflection, giving total 0.968.
    "reply": "13a19fdebfc4ed04919c46e753dcaab3c716b63d820645dd26af1f7eada5bead",
    "document": "5c0ad9b63b61f142ee6d89cf86d272547835b41ba771ce9c715c14875df65aee",
    "before_s": 57.91204220800001,
    "try": null
  }
];
const keepCalls: [string, any][] = [
  [
    "brief_set",
    {
      "design": "studio",
      "brief": {
        "use": "studio",
        "area_m2": 40,
        "headroom_m": 2.4,
        "form": [
          "vault"
        ],
        "openings": [
          {
            "id": "door",
            "kind": "door",
            "side": "n"
          }
        ]
      }
    }
  ],
  [
    "design_new",
    {
      "name": "studio",
      "replace": true,
      "keep": true,
      "surface": {
        "kind": "extrude",
        "arch": {
          "span_m": 7,
          "rise_m": 2.2
        },
        "length_m": 7.850686719788597
      }
    }
  ],
  [
    "design_export",
    {
      "format": "json",
      "out": "review"
    }
  ]
];
const cageCalls: [string, any][] = [
  [
    "design_new",
    {
      "name": "x",
      "profile": "robotic-forming",
      "surface": {
        "kind": "cage",
        "box_m": [
          10,
          8,
          3
        ],
        "divisions": [
          3,
          2,
          1
        ],
        "remove": [
          "bottom-*"
        ]
      }
    }
  ],
  [
    "frame_set",
    {
      "rib_section": "SHS50x50x3.0",
      "rib_spacing_m": 3,
      "purlin_section": "SHS50x50x3.0",
      "purlin_spacing_m": 1.5
    }
  ],
  [
    "panels_set",
    {
      "sheet": "AL5005-3.0-1500x3000"
    }
  ],
  [
    "design_score",
    {}
  ],
  [
    "design_export",
    {
      "format": "json",
      "out": "x"
    }
  ]
];

type Call = [string, any];
const root = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = join(root, '.agent-work/fs-fix34');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 's23-'));
// Native check-run may start synthetic tests on an uncached judge; keep those under the owner's concurrency bound too.
const preload = join(run, 'test-concurrency.mjs');
writeFileSync(preload, `import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
for (const method of ['spawn', 'spawnSync']) {
  const spawn = cp[method];
  cp[method] = (file, args, options) => spawn(file, args?.includes('--test') && !args.some(a => a.startsWith('--test-concurrency')) ?
    ['--test-concurrency=2', '--test-timeout=600000', ...args] : args, options);
}
syncBuiltinESMExports();
`);
const sha = (x: string | Buffer) => createHash('sha256').update(x).digest('hex');
const results: object[] = [];
async function session(calls: Call[]) {
  const ws = mkdtempSync(join(run, 'ws-'));
  const child = spawn(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '', serial = 0;
  child.stderr.setEncoding('utf8'); child.stderr.on('data', data => { stderr += data; });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const exit = new Promise<number | null>((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
  const rows: { text: string; value: any; seconds: number }[] = [];
  const timer = setTimeout(() => child.kill('SIGKILL'), 180000);
  try {
    // Initialize before timing the FIRST tool call; each case has a fresh server and workspace.
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++serial, method: 'initialize', params: {} }) + '\n');
    const initialized = await lines.next(); assert.equal(initialized.done, false); assert.equal(JSON.parse(initialized.value!).id, serial);
    for (const [name, args] of calls) {
      const start = performance.now();
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++serial, method: 'tools/call', params: { name, arguments: args } }) + '\n');
      const line = await lines.next(), seconds = (performance.now() - start) / 1000;
      assert.equal(line.done, false, stderr);
      const response = JSON.parse(line.value!); assert.equal(response.id, serial); assert.equal(response.error, undefined);
      assert.equal(response.result.isError, undefined, response.result.content[0].text);
      const text = response.result.content[0].text; rows.push({ text, value: JSON.parse(text), seconds });
    }
  } finally { clearTimeout(timer); child.stdin.end(); child.kill('SIGTERM'); await exit; assert.equal(stderr, ''); }
  return { ws, rows };
}
for (const fixture of baselines) await test(`${fixture.id}: first brief_set below 15 s, identical reply and exported document`, async t => {
  const { ws, rows } = await session([['brief_set', fixture.args], ['design_export', { format: 'json' }]]);
  const first = rows[0]!, { try: optional, next, ...reply } = first.value;
  assert.equal(next, reply.score.accepted === 'yes' && reply.architecture.accepted === 'yes' ? 'design_export' : undefined);
  writeFileSync(join(run, `${fixture.id}-reply.json`), first.text + '\n');
  assert.ok(first.seconds < 15, `${fixture.id}: ${first.seconds.toFixed(3)} s >= 15 s`);
  assert.equal(sha(JSON.stringify(reply)), fixture.reply, 'all reply bytes except try and the added next');
  // B16's improvement and B21's null may become absent when the deterministic search allowance is exhausted.
  if (['B16', 'B21'].includes(fixture.id)) assert.ok(optional === undefined || JSON.stringify(optional) === JSON.stringify(fixture.try));
  else assert.deepEqual(optional, fixture.try);
  const file = rows[1]!.value.files.find((f: any) => f.path.endsWith('design.json')).path;
  // R62: .agent-work/MEASURE.md predicts unchanged baseline verdicts and geometry; only this export field is new.
  const { interim_deflection_margin, ...priorDocument } = JSON.parse(readFileSync(join(ws, file), 'utf8'));
  assert.equal(interim_deflection_margin, DEFLECTION_MARGIN);
  assert.equal(sha(JSON.stringify(priorDocument)), fixture.document, 'complete pre-margin geometry, specification and measured record');
  const row = { id: fixture.id, before_s: fixture.before_s, after_s: first.seconds, bytes: Buffer.byteLength(first.text), try: optional ?? null };
  results.push(row); writeFileSync(join(run, 'timings.json'), JSON.stringify(results, null, 2)); t.diagnostic(JSON.stringify(row));
});
await test('headroom-low-keep: honest failed door and architecture agree with native check-run', async () => {
  // R54: keep reruns rules; retaining the requirements needs an explicit brief on the replacement.
  const calls = structuredClone(keepCalls); calls[1]![1].brief = calls[0]![1].brief;
  const { ws, rows } = await session(calls);
  const file = join(ws, rows.at(-1)!.value.files.find((f: any) => f.path.endsWith('design.json')).path);
  const doc = JSON.parse(readFileSync(file, 'utf8')), door = doc.brief_measured.openings.find((o: any) => o.id === 'door');
  assert.equal(doc.brief_measured.usable_m2, 0); assert.equal(door.pass, false);
  assert.equal(door.clear_width_m, 0); assert.equal(door.clear_height_m, 0);
  const cli = spawnSync(process.execPath, ['--import', preload, 'judge/check-run.mjs', '--suite', 'design', '--input', file, '--profile', doc.profile, '--json'],
    { cwd: root, encoding: 'utf8', timeout: 600000, maxBuffer: 16 << 20, env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
  writeFileSync(join(run, 'headroom-cli-run.json'), JSON.stringify({ status: cli.status, stdout: cli.stdout, stderr: cli.stderr }, null, 2));
  assert.equal(cli.error, undefined); assert.equal(cli.status, 1, cli.stderr);
  assert.notEqual(cli.stdout.trim(), '', `check-run returned no JSON: ${cli.stderr}`);
  const report = JSON.parse(cli.stdout); assert.equal(report.selftest.intact, true); assert.equal(report.lock.intact, true);
  const architecture = report.reports[0].architecture, product = rows[1]!.value.score.architecture;
  assert.equal(product.total, architecture.total); assert.equal(product.accepted, architecture.accepted ? 'yes' : 'no');
  assert.equal(product.limited_by, architecture.limited_by);
  assert.equal(architecture.rows.find((r: any) => r.id === 'brief-honest').score, 1);
  assert.equal(architecture.rows.find((r: any) => r.id === 'brief-openings').score, 0);
  writeFileSync(join(run, 'headroom-cli.json'), cli.stdout);
});
// measure-e4 class B: this 10x8x3 m SHS50 cage refuses under both readings (frame ratio 2.1460324014).
await test('replacement hbox10: design_score fits 2500 bytes and retains interim limit and remedy', async t => {
  const { rows } = await session(cageCalls.slice(0, 4)), row = rows[3]!;
  const bytes = Buffer.byteLength(row.text); assert.ok(bytes <= 2500, `${bytes} B`);
  assert.equal(row.value.total, 0.6002); assert.equal(row.value.accepted, 'no');
  const fix = row.value.checks.find((r: any) => r.id === 'prelim-purlin-deflection').fix;
  // R62 names the footed interim refusal; see .agent-work/MEASURE.md.
  assert.match(fix, /over the interim limit of 0\.89 of the allowed deflection; preliminary/); assert.match(fix, /shorten.*span.*deepen.*section/);
  writeFileSync(join(run, 'hbox10-score.json'), row.text); t.diagnostic(`hbox10: ${bytes} B`);
});
await test('contract remains within 9000 bytes', () => assert.ok(Buffer.byteLength(JSON.stringify(definitions) + instructions) <= 9000));
