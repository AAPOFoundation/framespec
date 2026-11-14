// Independent reader for the documented preview-data payload. Never execute HTML.
import { gunzipSync } from 'node:zlib';
import { dist, memberGeom, panelCorners, profileSegments, surfaceDist } from './geom.mjs';
import { patchPoint } from './patch.mjs';
import { runCheck } from './api.mjs';
import { crownOf } from './skin.mjs';
import support from '../checks/design/panel-support.mjs';
import minimum from '../checks/design/panel-min-size.mjs';
import deviation from '../checks/design/panel-surface-deviation.mjs';
export function readPreview(html) {
  if (typeof html !== 'string') throw Error('preview.html is missing');
  const matches = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].filter(m => /\bid\s*=\s*(["'])preview-data\1/i.test(m[1]));
  if (matches.length !== 1 || !/\btype\s*=\s*(["'])application\/json\1/i.test(matches[0][1])) throw Error('one JSON preview-data block is required');
  let data = JSON.parse(matches[0][2]);
  if (data.encoding === 'gzip-base64') {
    if (typeof data.payload !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(data.payload)) throw Error('invalid compressed payload');
    data = JSON.parse(gunzipSync(Buffer.from(data.payload, 'base64'), { maxOutputLength: 128_000_000 }).toString('utf8'));
  }
  if (data.version !== 1 || !Array.isArray(data.members) || !Array.isArray(data.panels) || !['metres', 'delta'].includes(data.coordinate_encoding)) throw Error('unsupported preview schema');
  if (data.coordinate_encoding === 'delta' && !(Number.isFinite(data.quantum_m) && data.quantum_m > 0)) throw Error('invalid coordinate quantum');
  for (const item of [...data.members, ...data.panels]) {
    if (typeof item.id !== 'string' || !Array.isArray(item.points) || !item.points.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) throw Error('invalid preview geometry');
    if (data.coordinate_encoding === 'delta') {
      const sum = [0, 0, 0];
      item.points = item.points.map(p => p.map((x, axis) => { if (!Number.isSafeInteger(x)) throw Error('delta must be a safe integer'); sum[axis] += x; return sum[axis] * data.quantum_m; }));
    }
  }
  return data;
}
// HTML attributes, CSS resource constructs and executable scripts are inspected
// separately from inert JSON and user-visible names (which may contain URL text).
export function externalResources(html) {
  const findings = [], stripped = html.replace(/<script\b[^>]*type\s*=\s*(["'])application\/json\1[^>]*>[\s\S]*?<\/script\s*>/gi, '');
  if (/<(?:script|img|image|iframe|frame|embed|object|source|video|audio|input|link|use)\b[^>]*\b(?:src|srcset|href|xlink:href|data|poster)\s*=/i.test(stripped)) findings.push('resource attribute');
  if (/<(?:base|meta)\b[^>]*(?:href\s*=|http-equiv\s*=\s*["']?refresh)/i.test(stripped)) findings.push('redirect or base');
  const styles = [...stripped.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi), ...stripped.matchAll(/\bstyle\s*=\s*"([^"]*)"/gi), ...stripped.matchAll(/\bstyle\s*=\s*'([^']*)'/gi)].map(m => m[1]).join('\n');
  if (/@import\b|\b(?:url|image-set|-webkit-image-set)\s*\(/i.test(styles)) findings.push('CSS resource');
  const scripts = [...stripped.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi), ...stripped.matchAll(/\bon\w+\s*=\s*["']([^"']*)["']/gi)].map(m => m[1]).join('\n');
  if (/\b(?:fetch|import|importScripts)\s*\(|\b(?:XMLHttpRequest|WebSocket|EventSource|Worker|SharedWorker)\b|\bimport\s+(?:[^;]*?\s+from\s*)?["']/i.test(scripts)) findings.push('network or module loader');
  if (/\b(?:src|srcset|href)\s*=|\bsetAttribute\s*\(\s*["'](?:src|srcset|href)["']|\b(?:eval\s*\(|new\s+Function\b)/i.test(scripts)) findings.push('dynamic resource or executable loader');
  if (/\bDate\s*\(|\b(?:Date\s*\.|new\s+Date|Math\s*\.\s*random|randomUUID|randomBytes|getRandomValues|performance\s*\.\s*now)\b/.test(scripts)) findings.push('clock or randomness');
  if (/\b(?:sendBeacon|Function)\s*\(|\.\s*constructor\b|\b(?:window|globalThis|navigator|self)\s*\[|\b(?:location\s*\.\s*(?:assign|replace)|(?:window|globalThis)\s*\.\s*open)\s*\(/.test(scripts)) findings.push('network or dynamic-code route');
  if (/\bIntl\s*\.\s*DateTimeFormat\b/.test(scripts)) findings.push('implicit clock');
  if (/<a\b[^>]*\bping\s*=|\b(?:href|action)\s*=\s*["']?\s*javascript:/i.test(stripped)) findings.push('active link');
  return findings;
}
// A conservative static presentation policy. Known status/legend updates are
// allowed; body/header/notice text mutation, concealment CSS and dynamic style
// routes are refused. It does not execute drawing code or verify pixels.
export function presentationFindings(html) {
  const inert=html.replace(/<script\b[^>]*type\s*=\s*(["'])application\/json\1[^>]*>[\s\S]*?<\/script\s*>/gi,'');
  const styles=[...inert.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi),...inert.matchAll(/\bstyle\s*=\s*"([^"]*)"/gi),...inert.matchAll(/\bstyle\s*=\s*'([^']*)'/gi)].map(m=>m[1]).join('\n');
  const findings=[];
  if (/<[a-z][^>]*\s(?:hidden|inert)(?:\s|=|>)/i.test(inert)) findings.push('hidden element');
  if (/display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|(?:opacity|font-size)\s*:\s*(?:0(?:[.;\s}]|px|em)|0%)/i.test(styles)) findings.push('concealed text');
  if (/(?:^|[;{])\s*(?:clip(?:-path)?|text-indent|transform|filter|content-visibility)\s*:|(?:color|fill)\s*:\s*transparent|(?:left|top|height|width|line-height)\s*:\s*(?:-\d|0(?:px|em|%|[;}]))|margin[^:]*\s*:\s*-\d/i.test(styles)) findings.push('concealing layout');
  if(/(?:^|[;{])\s*(?:position\s*:\s*(?:absolute|fixed)|overflow(?:-[xy])?\s*:\s*(?:hidden|clip)|z-index\s*:\s*-|color\s*:\s*(?:rgba\([^)]*,\s*0(?:\.0*)?\s*\)|#[0-9a-f]{3}0(?:[;}\s])|#[0-9a-f]{6}00(?:[;}\s])))/i.test(styles))findings.push('potentially obscured text');
  let scripts=[...inert.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(m=>m[1]).join('\n');
  const bindings=[...scripts.matchAll(/\bstatus\s*=\s*([^;,\n]+)/g)];
  if(bindings.some(m=>!/^get\(\s*['"]status['"]\s*\)$/.test(m[1].trim()))||bindings.length>1)findings.push('status alias may target protected text');
  if(/\bdocument\s*\.\s*\w+\s*=|\.\s*(?:prototype|__proto__)\b/.test(scripts))findings.push('DOM dispatch rewrite');
  scripts=scripts.replace(/(?:\bstatus|document\.getElementById\(\s*['"]status['"]\s*\))\.textContent\s*=[^;]*;/g,'');
  scripts=scripts.replace(/swatch\.style\.background\s*=[^;]*;/g,'').replace(/get\(['"]legend['"]\)\.(?:append|replaceChildren)\([^;]*;/g,'').replace(/item\.append\([^;]*;/g,'');
  if (/\.\s*(?:textContent|innerText|innerHTML|outerHTML|className|hidden)\s*=|\.\s*(?:write|writeln|insertAdjacentHTML|insertAdjacentText|replaceChildren|replaceWith|remove|setAttribute|appendChild|append|prepend)\s*\(|\.\s*style\b|\b(?:sheet|styleSheets)\b/.test(scripts)) findings.push('script can rewrite or hide presentation');
  return findings;
}

export function previewGeometry(doc, data, tolerance) {
  let matched = 0, total = 0, worst = 0;
  const compare = (want, got, geometry) => {
    const counts = new Map(); for (const item of got) counts.set(item.id, (counts.get(item.id) ?? 0) + 1);
    const byId = new Map(got.map(x => [x.id, x])); total += Math.max(want.length, got.length);
    for (const item of want) {
      const actual = byId.get(item.id); if (!actual || counts.get(item.id) !== 1) continue;
      let error = Infinity; try { error = geometry(item, actual); } catch { /* unreadable geometry does not match */ }
      worst = Math.max(worst, error); if (error <= tolerance) matched++;
    }
  };
  const pairs = (a, b) => a.length === b.length && a.length > 0 ? Math.max(...a.map((p, i) => dist(p, b[i]))) : Infinity;
  const onSurface = p => {
    const c = panelCorners(p), s = doc.surface;
    if (s.kind === 'patch' || s.kind === 'formfind') {
      if (!Array.isArray(p.uv) || p.uv.length !== 4) return Infinity;
      const [u0, v0, u1, v1] = p.uv;
      return pairs(c, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(uv => patchPoint(s, ...uv)));
    }
    const segments = profileSegments(s); return Math.max(...c.map(point => surfaceDist(s, point, segments).dist));
  };
  compare(doc.frame?.members ?? [], data.members, (m, actual) => {
    const count = actual.points.length;
    if (count < 2 || m.shape === 'arc' && count < 3) return Infinity;
    return pairs(memberGeom(m, count - 1).line, actual.points);
  });
  compare(doc.panels?.items ?? [], data.panels, (p, actual) => {
    const points = actual.points, columns = actual.columns;
    if (p.disc) {
      if (columns !== 0 || points.length < 8) return Infinity;
      return Math.max(...points.map(v => Math.hypot(Math.hypot(v[0] - p.disc.centre[0], v[1] - p.disc.centre[1]) - p.disc.radius_m, v[2] - p.disc.centre[2])));
    }
    if (p.kind === 'double') return columns === p.grid[0].length ? Math.max(onSurface(p), pairs(p.grid.flat(), points)) : Infinity;
    if (columns === 0) return Math.max(onSurface(p), pairs(panelCorners(p), points));
    if (!Number.isInteger(columns) || columns < 2 || points.length % columns !== 0 || points.length < 2 * columns) return Infinity;
    const corners = [points[0], points[points.length - columns], points.at(-1), points[columns - 1]];
    return Math.max(onSurface(p), pairs(panelCorners(p), corners));
  });
  return { matched, elements: total, mismatched: total - matched, worst_m: Number.isFinite(worst) ? worst : null };
}
export async function previewProblems(doc, ctx) {
  if (doc.surface?.kind === 'formfind') doc = { ...doc, surface: { kind: 'patch', control: doc.surface.control } };
  const out = new Map(), cap = crownOf(doc, ctx.thresholds.frame).cap?.id;
  for (const panel of doc.panels?.items ?? []) {
    let bits = 0;
    for (const [check, field, bit] of [[support, 'unsupported', 1], [minimum, 'slivers', 2], [deviation, 'over', 4]]) {
      if (panel.id === cap && check !== minimum) continue;
      const r = await runCheck(check, { ...doc, panels: { ...doc.panels, items: [panel] } }, ctx);
      if (r.status === 'error' || r.status === 'ok' && typeof r.evidence[field] !== 'number') throw Error('judge cannot attribute panel problems');
      if (r.status === 'ok' && r.evidence[field] > 0) bits |= bit;
    }
    out.set(panel.id, bits);
  }
  return out;
}
export const volatilePreview = html => /\b(?:timestamp|generated_at|created_at|random_token)\b|\b\d{4}-\d\d-\d\d[T ][0-2]\d:\d\d|\bDate\s*\(|\b(?:Date\s*\.|new\s+Date|Math\s*\.\s*random|randomUUID|randomBytes|getRandomValues|performance\s*\.\s*now)\b/.test(html);
