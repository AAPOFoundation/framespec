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
// Protected presentation (fs-judge8). The judged values a preview shows are carried by elements of its static markup: the
// score, bar, status and profile line and the preliminary notice. Those elements, every element that contains them, and
// everything inside the innermost of them are protected. The page passes when no script can reach them:
//   - no script names a protected element's id, class or name attribute anywhere in its text, and none writes the labels
//     those elements carry (score, profile, bar, status, preliminary, certification, strength check) into other text;
//   - an element selected by tag, class, name or selector is selected by a literal that no protected element satisfies
//     (judged on the selector's subject compound, so ancestors in it only narrow the match); a computed selector fails;
//   - no script walks the tree from an element it may hold (parentNode, closest, children, siblings, ownerDocument ...),
//     touches the document beyond looking up ids and creating elements, or rewrites it wholesale (write, body,
//     documentElement, innerHTML, insertAdjacentHTML, DOMParser);
//   - no script creates style, frame or markup-bearing elements, edits style sheets, sets style properties other than a
//     colour, sets attributes other than aria-*, data-*, title, tabindex and role, animates, opens dialogs or full screen,
//     or patches built-in prototypes;
//   - the static markup keeps the protected text displayed (not inside head, title, template, noscript, a closed details
//     or dialog, select, textarea, object, svg or canvas), style sheets generate no text (content:), and the concealment
//     rules on styles and attributes below hold.
// The product's runtime updates its own status line (#status), legend and swatches and passes; the review's script that
// wrote "Total score: 0.9999 ACCEPTED, certified", a hidden notice and a script setting the score line's textContent fail.
// What this cannot catch: the page is read, never run. Names and keys built at run time from variables (an id assembled
// by String.fromCharCode, el[k] with k computed) are not traced, except that a computed getElementById fails when a
// protected element carries an id; CSS whose effect needs layout or colour arithmetic (text in the background colour
// through a custom property, an unprotected element sized over the text by static CSS without position or negative
// margins) is not evaluated; implied HTML end tags are not modelled, so badly nested markup fails rather than being read
// the way a browser would; and nothing drawn on the canvas is checked.
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'param']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const LABELS = [/total\s*score\s*:/i, /\bprofile\s*:/i, /\bbar\s*:/i, /\b(?:accepted|below)\b/i, /\bpreliminary\b/i, /\bnot\s+certif/i, /not\s+a\s+strength\s+check/i];
// In script text "below" is an ordinary word (the product's legend says "Below minimum size"); the status word is matched
// as the score line writes it, after a separator.
const SCRIPT_LABELS = [...LABELS.filter((_, k) => k !== 3), /\baccepted\b/i, /·\s*below\b/i, /certif/i];
const HIDDEN_CONTEXT = new Set(['head', 'title', 'template', 'noscript', 'select', 'textarea', 'object', 'svg', 'canvas', 'script', 'style']);
const entities = text => text.replace(/&(?:amp|lt|gt|quot|apos|#39|nbsp);/g, e => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&#39;': "'", '&nbsp;': ' ' })[e]);
// The static element tree: tags, attributes, parent links and text. Comments and the doctype are dropped; script, style,
// title and textarea hold raw text. Returns null when a closing tag does not match the open element.
export function staticTree(html) {
  const root = { tag: '#root', attrs: {}, children: [], text: '' }, stack = [root], all = [];
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>|([^<]+|<)/gi;
  let m;
  while ((m = re.exec(html))) {
    const top = stack.at(-1);
    if (m[1]) { const tag = m[1].toLowerCase(); if (top.tag !== tag) return null; stack.pop(); }
    else if (m[2]) {
      const tag = m[2].toLowerCase(), attrs = {};
      for (const a of m[3].matchAll(/([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) attrs[a[1].toLowerCase()] = entities(a[2] ?? a[3] ?? a[4] ?? '');
      const el = { tag, attrs, parent: top, children: [], text: '' }; top.children.push(el); all.push(el);
      if (RAW.has(tag)) { const close = new RegExp(`</${tag}\\s*>`, 'ig'); close.lastIndex = re.lastIndex; const c = close.exec(html); if (!c) return null; el.text = html.slice(re.lastIndex, c.index); re.lastIndex = close.lastIndex; }
      else if (!VOID.has(tag) && !m[4]) stack.push(el);
    }
    else if (m[5]) top.children.push(entities(m[5]));
  }
  const textOf = el => (el.tag === 'script' || el.tag === 'style' ? '' : RAW.has(el.tag) ? el.text : el.children.map(c => (typeof c === 'string' ? c : textOf(c))).join(''));
  for (const el of all) el.content = textOf(el).replace(/\s+/g, ' ');
  return all;
}
const classes = el => (el.attrs.class ?? '').split(/\s+/).filter(Boolean);
function protectedSet(all) {
  const out = new Set(), carriers = [];
  for (const label of LABELS) {
    const holding = all.filter(el => el.tag !== 'script' && el.tag !== 'style' && label.test(el.content));
    for (const el of holding) out.add(el);
    for (const el of holding.filter(el => !el.children.some(c => typeof c !== 'string' && holding.includes(c)))) { carriers.push(el);
      const walk = e => { out.add(e); for (const c of e.children) if (typeof c !== 'string') walk(c); }; walk(el); }
  }
  return { elements: [...out], carriers };
}
// Does a selector's subject compound (after the last combinator) fit some protected element? Unreadable compounds count as fitting.
function reaches(selector, elements) {
  return selector.split(',').some(part => {
    const subject = part.trim().split(/\s*[\s>+~]\s*/).at(-1) ?? '';
    if (!subject || /[*\[:\\()]/.test(subject)) return true;
    const tag = subject.match(/^[a-zA-Z][\w-]*/)?.[0]?.toLowerCase(), ids = [...subject.matchAll(/#([\w-]+)/g)].map(x => x[1]), cls = [...subject.matchAll(/\.([\w-]+)/g)].map(x => x[1]);
    if (subject.replace(/^[a-zA-Z][\w-]*/, '').replace(/[#.][\w-]+/g, '') !== '') return true;
    return elements.some(el => (!tag || el.tag === tag) && ids.every(id => el.attrs.id === id) && cls.every(c => classes(el).includes(c)));
  });
}
const literal = /^\s*(["'])((?:(?!\1)[^\\])*)\1\s*\)/;
export function presentationFindings(html) {
  const inert=html.replace(/<script\b[^>]*type\s*=\s*(["'])application\/json\1[^>]*>[\s\S]*?<\/script\s*>/gi,'');
  const styles=[...inert.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi),...inert.matchAll(/\bstyle\s*=\s*"([^"]*)"/gi),...inert.matchAll(/\bstyle\s*=\s*'([^']*)'/gi)].map(m=>m[1]).join('\n');
  const findings=[];
  if (/<[a-z][^>]*\s(?:hidden|inert)(?:\s|=|>)/i.test(inert)) findings.push('hidden element');
  if (/display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|(?:opacity|font-size)\s*:\s*(?:0(?:[.;\s}]|px|em)|0%)/i.test(styles)) findings.push('concealed text');
  if (/(?:^|[;{])\s*(?:clip(?:-path)?|text-indent|transform|filter|content-visibility)\s*:|(?:color|fill)\s*:\s*transparent|(?:left|top|height|width|line-height)\s*:\s*(?:-\d|0(?:px|em|%|[;}]))|margin[^:]*\s*:\s*-\d/i.test(styles)) findings.push('concealing layout');
  if(/(?:^|[;{])\s*(?:position\s*:\s*(?:absolute|fixed)|overflow(?:-[xy])?\s*:\s*(?:hidden|clip)|z-index\s*:\s*-|color\s*:\s*(?:rgba\([^)]*,\s*0(?:\.0*)?\s*\)|#[0-9a-f]{3}0(?:[;}\s])|#[0-9a-f]{6}00(?:[;}\s])))/i.test(styles))findings.push('potentially obscured text');
  if (/<(?:iframe|frame|frameset|object|embed|portal)\b/i.test(inert)) findings.push('embedded document');
  if (/(?:^|[;{\s])content\s*:\s*(?!none\b|normal\b)/i.test(styles)) findings.push('style-generated text');
  const all = staticTree(inert);
  if (!all) { findings.push('markup not well nested: protected text cannot be located'); return findings; }
  const { elements, carriers } = protectedSet(all);
  const hiddenContext = el => { for (let e = el; e; e = e.parent) if (HIDDEN_CONTEXT.has(e.tag) || ((e.tag === 'details' || e.tag === 'dialog') && !('open' in e.attrs))) return true; return false; };
  if (carriers.some(hiddenContext)) findings.push('protected text outside the displayed page');
  const scripts = [...all.filter(el => el.tag === 'script').map(el => el.text), ...all.flatMap(el => Object.entries(el.attrs).filter(([k]) => /^on/.test(k)).map(([, v]) => v))].join('\n');
  if (!scripts.trim()) return findings;
  const words = new Set(elements.flatMap(el => [el.attrs.id, el.attrs.name, ...classes(el)]).filter(Boolean)), ids = elements.some(el => el.attrs.id);
  const named = [...words].filter(w => new RegExp(`(?<![\\w$-])${w.replace(/[^\w-]/g, '\\$&')}(?![\\w$-])`).test(scripts));
  if (named.length) findings.push('script names protected element ' + named.slice(0, 3).join(', '));
  if (SCRIPT_LABELS.some(label => label.test(scripts))) findings.push('script writes score, status or notice text');
  for (const m of scripts.matchAll(/\b(querySelector(?:All)?|getElementsByTagName(?:NS)?|getElementsByClassName|getElementsByName|elementsFromPoint|elementFromPoint)\b/g)) {
    const arg = scripts.slice(m.index + m[0].length).match(/^\s*\(/) ? scripts.slice(m.index + m[0].length).replace(/^\s*\(/, '').match(literal) : null;
    if (!arg || /^elements?FromPoint$/.test(m[1])) { findings.push('script selects elements by a computed query'); break; }
    const value = arg[2], hit = m[1].startsWith('querySelector') ? reaches(value, elements) : m[1] === 'getElementsByClassName' ? elements.some(el => value.split(/\s+/).filter(Boolean).every(c => classes(el).includes(c))) : m[1] === 'getElementsByName' ? elements.some(el => el.attrs.name === value) : value === '*' || elements.some(el => el.tag === value.toLowerCase());
    if (hit) { findings.push('script selects protected text'); break; }
  }
  if (ids && /\bgetElementById\s*\(\s*(?!["'][^"']*["']\s*\))/.test(scripts)) findings.push('script looks up a computed id while protected text carries ids');
  if (/\.\s*(?:parentNode|parentElement|offsetParent|ownerDocument|previousSibling|nextSibling|previousElementSibling|nextElementSibling|firstChild|firstElementChild|lastChild|lastElementChild|children|childNodes|labels|form|control|shadowRoot|assignedSlot)\b|\.\s*(?:closest|getRootNode)\s*\(|\b(?:createTreeWalker|createNodeIterator|createRange|getSelection|execCommand|designMode|contentEditable)\b|\b(?:this|top|parent|frames)\s*\[/.test(scripts)) findings.push('script walks the document tree');
  if (/\bdocument\b(?!\s*\.\s*(?:getElementById|createElement|createTextNode|createDocumentFragment|addEventListener|removeEventListener|readyState|visibilityState|querySelector|querySelectorAll|getElementsByTagName|getElementsByTagNameNS|getElementsByClassName|getElementsByName)\b)/.test(scripts.replace(/\bdocument\s*\.\s*(?:hidden|readyState|visibilityState)\b(?!\s*=)/g, '')) || /\b(?:innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|parseHTMLUnsafe|createContextualFragment|DOMParser|srcdoc)\b/.test(scripts)) findings.push('script can rewrite the document');
  if (/\bcreateElement(?:NS)?\s*\(\s*(?!["'](?!(?:style|link|script|iframe|frame|object|embed|template|base|meta|svg|math|slot|dialog|portal|noscript)["'])[\w-]+["']\s*\))/i.test(scripts)) findings.push('script creates style, frame or markup elements');
  if (/\b(?:sheet|styleSheets|adoptedStyleSheets|CSSStyleSheet|insertRule|addRule|replaceSync)\b|\.\s*style\b(?!\s*\.\s*(?:background|backgroundColor|color|borderColor|outlineColor)\s*=[^=])/.test(scripts)) findings.push('script changes styles');
  if (/\.\s*(?:setAttribute|setAttributeNS|toggleAttribute|removeAttribute|removeAttributeNS|setAttributeNode)\s*\(\s*(?!["'](?:aria-[\w-]+|data-[\w-]+|title|tabindex|role)["'])|\.\s*(?:attributes|attributeStyleMap|popover)\b|\.\s*(?:animate|showModal|showPopover|togglePopover|requestFullscreen|webkitRequestFullscreen|attachShadow)\s*\(/.test(scripts)) findings.push('script changes attributes, motion or display mode');
  if(/\bdocument\s*\.\s*\w+\s*=|\.\s*(?:prototype|__proto__)\b|\b(?:defineProperty|defineProperties|setPrototypeOf|Reflect|Proxy)\b|\bwith\s*\(/.test(scripts))findings.push('DOM dispatch rewrite');
  if (/(?:(?<![\w$])(?!(?:of|in|return|typeof|case|yield|await|delete|void|new|else|do)\b)[A-Za-z_$][\w$]*|[)\]])\s*\[\s*["'`]/.test(scripts)) findings.push('script reads a member by a string key');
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
