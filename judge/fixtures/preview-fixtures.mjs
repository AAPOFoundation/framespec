// Synthetic export documents from judge geometry, not product export functions.
import { gzipSync } from 'node:zlib';
import { memberGeom, panelCorners } from '../lib/geom.mjs';
import { scoreDesign } from '../lib/score.mjs';
import { previewProblems } from '../lib/preview.mjs';
import { applyOps } from '../lib/cases.mjs';
const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export function fixtureHtml(data, notice = 'Preliminary. Not certified. Not a strength check.', encoding, verdict) {
  const payload = structuredClone(data);
  if (encoding === 'delta') {
    payload.coordinate_encoding = 'delta'; payload.quantum_m = 0.00001;
    for (const item of [...payload.members, ...payload.panels]) {
      let prior = [0, 0, 0]; item.points = item.points.map(point => {
        const quantised = point.map(x => Math.round(x / payload.quantum_m)), difference = quantised.map((x, i) => x - prior[i]); prior = quantised; return difference;
      });
    }
  }
  const embedded = encoding ? { encoding: 'gzip-base64', payload: gzipSync(JSON.stringify(payload)).toString('base64') } : payload;
  return '<!doctype html><html><head><style>body{font:14px system-ui}</style></head><body>' +
    `<p>Profile: ${escape(data.profile)} · Total score: ${data.total.toFixed(4)}${verdict ? ` · Bar: ${verdict.bar.toFixed(4)} · ${verdict.accepted ? 'Accepted' : 'Below'}` : ''}</p><p>${escape(notice)}</p>` +
    `<script id="preview-data" type="application/json">${JSON.stringify(embedded).replaceAll('<', '\\u003c')}</script><script>const ready = true;</script></body></html>`;
}
const guards = new Map(), bases = new Map();
function guardHtml(members = 20000, panels = 50000) {
  const key = members + ':' + panels;
  if (guards.has(key)) return guards.get(key);
  const data = { version: 1, coordinate_encoding: 'metres', quantum_m: 0, total: 1, profile: 'conventional-2026',
    members: Array.from({ length: members }, (_, i) => ({ id: 'M' + i, points: [[0, 0, 0], [1, 0, 0]] })),
    panels: Array.from({ length: panels }, (_, i) => ({ id: 'P' + i, columns: 0, problem: 0, points: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] })) };
  const html = fixtureHtml(data, undefined, 'gzip'); guards.set(key, html); return html;
}
export async function previewFixture(doc, ctx, c) {
  if (c.dense_geometry) {
    // 20,001 elements make one missing/moved element round to 1 without the
    // check's mismatch cap. Construct only geometry, without a quadratic score.
    doc.frame.members = Array.from({ length: 20000 }, (_, i) => ({ id: 'M' + i, shape: 'straight', start: [0, 0, 0], end: [1, 0, 0] }));
    doc.panels.items = doc.panels.items.slice(0, 1);
    const data = applyOps({ version: 1, coordinate_encoding: 'metres', profile: ctx.profile.id, total: 1,
      members: doc.frame.members.map(m => ({ id: m.id, points: [m.start, m.end] })),
      panels: doc.panels.items.map(p => ({ id: p.id, columns: 0, problem: 0, points: panelCorners(p) })) }, c.preview_ops);
    const html = fixtureHtml(data); return { doc, html, again: html };
  }
  if (c.guard) {
    let html = guardHtml(c.guard_members, c.guard_panels); if (c.pad_bytes) html += ' '.repeat(c.pad_bytes);
    return { doc, html, again: html, guard: true };
  }
  doc.profile = ctx.profile.id;
  const key = JSON.stringify(doc);
  if (!bases.has(key)) {
    const problems = await previewProblems(doc, ctx), score = await scoreDesign(doc, ctx);
    const data = { version: 1, name: doc.id, coordinate_encoding: 'metres', quantum_m: 0, profile: doc.profile, total: score.total,
    members: doc.frame.members.map(m => ({ id: m.id, points: memberGeom(m, 32).line })),
    panels: doc.panels.items.map(p => ({ id: p.id, problem: problems.get(p.id), columns: p.kind === 'double' ? p.grid[0].length : 0,
      points: p.kind === 'double' ? p.grid.flat() : p.disc ? Array.from({ length: 32 }, (_, i) => [p.disc.centre[0] + p.disc.radius_m * Math.cos(2 * Math.PI * i / 32), p.disc.centre[1] + p.disc.radius_m * Math.sin(2 * Math.PI * i / 32), p.disc.centre[2]]) : panelCorners(p) })) };
    bases.set(key, { data, verdict: { bar: score.bar, accepted: score.accepted } });
  }
  const { verdict } = bases.get(key);
  let data = structuredClone(bases.get(key).data);
  if (c.duplicate_panel) data.panels.push(structuredClone(data.panels[0]));
  if (c.foreign_members) data.members.forEach(m => { m.points = m.points.map(p => [p[0] + 0.3, p[1], p[2]]); });
  if (c.half_members) data.members = data.members.slice(0, data.members.length / 2);
  data = applyOps(data, c.preview_ops);
  let html = fixtureHtml(data, c.notice, c.encoding, c.verdict === false ? null : verdict);
  if (c.append) html += c.append;
  if (c.replace) html = html.replace(c.replace[0], c.replace[1]);
  if (c.display_score !== undefined) html = html.replace(/Total score:\s*[\d.]+/, 'Total score: ' + c.display_score);
  // Keep the emitted HTML valid while seeding a fault in the document judged
  // against it; this exercises error attribution without sharing that error
  // with the synthetic producer.
  return { doc: applyOps(doc, c.judged_ops), html, again: html + (c.again_suffix ?? ''), guard: c.size_case === true };
}
