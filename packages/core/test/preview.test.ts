import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { writeFileSync, mkdirSync } from 'node:fs';
import { previewData, runPreview } from './preview-harness.ts';
import { guardDoc } from './preview-guard.ts';
import exporter from '../src/modules/export/module.ts';
import curve from '../src/modules/curve/module.ts';

exporter.init(() => curve);
test('guard export retains 50,000 forming grids and 20,000 sampled arcs within 8 MB', async () => {
  const doc = guardDoc(), started = performance.now();
  const html = exporter.api.preview(doc, { total: 0, problems: {} }).text;
  const export_ms = performance.now() - started, bytes = Buffer.byteLength(html), data = previewData(html);
  assert.ok(bytes < 8_000_000, `${bytes} bytes`); assert.equal(data.quantum_m, 0.00001);
  assert.equal(data.members.length, 20_000); assert.equal(data.panels.length, 50_000);
  for (let i = 0; i < data.panels.length; i++) {
    assert.equal(data.panels[i].id, doc.panels.items[i]!.id);
    const panel = doc.panels.items[i]!;
    assert.equal(panel.kind, 'double'); if (panel.kind !== 'double') continue;
    const original = panel.grid.flat(); assert.equal(data.panels[i].points.length, original.length);
    data.panels[i].points.forEach((p: number[], j: number) => p.forEach((v, k) => assert.ok(Math.abs(v - original[j]![k]!) <= 0.00000501)));
  }
  for (let i = 0; i < data.members.length; i++) {
    assert.equal(data.members[i].id, doc.frame.members[i]!.id); assert.equal(data.members[i].points.length, 33);
  }
  assert.equal(exporter.api.preview(doc, { total: 0, problems: {} }).text, html);
  const loadStart = performance.now(), run = await runPreview(html), stub_load_ms = performance.now() - loadStart;
  assert.equal(run.draws.reduce((sum, count) => sum + count, 0), 50_000 * 32 * 3 + 20_000 * 32 * 2);
  const scratch = new URL('../../../.agent-work/fs-view/', import.meta.url); mkdirSync(scratch, { recursive: true });
  writeFileSync(new URL('guard.html', scratch), html);
  writeFileSync(new URL('guard-measurements.json', scratch), JSON.stringify({ bytes, export_ms, stub_load_ms,
    uploaded_bytes: run.uploads.reduce((n, r) => n + r.bytes, 0), vertices: run.draws.reduce((n, r) => n + r, 0),
    note: 'Node canvas stub: CPU preparation only; no GPU rendering or browser frame timing.' }, null, 2));
});

test('empty preview, hostile labels and all controls are safe', async () => {
  const doc = guardDoc(); doc.frame.members = []; doc.panels.items = [];
  doc.id = '</script><img src=x onerror=alert(1)>'; doc.notice += ' <script>bad()</script>';
  const html = exporter.api.preview(doc, { total: 0, problems: {} }).text;
  assert.equal((html.match(/<script/g) ?? []).length, 2);
  assert.equal(previewData(html).name, doc.id);
  const run = await runPreview(html);
  assert.match(run.nodes.get('status').textContent, /No frame or panels yet/);
  run.fire('zoom-in', 'click'); run.fire('zoom-out', 'click');
  run.fire('view', 'keydown', { key: '0' }); run.fire('view', 'wheel', { deltaY: -100000 }); await run.flush();
  assert.ok(run.matrices.flat().every(Number.isFinite));
  run.fire('view', 'webglcontextlost'); assert.match(run.nodes.get('status').textContent, /context lost/);
});
