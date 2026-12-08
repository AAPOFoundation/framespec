import assert from 'node:assert/strict';
import test from 'node:test';
import { linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDesign, saveDesign, writeExports } from '../src/store.ts';
import { validate } from '../src/validate.ts';
import { definitions } from '../src/tools/index.ts';
import { dimension } from '../../core/src/modules/brief/units.ts';

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'framespec-store-'));
}

test('store atomic write leaves no temp files, preserves reads, and refuses hard-linked state files when permitted', () => {
  const root = tempDir();
  try {
    const ws = join(root, 'ws'), outside = join(root, 'outside');
    mkdirSync(ws); mkdirSync(outside);
    const sentinel = join(outside, 'sentinel.json');
    writeFileSync(sentinel, '{"untouched":true}');
    const spec = { id: 'demo', profile: 'conventional-2026', surface: { kind: 'extrude', length_m: 6, profile: { start: [-2, 0], segments: [{ to: [2, 0], radius_m: 2.2, bulge: 'left' }] } } } as any;
    saveDesign(ws, 'design_new', spec);
    saveDesign(ws, 'design_new', { ...spec, profile: 'robotic-forming' });
    const files = readdirSync(join(ws, 'designs', 'demo'));
    assert.deepEqual(files, ['state.json']);
    assert.equal(openDesign(ws, 'design_describe', 'demo').profile, 'robotic-forming');

    const hardWs = join(root, 'hard');
    mkdirSync(join(hardWs, 'designs', 'demo'), { recursive: true });
    let linked = false;
    try { linkSync(sentinel, join(hardWs, 'designs', 'demo', 'state.json')); linked = true; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error; }
    if (linked) {
      assert.throws(() => saveDesign(hardWs, 'design_new', spec), /linked/);
      assert.equal(readFileSync(sentinel, 'utf8'), '{"untouched":true}');
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('validate ignores prototype keys on specParts lookup', () => {
  const schema = definitions.find(d => d.name === 'design_new')!.inputSchema;
  assert.throws(() => validate('design_new', { toString: {} }, schema), /unknown argument/);
});

test('writeExports archives corrupt latest design.json and binary pngs without crashing', () => {
  const ws = tempDir();
  try {
    const latest = join(ws, 'designs', 'demo', 'exports', 'latest');
    mkdirSync(latest, { recursive: true });
    writeFileSync(join(latest, 'design.json'), '{broken json');
    writeFileSync(join(latest, 'preview.png'), new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]));
    const out = writeExports(ws, 'demo', 'latest', [{ name: 'design.json', content: '{"spec_hash":"abcdef0123456789"}' }], 'abcdef0123456789');
    assert.equal(out.length, 1);
    assert.equal(out[0]!.path, 'designs/demo/exports/latest/design.json');
    const stale = readdirSync(join(ws, 'designs', 'demo', 'exports')).filter(n => n.startsWith('stale-'));
    assert.equal(stale.length, 1);
    assert.deepEqual(readdirSync(latest), ['design.json']);
  } finally { rmSync(ws, { recursive: true, force: true }); }
});

test('brief units rejects prototype-inherited rect and diameter keys', () => {
  const protoRect = Object.create({ rect: [4, 5] }); protoRect.extra = 1;
  const protoDiam = Object.create({ diameter: 6 }); protoDiam.extra = 1;
  assert.throws(() => dimension(protoRect, 4, 400, 'area_m2', {}), /invalid area object/);
  assert.throws(() => dimension(protoDiam, 4, 400, 'area_m2', {}), /invalid area object/);
});
