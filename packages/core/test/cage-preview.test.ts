import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModules } from '../src/registry.ts';
import { buildDoc } from '../src/design.ts';
import type { DesignDoc } from '../src/model.ts';
import { previewData, runPreview } from './preview-harness.ts';
import { irregularVertices } from '../src/modules/export/preview-cage.ts';
import { webgl } from '../src/modules/export/preview-webgl.ts';
import { runtime } from '../src/modules/export/preview-runtime.ts';

// The cage in the preview (contract section 7; judge/CAGE-CONTRACT-NOTES.md "Preview cage form"): checked from the page's own bytes, with no judge code.
const reg = await loadModules(), exporter = reg.get('export').api as { preview(doc: DesignDoc, info: { total: number; problems: object }): { text: string } };
const cageModule = reg.get('cage').probes!;
const FRAME = { rib_section: 'CHS88.9x4.0', purlin_section: 'CHS88.9x4.0', rib_spacing_m: 3, purlin_spacing_m: 1.5 }, SHEET = { sheet: 'AL5005-3.0-1500x3000' };
const OPEN = { kind: 'cage', box_m: [6, 4, 3], divisions: [3, 2, 1], remove: ['bottom-*'] }, TORUS = { kind: 'cage', torus_m: [4, 1], divisions: [6, 4] };
const BRANCH = { kind: 'cage', box_m: [9, 9, 3], divisions: [3, 3, 1], extrude: [{ faces: ['top-1-1'], by_m: 3, scale: 0.6 }], crease: ['top-*'] };
const build = (surface: object, frame: object | null = FRAME, panels: object | null = SHEET) =>
  buildDoc({ id: 'c', profile: 'robotic-forming', surface, ...(frame ? { frame } : {}), ...(panels ? { panels } : {}) } as never, reg) as DesignDoc;
const page = (doc: DesignDoc) => exporter.preview(doc, { total: 0.9, problems: {} }).text;
const open = build(OPEN), torus = build(TORUS), branch = build(BRANCH, { ...FRAME, rib_spacing_m: 1.5 });
const cageOf = (doc: DesignDoc) => (doc.surface as Extract<DesignDoc['surface'], { kind: 'cage' }>).cage;
const edgeCount = (faces: number[][]) => new Set(faces.flatMap(c => c.map((v, k) => [v, c[(k + 1) % c.length]!].sort((a, b) => a - b).join(',')))).size;
const sum = (list: number[]) => list.reduce((n, x) => n + x, 0);

test('the page embeds the document\'s cage exactly: vertices in order, face cycles, creased edges', () => {
  for (const doc of [open, torus, branch]) {
    const data = previewData(page(doc)), recorded = cageOf(doc);
    assert.deepEqual(data.cage.vertices, recorded.vertices);
    assert.deepEqual(data.cage.faces, recorded.faces.map(f => f.v));
    assert.deepEqual(data.cage.sharp, recorded.sharp);
    assert.deepEqual(Object.keys(data.cage).sort(), ['faces', 'irregular', 'nodes', 'sharp', 'vertices']);
  }
  assert.ok(cageOf(branch).sharp.length > 0, 'the creased branch carries sharp edges');
  assert.deepEqual(previewData(page(torus)).cage.irregular, [], 'a torus has no irregular vertex');
  assert.ok(previewData(page(branch)).cage.irregular.length > 0);
});

test('the irregular vertices are the cage module\'s own classification, ascending, live vertices only', () => {
  for (const [doc, surface] of [[open, OPEN], [torus, TORUS], [branch, BRANCH]] as const) {
    const recorded = cageOf(doc), live = [...new Set(recorded.faces.flatMap(f => f.v))].sort((a, b) => a - b);
    const expected = live.filter(v => (cageModule['cage.vertex']!({ surface, vertex: v }) as { class: string }).class === 'irregular');
    assert.deepEqual(irregularVertices(recorded.faces.map(f => f.v), recorded.sharp), expected);
    assert.deepEqual(previewData(page(doc)).cage.irregular, expected);
  }
  // a creased cage reads sharp-regular where two creases continue and irregular where they meet; a cage with a hole reads its rim
  assert.ok(previewData(page(open)).cage.irregular.length > 0);
});

test('the control is one enabled checkbox labelled Cage, beside Frame and Panels', () => {
  const html = page(open);
  assert.equal((html.match(/id="cage"/g) ?? []).length, 1);
  assert.match(html, /<label><input id="panels" type="checkbox" checked>Panels<\/label><label><input id="cage" type="checkbox" checked>Cage<\/label>/);
  assert.doesNotMatch(html, /id="cage"[^>]*disabled/);
});

test('a design that is not a cage gets none of it, and its page is the common page', () => {
  const doc = JSON.parse(JSON.stringify(open)) as DesignDoc;
  doc.surface = { kind: 'extrude', length_m: 6, profile: { start: [0, 0], segments: [{ to: [4, 0] }] } };
  const html = page(doc);
  assert.doesNotMatch(html, /id="cage"|node_marks|"cage"|cage-edge|--cage/);
  assert.ok(html.includes(`<script>${webgl}${runtime}</script>`), 'the common scripts, byte for byte');
  assert.equal((html.match(/<script/g) ?? []).length, 2);
});

test('the page draws the cage from the embedded copy, once, and the control hides it', async () => {
  for (const doc of [open, branch]) {
    const html = page(doc), data = previewData(html), run = await runPreview(html), cage = data.cage;
    const lines = 2 * edgeCount(cage.faces), marks = 24 * cage.irregular.length + 8 * cage.nodes.length;
    const frame = () => { const before = run.draws.length; return { before, then: () => sum(run.draws.slice(before)) }; };
    const flush = async (checked: boolean) => { const f = frame(); run.nodes.get('cage').checked = checked; run.fire('cage', 'change'); await run.flush(); return f.then(); };
    const on = await flush(true), off = await flush(false), again = await flush(true);
    assert.equal(on - off, 2 * lines + marks, 'far and near wireframe passes plus the irregular and node markers');
    assert.equal(again, on);
    assert.match(run.nodes.get('status').textContent, new RegExp(`cage ${cage.faces.length} faces, ${cage.irregular.length} irregular`));
    assert.ok(run.matrices.flat().every(Number.isFinite));
  }
});

test('recorded nodes are marked in their own style, at the connection\'s point', async () => {
  const doc = JSON.parse(JSON.stringify(open)) as DesignDoc;
  assert.ok(doc.connections.length >= 2);
  doc.connections[0]!.node = { angle_deg: 40, zone_m: 0.2 }; doc.connections[1]!.node = { angle_deg: 35, zone_m: 0.3 };
  const html = page(doc), data = previewData(html);
  assert.deepEqual(data.cage.nodes, [doc.connections[0]!.id, doc.connections[1]!.id]);
  assert.deepEqual(data.node_marks, [0, 1].map(i => ({ id: doc.connections[i]!.id, at: doc.connections[i]!.at })));
  const withNodes = await runPreview(html), without = await runPreview(page(open));
  const first = (run: Awaited<ReturnType<typeof runPreview>>) => sum(run.draws.slice(-run.draws.length));
  assert.equal(first(withNodes) - first(without), 2 * 8, 'two nodes of four segments each');
  assert.match(html, /Recorded node/);
  assert.deepEqual(previewData(page(open)).cage.nodes, [], 'no records, no markers');
});

test('the cage stays plain metres when the page quantises its panels and members', () => {
  const big = JSON.parse(JSON.stringify(torus)) as DesignDoc;
  big.panels.items = Array.from({ length: 24 }, () => big.panels.items).flat();
  const html = page(big), data = previewData(html);
  assert.equal(data.coordinate_encoding, 'delta');
  assert.equal(data.quantum_m, 0.00001);
  assert.deepEqual(data.cage.vertices, cageOf(big).vertices, 'no rounding, no delta');
  assert.ok(html.includes('"encoding":"gzip-base64"'));
  assert.ok(Buffer.byteLength(html) < 8_000_000);
});

test('the cage page holds no second copy: one data block, no coordinate list in the scripts', () => {
  const html = page(branch), scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]!).join('\n');
  assert.equal((html.match(/<script/g) ?? []).length, 2);
  assert.ok(/\.cage\b/.test(scripts));
  assert.ok(![...scripts.matchAll(/(?:\[[-\d.e]+,[-\d.e]+,[-\d.e]+\],?){9,}/g)].length, 'no run of more than eight triples');
  assert.ok(!/(?<![\w.])[-\d.]+(?:,[-\d.]+){11,}/.test(scripts));
  assert.equal(page(branch), html, 'repeat exports are identical');
  assert.equal((html.match(/<script id="preview-data"/g) ?? []).length, 1);
});
