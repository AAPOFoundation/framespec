import { gzipSync } from 'node:zlib';
import type { DesignDoc } from '../../model.ts';
import { JOINT_STIFFNESS_REQUIREMENT } from '../../model.ts';
import { DEFLECTION_MARGIN } from '../../deflection-margin.ts';
import type { File } from './format.ts';
import type { PreviewCurve } from './preview-geometry.ts';
import type { Problems } from './problems.ts';
import { problemDecision } from './problems.ts';
import { xml } from './format.ts';
import { memberPoints } from './geometry.ts';
import { panelMesh } from './preview-geometry.ts';
import { panelTypes } from './schedule.ts';
import { webgl } from './preview-webgl.ts';
import { runtime } from './preview-runtime.ts';
import { cageControl, cageParts, cageRuntime, cageStyle, cageWebgl } from './preview-cage.ts';
import { fabData, playbackBar, playbackStyle, playbackToggles } from './preview-playback.ts';

export type PreviewInfo = { total: number; problems: Problems; bar?: number; accepted?: boolean };
export function preview(doc: DesignDoc, curve: PreviewCurve, info: PreviewInfo): File {
  const decision = typeof info.bar === 'number' && typeof info.accepted === 'boolean' ? { bar: info.bar, accepted: info.accepted } : problemDecision(info.problems);
  const verdict = decision ? ` · Bar: ${decision.bar.toFixed(4)} · ${decision.accepted ? 'Accepted' : 'Below'}` : ' · Acceptance not supplied';
  const groups = panelTypes(doc), types = [...groups.keys()];
  const labels = new Map([...groups.values()].flatMap((panels, index) => panels.map(p => [p.id, index] as const)));
  const cage = cageParts(doc), fab = fabData(doc);
  const data = { version: 1, name: doc.id, profile: doc.profile, total: info.total, quantum_m: 0, coordinate_encoding: 'metres', types,
    members: doc.frame.members.map(m => ({ id: m.id, points: memberPoints(m, curve) })),
    panels: doc.panels.items.map(p => ({ id: p.id, type: labels.get(p.id)!, problem: info.problems[p.id] ?? 0,
      ...panelMesh(p, doc, curve) })), ...(cage ? { cage: cage.cage, node_marks: cage.node_marks } : {}), ...(fab ? { fab } : {}) };
  let json = JSON.stringify(data);
  if (Buffer.byteLength(json) > 7_500_000) {
    data.quantum_m = 0.00001;
    data.coordinate_encoding = 'delta';
    for (const item of [...data.members, ...data.panels]) {
      const previous = [0, 0, 0];
      item.points = item.points.map(p => p.map((v, axis) => {
        const value = Math.round(v / data.quantum_m), delta = value - previous[axis]!;
        previous[axis] = value; return delta;
      }) as typeof p);
    }
    json = JSON.stringify({ encoding: 'gzip-base64', payload: gzipSync(JSON.stringify(data), { level: 9 }).toString('base64') });
  }
  json = json.replaceAll('<', '\\u003c').replaceAll('&', '\\u0026');
  const text = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${xml(doc.id)} — Framespec 3D preview</title><style>
:root{color-scheme:light dark;--paper:#f4f3ee;--ink:#20383a;--edge:#c6d3ce;--card:#fff}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:14px/1.5 system-ui,sans-serif}
header,footer{padding:14px 22px}header{border-bottom:1px solid var(--edge)}h1{font-size:22px;line-height:1.25;margin:2px 0 6px;overflow-wrap:anywhere}
.eyebrow{font-size:11px;letter-spacing:.15em;text-transform:uppercase}p{margin:4px 0}.meta{opacity:.8;overflow-wrap:anywhere}
nav{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 22px}button,select{font:inherit;color:inherit;background:var(--card);border:1px solid var(--edge);border-radius:6px;padding:8px}
label{display:inline-flex;align-items:center;gap:5px;min-height:40px}input{width:18px;height:18px;accent-color:#39899b}button{cursor:pointer;min-width:42px;min-height:42px}
:focus-visible{outline:3px solid #ce963e;outline-offset:2px}#view{display:block;width:100%;height:56vh;min-height:300px;max-height:920px;touch-action:none;cursor:grab}
#view:active{cursor:grabbing}#status{min-height:24px}#legend{display:flex;flex-wrap:wrap;gap:8px 18px;margin:10px 0;max-height:140px;overflow:auto}
#legend span{display:inline-flex;align-items:center;gap:6px}#legend i{width:12px;height:12px;border:1px solid #60706c;border-radius:2px}
.notice{border-top:1px solid var(--edge);padding-top:12px;max-width:1000px}.help{font-size:12px;opacity:.8}
@media(prefers-color-scheme:dark){:root{--paper:#10161c;--ink:#e0e9e4;--edge:#374751;--card:#202d35}}
@media(max-width:480px){header,footer{padding:12px 14px}nav{padding:8px 14px;gap:6px}h1{font-size:20px}#view{height:50vh}}
${playbackStyle}${cage ? cageStyle : ''}</style></head><body>
<header><div class="eyebrow">Framespec / Geometry review</div><h1>${xml(doc.id)}</h1>
<p class="meta">Profile: ${xml(doc.profile ?? 'unspecified')} · Total score: ${info.total.toFixed(4)}${verdict}</p></header>
<nav aria-label="Preview controls"><button id="reset" type="button">Reset view</button>
<button id="zoom-in" type="button" aria-label="Zoom in">+</button><button id="zoom-out" type="button" aria-label="Zoom out">−</button>
<label><input id="frame" type="checkbox" checked>Frame</label><label><input id="panels" type="checkbox" checked>Panels</label>${cage ? cageControl : ''}${playbackToggles}
<label>Colour <select id="mode"><option value="type">Panel type</option><option value="problem">Problem</option><option value="dfm">DFM check</option></select></label></nav>
${playbackBar}
<main><canvas id="view" tabindex="0" aria-label="Rotatable 3D geometry. Arrow keys orbit, plus and minus zoom, zero resets, space plays build.">
Enable JavaScript and WebGL to rotate this geometry.</canvas></main><footer>
<p id="status" role="status">Loading geometry…</p><p class="help">Drag to orbit · Wheel or pinch to zoom · Arrow keys orbit · + / − zoom · 0 resets · Space play/pause</p>
<div id="legend" aria-label="Panel colour legend"></div>
<p class="notice">${xml(doc.notice)} ${xml(JOINT_STIFFNESS_REQUIREMENT)} ${xml(DEFLECTION_MARGIN)} <strong>Preliminary; not a strength check.</strong></p>
<noscript>Enable JavaScript to show the 3D preview.</noscript></footer>
<script id="preview-data" type="application/json">${json}</script>
<script>${cage ? cageWebgl : webgl}${cage ? cageRuntime : runtime}</script></body></html>\n`;
  if (Buffer.byteLength(text) > 8_000_000) throw new Error('export.preview: geometry exceeds the 8 MB preview budget after quantisation');
  return { name: 'preview.html', text };
}
