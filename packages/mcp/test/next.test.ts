import test from 'node:test';
import { DEFLECTION_MARGIN } from '../../core/src/deflection-margin.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDoc, registry } from '../../core/src/design.ts';
import { briefBudget } from '../src/common.ts';
import { definitions, instructions } from '../src/tools/index.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = join(root, '.agent-work/fs-next');
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'tests-'));
type Call = [string, any];
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
function wire(ws: string, calls: Call[]) {
  const messages = calls.map(([name, args], i) => ({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name, arguments: args } }));
  const child = spawnSync(process.execPath, [join(root, 'packages/mcp/src/server.ts'), '--workspace', ws], {
    input: messages.map(m => JSON.stringify(m)).join('\n') + '\n', encoding: 'utf8', timeout: 600000, maxBuffer: 16 << 20,
  });
  assert.equal(child.error, undefined); assert.equal(child.status, 0, child.stderr); assert.equal(child.stderr, '');
  const replies = child.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(replies.map(r => r.id), messages.map(m => m.id));
  return replies.map(r => { assert.equal(r.result.content.length, 1); return r.result; });
}
const value = (reply: any) => { assert.equal(reply.isError, undefined, reply.content[0].text); return JSON.parse(reply.content[0].text); };
const stored = (ws: string, id: string) => JSON.parse(readFileSync(join(ws, 'designs', id, 'state.json'), 'utf8'));
const nextStep = (reply: any) => assert.equal(reply.next,
  reply.score.accepted === 'yes' && reply.architecture.accepted === 'yes' ? 'design_export' : undefined);

// Captured from the unmodified product before fs-next: whole replies and complete exported documents.
// F2 adds retained whole-frame evidence to B21 JSON; removing those two fields recovers the previous hash.
// R42 updates only document hashes for the added joint assumption; first-call reply hashes remain fixed.
const baselines = [
  {
    "id": "B01",
    "args": {
      "design": "b01",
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
    },
    "reply": "dcf591dbae42099042204a056ae7dfb16997f0f10ab95da9ced34fce21ae43d7",
    "document": "cf0b2257bdad1bafbeb2e2e3caa89a075e7a62d3f65d4f979a6cec1ec6a93a8b"
  },
  {
    "id": "B09",
    "args": {
      "design": "b09",
      "brief": {
        "use": "room",
        "area_m2": 30,
        "headroom_m": 2.4,
        "form": [
          "dome"
        ],
        "openings": [
          {
            "id": "door",
            "kind": "door",
            "side": "e"
          },
          {
            "id": "skylight",
            "kind": "skylight",
            "side": "top"
          }
        ]
      }
    },
    "reply": "3d2a230c9c797f4db9f4dbc7419928932a2286ec7fefff85af124439ac38aceb",
    "document": "ec228776645e47ec090731d31a8c61f2a1ae0c04f5ef9c5e7a4e037b4df764fc"
  },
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
    "document": "031cad717fb41da60bc7da9b3cca0b031cd5a8d996e13e2404b174909d341df9"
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
    // W4b's oracle-backed retained reading changes only score.total (0.8121 -> 0.968)
    // and score.limited_by (prelim-purlin-deflection -> null); the document is unchanged.
    "reply": "13a19fdebfc4ed04919c46e753dcaab3c716b63d820645dd26af1f7eada5bead",
    "document": "5c0ad9b63b61f142ee6d89cf86d272547835b41ba771ce9c715c14875df65aee"
  }
];
for (const fixture of baselines) await test(`${fixture.id}: first brief_set changes only by next design_export`, () => {
  const ws = mkdtempSync(join(run, 'ws-'));
  const replies = wire(ws, [['brief_set', fixture.args], ['design_export', { format: 'json' }]]);
  const { next, ...reply } = value(replies[0]);
  assert.equal(next, 'design_export');
  assert.equal(sha(JSON.stringify(reply)), fixture.reply, 'all previous reply fields, including try, are unchanged');
  assert.ok(Buffer.byteLength(replies[0].content[0].text) <= 1500);
  const file = value(replies[1]).files.find((f: any) => f.path.endsWith('design.json')).path;
  // R62: preserve the complete prior document pin and assert the new export-only notice (.agent-work/MEASURE.md).
  const { interim_deflection_margin, ...priorDocument } = JSON.parse(readFileSync(join(ws, file), 'utf8'));
  assert.equal(interim_deflection_margin, DEFLECTION_MARGIN);
  assert.equal(sha(JSON.stringify(priorDocument)), fixture.document);
});

// Literal B16-161047 transcript prefix, including both catalogue calls and all three hand-shaped design_new calls.
// Kept inline so the regression does not depend on the external, read-only pilot folder.
const pilotBrief = {
  site: { size_m: [8, 6], long_axis: 'ew' }, height_max_m: 4, use: 'pavilion', form: ['box'],
  openings: [{ id: 'door', kind: 'door', side: 's', width_m: 1, height_m: 2.1, sill_m: 0 },
    { id: 'window', kind: 'window', side: 'e', width_m: 1.2, height_m: 1, sill_m: 0.9 }],
};
const dense = {
  id: 'pavilion', surface: { kind: 'cage', box_m: [8, 6, 3.5], divisions: [4, 3, 2], remove: ['bottom-*'] }, brief: pilotBrief,
  frame: { rib_section: 'SHS100x100x5.0', rib_spacing_m: 2, purlin_section: 'SHS75x75x4.0', purlin_spacing_m: 1 },
  panels: { sheet: 'AL5005-3.0-1200x3000', max_length_m: 3, max_width_m: 1.2, joint_m: 0.01 },
};
const retry: Call = ['brief_set', { brief: pilotBrief, design: 'pavilion' }];
const prefix: Call[] = [
  ['catalog_find', { kind: 'sections' }], ['catalog_find', { kind: 'sheets' }],
  ['brief_set', { brief: pilotBrief, design: 'design' }], ['design_new', { spec: dense, name: 'pavilion' }],
  ['design_new', { spec: { ...dense, surface: { kind: 'extrude', length_m: 6,
    profile: { start: [-4, 0], segments: [{ to: [-4, 3.5] }, { to: [4, 3.5] }, { to: [4, 0] }] } } }, name: 'pavilion', replace: true }],
  ['design_new', { spec: { ...dense, frame: { ...dense.frame, rib_section: 'RHS150x100x5.0' } }, name: 'pavilion', replace: true, profile: 'robotic-forming' }],
];
await test('B16 pilot: the dense design recovers through a verified remedy within two calls', async t => {
  const ws = mkdtempSync(join(run, 'pilot-')), initial = wire(ws, prefix);
  initial.forEach(value); nextStep(value(initial[2]));
  const before = stored(ws, 'pavilion'), reg = await registry(), api = reg.get('brief').api!;
  const doc = buildDoc(before, reg), target = { ...before.brief, area_m2: doc.brief_measured!.usable_m2 };
  const plan = api.plan(target, before);
  const spec = { ...before, surface: plan.surface, north_deg: plan.north_deg };
  const made = buildDoc(spec, reg), budget = briefBudget(plan, reg), seconds = budget.estimate(made);
  assert.notDeepEqual(made.surface, doc.surface, 'the call rebuilds the massing plan');
  const attempted = wire(ws, [retry])[0];
  let accepted;
  if (attempted.isError) {
    const message = attempted.content[0].text;
    assert.deepEqual(stored(ws, 'pavilion'), before, 'refusal leaves the saved design unchanged');
    assert.match(message, new RegExp(`estimated call time ${seconds.toFixed(1)} s`));
    const remedy = /frame_set with rib_section (\S+) and purlin_section (\S+), then repeat brief_set \(re-run: ([\d.]+) s\)/.exec(message);
    assert.ok(remedy, message);
    const frame = { ...before.frame, rib_section: remedy[1], purlin_section: remedy[2] };
    const repaired = buildDoc({ ...spec, frame }, reg), repairedSeconds = budget.estimate(repaired);
    assert.ok(repairedSeconds < seconds && repairedSeconds <= 20);
    assert.equal(repairedSeconds.toFixed(1), remedy[3], 'remedy includes the same planning/build estimate');
    const followed = wire(ws, [['frame_set', { design: 'pavilion', ...frame }], retry]);
    followed.forEach(value); accepted = value(followed[1]);
    t.diagnostic(`full brief estimate ${seconds.toFixed(1)} -> ${repairedSeconds.toFixed(1)} s; two repair calls succeeded`);
  } else accepted = value(attempted);
  nextStep(accepted);
  t.diagnostic(`recovered fabrication ${accepted.score.total}, architecture ${accepted.architecture.total}; ${Buffer.byteLength(JSON.stringify(accepted))} bytes`);
  assert.ok(Buffer.byteLength(JSON.stringify(accepted)) <= 1500);
  assert.deepEqual(stored(ws, 'pavilion').brief, before.brief);
  assert.deepEqual(stored(ws, 'pavilion').surface, made.spec.surface);
  value(wire(ws, [['design_export', { design: 'pavilion', format: 'json' }]])[0]);
});

await test('a brief whose fabrication total fails does not say export', () => {
  const ws = mkdtempSync(join(run, 'repair-'));
  value(wire(ws, [['brief_set', baselines[0]!.args]])[0]);
  const before = stored(ws, 'b01');
  const replies = wire(ws, [['frame_set', { ...before.frame, purlin_section: 'SHS50x50x3.0', rib_spacing_m: 5 }],
    ['brief_set', { brief: {} }]]);
  replies.forEach(value);
  const reply = value(replies[1]); assert.equal(reply.score.accepted, 'no'); nextStep(reply);
});

await test('tool contract remains within 9000 bytes', () => {
  assert.ok(Buffer.byteLength(JSON.stringify(definitions) + instructions) <= 9000);
});
