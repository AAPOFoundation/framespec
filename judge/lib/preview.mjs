// Independent reader for the documented preview-data payload. Never execute HTML.
import { gunzipSync, inflateRawSync, inflateSync } from 'node:zlib';
import { dist, memberGeom, panelCorners, profileSegments, surfaceDist } from './geom.mjs';
import { patchPoint } from './patch.mjs';
import { runCheck } from './api.mjs';
import { crownOf } from './skin.mjs';
import support from '../checks/design/panel-support.mjs';
import minimum from '../checks/design/panel-min-size.mjs';
import deviation from '../checks/design/panel-surface-deviation.mjs';
import { adjacency, buildCage, cageInputs, meshOf, panelFace, vertexInfo } from './cage.mjs';
export function readPreview(html) {
  if (typeof html !== 'string') throw Error('preview.html is missing');
  // The data block is selected from the parsed tree by its own id and type attributes (fs-judge11, review s9 A01: a regular
  // expression matched `data-type` and `data-id` too).
  const all = staticTree(html); if (!all) throw Error('preview markup cannot be read as a browser reads it');
  const matches = all.filter(el => el.tag === 'script' && el.attrs.id === 'preview-data');
  if (matches.length !== 1 || !isData(matches[0])) throw Error('one JSON preview-data block is required');
  let data = JSON.parse(matches[0].text);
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
// separately from inert JSON and user-visible names (which may contain URL text). Every element, attribute, style and
// script is read from the parsed tree (fs-judge11, review s9 A25 to A29: a regular expression stopped at a quoted ">" and
// never read <link>, `background` or SVG `href`); markup the tree cannot read fails.
// A script is a data block, never run, only when its own `type` attribute is application/json (HTML: a type that is not a
// JavaScript MIME type, "module" or empty makes a data block; this reader admits only the one the product writes).
export const isData = el => el.tag === 'script' && typeof el.attrs.type === 'string' && el.attrs.type.trim().toLowerCase() === 'application/json';
// The page with its data blocks cut out at their parsed source ranges, or null when the markup cannot be read.
export function stripData(html) {
  const all = staticTree(html); if (!all) return null;
  let out = '', at = 0; for (const el of all) if (isData(el)) { out += html.slice(at, el.start); at = el.end; }
  return out + html.slice(at);
}
const RESOURCE_TAGS = new Set(['script', 'img', 'image', 'iframe', 'frame', 'embed', 'object', 'source', 'video', 'audio', 'input', 'link', 'use', 'track', 'feimage', 'applet', 'portal']);
const LOADING_ATTRS = /^(?:background|lowsrc|dynsrc|codebase|archive|manifest|srcdoc|imagesrcset|longdesc|profile)$/;
// An href to a fragment of the same page ("#id", as SVG <use> takes) loads nothing; every other href on these elements does.
const scriptUrl = v => /^javascript:/i.test(v.replace(/[\u0000-\u0020\u007f-\u00a0]+/g, ''));
export function externalResources(html) {
  const findings = [], all = staticTree(html);
  if (!all) return ['markup cannot be read'];
  const live = all.filter(el => !isData(el)), foreign = el => { for (let e = el; e && e.tag !== '#root'; e = e.parent) if (e.tag === 'svg' || e.tag === 'math') return true; return false; };
  if (live.some(el => el.tag === 'link' || Object.keys(el.attrs).some(k => LOADING_ATTRS.test(k)) || (RESOURCE_TAGS.has(el.tag) && Object.entries(el.attrs).some(([k, v]) => /^(?:src|srcset|data|poster)$/.test(k) || (/^(?:href|xlink:href)$/.test(k) && !v.trim().startsWith('#'))))
    || (foreign(el) && Object.entries(el.attrs).some(([k, v]) => /^(?:href|xlink:href)$/.test(k) && !v.trim().startsWith('#'))))) findings.push('resource attribute');
  if (live.some(el => (el.tag === 'base' && 'href' in el.attrs) || (el.tag === 'meta' && (el.attrs['http-equiv'] ?? '').trim().toLowerCase() === 'refresh'))) findings.push('redirect or base');
  // Style sheets and style attributes, read after CSS escapes and comments are resolved (fs-judge10).
  const styles = cssClean([...live.filter(el => el.tag === 'style').map(el => el.text), ...live.filter(el => 'style' in el.attrs).map(el => el.attrs.style)].join('\n'));
  if (/@import\b|\b(?:url|image-set|-webkit-image-set)\s*\(/i.test(styles)) findings.push('CSS resource');
  const scripts = [...live.filter(el => el.tag === 'script').map(el => el.text), ...live.flatMap(el => Object.entries(el.attrs).filter(([k]) => /^on/.test(k)).map(([, v]) => v))].join('\n');
  if (/\b(?:fetch|import|importScripts)\s*\(|\b(?:XMLHttpRequest|WebSocket|EventSource|Worker|SharedWorker)\b|\bimport\s+(?:[^;]*?\s+from\s*)?["']/i.test(scripts)) findings.push('network or module loader');
  if (/\b(?:src|srcset|href)\s*=|\bsetAttribute\s*\(\s*["'](?:src|srcset|href)["']|\b(?:eval\s*\(|new\s+Function\b)/i.test(scripts)) findings.push('dynamic resource or executable loader');
  if (/\bDate\s*\(|\b(?:Date\s*\.|new\s+Date|Math\s*\.\s*random|randomUUID|randomBytes|getRandomValues|performance\s*\.\s*now)\b/.test(scripts)) findings.push('clock or randomness');
  if (/\b(?:sendBeacon|Function)\s*\(|\.\s*constructor\b|\b(?:window|globalThis|navigator|self)\s*\[|\b(?:location\s*\.\s*(?:assign|replace)|(?:window|globalThis)\s*\.\s*open)\s*\(/.test(scripts)) findings.push('network or dynamic-code route');
  if (/\bIntl\s*\.\s*DateTimeFormat\b/.test(scripts)) findings.push('implicit clock');
  if (live.some(el => 'ping' in el.attrs || Object.entries(el.attrs).some(([k, v]) => /^(?:href|xlink:href|action|formaction)$/.test(k) && scriptUrl(v)))) findings.push('active link');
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
//     patches built-in prototypes, or runs code built from text (eval, Function, import(), a string passed to setTimeout
//     or setInterval, a javascript: URL);
//   - the static markup keeps the protected text displayed (not inside head, title, template, noscript, a closed details
//     or dialog, select, textarea, object, svg, canvas or the other elements whose content a browser does not show), and
//     the style and attribute rules below hold.
// The product's runtime updates its own status line (#status), legend and swatches and passes; the review's script that
// wrote "Total score: 0.9999 ACCEPTED, certified", a hidden notice and a script setting the score line's textContent fail.
//
// Read as a browser reads it (fs-judge10, review s8 finding 1). The markup is tokenised by the HTML rules that decide what
// is shown: a quoted attribute may contain ">" and is never text; comments end at "-->", "--!>" or at once for "<!-->" and
// "<!--->", and an unterminated one runs to the end; "<!...>", "<?...>" and "</ ...>" are bogus comments; raw-text elements
// (script, style, title, textarea, noscript, iframe, noembed, noframes, xmp) end at their own end tag whatever lies between;
// the first of two same-named attributes wins; "<tag/>" opens a non-void element; numeric and the common named character
// references are decoded. A "<" before a letter that does not form a tag makes the markup unreadable, which fails. Text is
// then read twice (previewText): the shown text, from text nodes outside the hidden contexts, which is where preview-score
// reads the judged line and the notice; and every text the page could put in front of a reader in any form (text nodes
// anywhere, comments, raw text, and attribute values such as title, alt, value and placeholder), in which preview-score
// requires exactly one score line and, for a design below the bar, no "Accepted". Both are compared after NFKC
// normalisation, with zero-width and bidirectional controls removed and Cyrillic and Greek look-alikes mapped to Latin, so a
// false line in look-alike letters still counts as a second score line.
// Style sheets and style attributes (quoted or not) are read after the CSS rules (comments removed, escapes resolved) and
// judged by an allowlist of properties a preview needs rather than a list of spellings to refuse:
//   - anywhere: colours, backgrounds, borders, spacing and sizes that are not negative, opacity of at least 0.5, display
//     other than none, visibility visible, position static or relative, overflow visible (auto or scroll only where no
//     protected text can be), text colour that is not transparent or below half opacity, generated content none, and only
//     the @media, @supports, @layer and @container at-rules; any other property (transform, translate, scale, rotate, zoom,
//     filter, mask, clip, text-indent, the inset properties, z-index, animation, unicode-bidi ...) fails;
//   - on a rule that can reach protected text or an element holding it (its selector's subject compound fits one, or
//     cannot be read): font sizes of at least 9 px (7 pt, 1 em, 1 rem or 100 %, so nesting cannot shrink it), line
//     heights of at least 0.8, generic font families only, no height, a width of at least 200 px (50 %, 15 em), overflow
//     visible, no grid placement, and a text colour whose contrast with every background on such a rule is at least 3 : 1,
//     with custom properties resolved for the light and the dark scheme;
//   - the attributes hidden, inert and popover fail anywhere, as do bdo, dir other than ltr on protected text, marquee, plaintext,
//     listing and a declarative shadow root (template shadowrootmode), which hides its host's own children.
// What a static reader still cannot catch: the page is read, never run. Names and keys built at run time from variables
// (an id assembled by String.fromCharCode, el[k] with k computed) are not traced, except that a computed getElementById
// fails when a protected element carries an id. Layout is not computed: in-flow boxes that overlap without positioning,
// negative margins or transforms (a flex item shrunk below its text by an unprotected sibling's sizing, say) and text
// pushed out of a scrolling unprotected container are not measured. Fonts are not loaded, so a generic family that a
// browser maps to a symbol font is not seen. Colour arithmetic covers literal hex, rgb() and hsl() colours and custom
// properties resolved to their last definition in each scheme, read as if every definition were on the root; a colour the judge cannot
// parse (a named colour other than black and white, color-mix(), lab()) on protected text fails rather than being judged,
// and the opacity of an ancestor is not composed into the contrast. Implied HTML end tags are not modelled, so badly
// nested markup fails instead of being read the way a browser would; look-alike letters outside the Cyrillic and Greek
// blocks are not mapped; and nothing drawn on the canvas is checked.
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'param', 'keygen']);
const RAW = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'iframe', 'noembed', 'noframes', 'xmp']);
const LABELS = [/total\s*score\s*:/i, /\bprofile\s*:/i, /\bbar\s*:/i, /\b(?:accepted|below)\b/i, /\bpreliminary\b/i, /\bnot\s+certif/i, /not\s+a\s+strength\s+check/i];
// In script text "below" is an ordinary word (the product's legend says "Below minimum size"); the status word is matched
// as the score line writes it, after a separator.
const SCRIPT_LABELS = [...LABELS.filter((_, k) => k !== 3), /\baccepted\b/i, /·\s*below\b/i, /certif/i];
const HIDDEN_CONTEXT = new Set(['head', 'title', 'template', 'noscript', 'select', 'datalist', 'option', 'optgroup', 'textarea', 'object', 'svg', 'math', 'canvas', 'script', 'style', 'iframe', 'noembed', 'noframes', 'video', 'audio', 'meter', 'progress', 'rp', 'xmp', 'marquee', 'frameset']);
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', middot: '\u00b7', mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', minus: '\u2212', times: '\u00d7', shy: '\u00ad' };
const codePoint = n => (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '\ufffd');
const entities = text => text.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z]+));?/g, (e, d, h, n) => (d || h ? codePoint(parseInt(d ?? h, d ? 10 : 16)) : NAMED[n.toLowerCase()] ?? e));
// The static element tree: tags, attributes, parent links and text. Comments and the doctype are dropped (comments are
// kept on the root's `comments` for previewText); raw-text elements hold their text. Returns null when a closing tag does
// not match the open element, a raw-text element is not closed, or a "<" before a letter forms no tag.
export function staticTree(html) {
  const root = { tag: '#root', attrs: {}, children: [], text: '', comments: [] }, stack = [root], all = [];
  const re = /<!--(?:-?>|[\s\S]*?--!?>|[\s\S]*$)|<!(?!--)[^>]*(?:>|$)|<\?[^>]*(?:>|$)|<\/(?![a-zA-Z])[^>]*(?:>|$)|<\/([a-zA-Z][^\s\/>]*)[^>]*>|<([a-zA-Z][^\s\/>]*)((?:(?:[\s\/]+|(?<=["']))[^\s"'>\/=][^\s"'>\/=]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)[\s\/]*>|(<(?=[a-zA-Z]))|([^<]+|<)/g;
  let m;
  while ((m = re.exec(html))) {
    const top = stack.at(-1);
    if (m[1]) { const tag = m[1].toLowerCase(); if (top.tag !== tag) return null; stack.pop(); }
    else if (m[2]) {
      const tag = m[2].toLowerCase(), attrs = {};
      for (const a of m[3].matchAll(/([^\s"'>\/=][^\s"'>\/=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) { const name = a[1].toLowerCase(); if (!(name in attrs)) attrs[name] = entities(a[2] ?? a[3] ?? a[4] ?? ''); }
      const el = { tag, attrs, parent: top, children: [], text: '', start: m.index, end: re.lastIndex }; top.children.push(el); all.push(el);
      // In SVG and MathML a start tag closed by "/>" is a whole element (HTML foreign content; fs-judge11, review s9: an
      // inline icon's <path .../> made honest markup unreadable). In HTML "/>" is ignored and the element stays open. A
      // script or style inside SVG is still read to its end tag, as before, so its text stays inspected.
      const foreign = tag === 'svg' || tag === 'math' || stack.some(e => e.tag === 'svg' || e.tag === 'math'), whole = foreign && /\/\s*>$/.test(m[0]);
      if (whole) {}
      else if (RAW.has(tag)) { const close = new RegExp(`</${tag}(?=[\\s/>])[^>]*>`, 'ig'); close.lastIndex = re.lastIndex; const c = close.exec(html); if (!c) return null; el.text = html.slice(re.lastIndex, c.index); re.lastIndex = close.lastIndex; el.end = re.lastIndex; }
      else if (!VOID.has(tag)) stack.push(el);
    }
    else if (m[4]) return null;
    else if (m[5]) top.children.push(entities(m[5]));
    else if (!/^<!doctype\b/i.test(m[0])) root.comments.push(m[0]);   // comments and bogus comments
  }
  const textOf = el => (el.tag === 'script' || el.tag === 'style' ? '' : RAW.has(el.tag) ? (el.tag === 'textarea' || el.tag === 'title' ? entities(el.text) : el.text) : el.children.map(c => (typeof c === 'string' ? c : ' ' + textOf(c) + ' ')).join(''));
  for (const el of all) el.content = textOf(el).replace(/\s+/g, ' ');
  all.root = root;
  return all;
}
// Text as a reader compares it: NFKC, zero-width and bidirectional controls removed, Cyrillic and Greek look-alikes mapped.
const LOOKALIKE = Object.fromEntries([...'\u0410A\u0412B\u0415E\u0405S\u0406I\u0408J\u041aK\u041cM\u041dH\u041eO\u0420P\u0421C\u0422T\u0425X\u0423Y\u0430a\u0435e\u043eo\u0440p\u0441c\u0443y\u0445x\u0456i\u0458j\u0455s\u0501d\u04cfl\u0251a\u0391A\u0392B\u0395E\u0396Z\u0397H\u0399I\u039aK\u039cM\u039dN\u039fO\u03a1P\u03a4T\u03a5Y\u03a7X\u03bfo\u03b9i\u03bdv\u03bak\u03c1p\u03c4t\u03c5u'.match(/../g)].map(([a, b]) => [a, b]));
export const readable = text => text.normalize('NFKC').replace(/[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]/g, '').replace(/[\u0250-\u02af\u0370-\u052f]/g, c => LOOKALIKE[c] ?? c).replace(/\s+/g, ' ').trim();
const hiddenContext = el => { for (let e = el; e && e.tag !== '#root'; e = e.parent) if (HIDDEN_CONTEXT.has(e.tag) || ((e.tag === 'details' || e.tag === 'dialog') && !('open' in e.attrs)) || 'hidden' in e.attrs || 'popover' in e.attrs) return true; return false; };
// Attributes whose values a browser never shows as text; every other value counts as text a reader might see.
const UNSHOWN_ATTRIBUTE = /^(?:class|id|style|on\w+|src|srcset|href|rel|type|name|for|lang|dir|role|tabindex|width|height|charset|http-equiv|media|nonce|integrity|crossorigin|loading|decoding|target|method|action|enctype|autocomplete|data-[\w-]+|aria-(?!label$)[\w-]+)$/;
// { shown, all }: the readable shown text and every readable text of the page (see above), or null when the markup is unreadable.
export function previewText(html) {
  const inert = stripData(html), all = inert === null ? null : staticTree(inert);
  if (!all) return null;
  const shown = [], every = [...all.root.comments];
  const walk = (el, hidden) => { for (const c of el.children) {
    if (typeof c === 'string') { every.push(c); if (!hidden) shown.push(c); continue; }
    for (const [k, v] of Object.entries(c.attrs)) if (!UNSHOWN_ATTRIBUTE.test(k)) every.push(v);
    if (c.tag !== 'script' && c.tag !== 'style') { if (RAW.has(c.tag)) every.push(c.content); else { shown.push(' '); walk(c, hidden || hiddenContext(c)); shown.push(' '); } }
  } };
  walk(all.root, false);
  return { shown: readable(shown.join('')), all: readable(every.join(' ')) };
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
    if ((tag === 'html' || tag === 'body') && subject === tag) return true;   // a browser supplies both when the markup omits them
    return elements.some(el => (!tag || el.tag === tag) && ids.every(id => el.attrs.id === id) && cls.every(c => classes(el).includes(c)));
  });
}
const literal = /^\s*(["'])((?:(?!\1)[^\\])*)\1\s*\)/;
// CSS as a browser reads it: comments removed (each is a token break) and escapes resolved.
export const cssClean = css => css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, ' ').replace(/\\(?:([0-9a-fA-F]{1,6})[ \t\n\r\f]?|(\r\n|[\n\r\f])|([\s\S]))/g, (_, hex, nl, ch) => (hex ? codePoint(parseInt(hex, 16)) : nl ? '' : ch));
// Declarations of a style sheet: { selector, media: [at-rule preludes], prop, value }, and the names of at-rules it uses
// other than @media, @supports, @layer and @container (whose blocks are read). A rule nested in a rule has selector '*'.
export function cssDeclarations(css) {
  const text = cssClean(css), decls = [], atRules = []; let i = 0;
  const prelude = () => { let s = '', depth = 0;
    while (i < text.length) { const c = text[i];
      if (c === '"' || c === "'") { let j = i + 1; while (j < text.length && text[j] !== c && text[j] !== '\n') j++; s += text.slice(i, j + 1); i = j + 1; continue; }
      if (c === '(') depth++; else if (c === ')') depth--;
      if (depth <= 0 && (c === '{' || c === ';' || c === '}')) break; s += c; i++; }
    return s.trim(); };
  const skip = () => { let depth = 1; while (i < text.length && depth) { if (text[i] === '{') depth++; else if (text[i] === '}') depth--; i++; } };
  const declare = (p, selector, media) => { const k = p.indexOf(':'); if (k < 0) return; const name = p.slice(0, k).trim(); decls.push({ selector, media, prop: name.startsWith('--') ? name : name.toLowerCase(), value: p.slice(k + 1).trim() }); };
  const block = (selector, media, nested) => {   // selector null: rules (top level, @media ...); else declarations of that rule
    while (i < text.length) {
      const p = prelude(), c = text[i];
      if (c === '{') { i++;
        if (p.startsWith('@')) { const name = p.slice(1).match(/^[\w-]*/)[0].toLowerCase(); if (['media', 'supports', 'layer', 'container'].includes(name)) block(selector, [...media, p], true); else { atRules.push(name); skip(); } }
        else block(selector === null ? p : '*', media, true);
      } else {
        if (p.startsWith('@')) { const name = p.slice(1).match(/^[\w-]*/)[0].toLowerCase(); if (name !== 'layer') atRules.push(name); }
        else if (p && selector !== null) declare(p, selector, media);
        i++; if (c === '}' && nested) return;
      }
    }
  };
  block(null, [], false);
  return { decls, atRules };
}
const GLOBAL = /^(?:inherit|initial|unset|revert|revert-layer)$/;
const FREE = new Set(['box-sizing', 'cursor', 'touch-action', 'user-select', '-webkit-user-select', 'pointer-events', 'text-transform', 'text-align', 'text-align-last', 'overflow-wrap', 'word-wrap', 'word-break', 'hyphens', 'white-space', 'text-wrap', 'text-wrap-mode', 'text-wrap-style', 'tab-size', 'font-weight', 'font-style', 'font-stretch', 'font-variant', 'font-variant-numeric', 'font-variant-caps', 'font-variant-ligatures', 'font-kerning', 'font-optical-sizing', 'font-synthesis', 'text-rendering', '-webkit-font-smoothing', 'align-items', 'align-self', 'align-content', 'justify-content', 'justify-items', 'justify-self', 'place-items', 'place-content', 'place-self', 'flex-wrap', 'flex-direction', 'flex-flow', 'outline-style', 'border-style', 'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style', 'border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius', 'border-collapse', 'table-layout', 'caption-side', 'empty-cells', 'list-style', 'list-style-type', 'list-style-position', 'text-decoration', 'text-decoration-line', 'text-decoration-style', 'text-decoration-thickness', 'text-underline-offset', 'text-underline-position', 'image-rendering', 'scroll-behavior', 'overscroll-behavior', 'appearance', '-webkit-appearance', 'color-scheme', 'print-color-adjust', 'object-fit']);
// Properties a rule that can reach protected text may set (with the value tests below); FREE ones it may not are layout.
const NEAR = new Set(['box-sizing', 'cursor', 'user-select', '-webkit-user-select', 'text-transform', 'text-align', 'overflow-wrap', 'word-wrap', 'word-break', 'hyphens', 'white-space', 'text-wrap', 'font-weight', 'font-style', 'font-variant-numeric', 'font-kerning', 'text-rendering', '-webkit-font-smoothing', 'align-items', 'justify-content', 'flex-wrap', 'flex-direction', 'outline-style', 'border-style', 'border-radius', 'list-style', 'list-style-type', 'list-style-position', 'text-decoration', 'text-decoration-line', 'text-decoration-style', 'color-scheme']);
const SIDE = '(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?';
const SPACING = new RegExp(`^(?:(?:margin|padding)${SIDE}|gap|row-gap|column-gap|outline-width|outline-offset|border-spacing|letter-spacing|word-spacing|min-width|min-height|min-inline-size|min-block-size|border${SIDE}-width|flex|flex-grow|flex-shrink|flex-basis|order)$`);
const BORDER = new RegExp(`^(?:border${SIDE}|outline)$`);
const SIZE = /^(?:width|height|max-width|max-height|inline-size|block-size|max-inline-size|max-block-size)$/;
const COLOUR = new RegExp(`^(?:color|background|background-color|accent-color|caret-color|outline-color|text-decoration-color|border${SIDE}-color)$`);
const GENERIC = /^(?:serif|sans-serif|monospace|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|cursive|inherit)$/;
const numbers = v => [...v.matchAll(/(?<![\w.#-])([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)/gi)].map(m => ({ n: Number(m[1]), unit: m[2].toLowerCase() }));
const functions = v => [...v.matchAll(/([a-z-]+)\s*\(/gi)].map(m => m[1].toLowerCase());
const NAMED_COLOUR = { black: [0, 0, 0, 1], white: [255, 255, 255, 1], transparent: [0, 0, 0, 0] };
// [r, g, b, a] of a literal colour (hex, rgb(), hsl(), black, white, transparent), or null.
export function parseColour(text) {
  const v = text.trim().toLowerCase(); if (NAMED_COLOUR[v]) return NAMED_COLOUR[v];
  const hex = v.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/)?.[1];
  if (hex) { const h = hex.length <= 4 ? [...hex].map(c => c + c) : hex.match(/../g); return [...h.slice(0, 3).map(x => parseInt(x, 16)), h[3] ? parseInt(h[3], 16) / 255 : 1]; }
  const f = v.match(/^(rgba?|hsla?)\(\s*([^)]*)\)$/); if (!f) return null;
  const parts = f[2].split(/\s*[,/]\s*|\s+/).filter(Boolean), num = (s, scale) => (s.endsWith('%') ? parseFloat(s) / 100 * scale : parseFloat(s));
  if (parts.length < 3 || parts.length > 4) return null;
  const alpha = parts[3] === undefined ? 1 : num(parts[3], 1);
  if (f[1].startsWith('rgb')) { const rgb = parts.slice(0, 3).map(s => num(s, 255)); return [...rgb, alpha].every(Number.isFinite) ? [...rgb, alpha] : null; }
  const h = (parseFloat(parts[0]) % 360 + 360) % 360, s = num(parts[1], 1), l = num(parts[2], 1), k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), c = n => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)));
  const out = [c(0), c(8), c(4), alpha]; return out.every(Number.isFinite) ? out : null;
}
const luminance = ([r, g, b]) => [r, g, b].map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const schemeOf = media => (media.some(m => /prefers-color-scheme\s*:\s*dark/i.test(m)) ? 'dark' : media.some(m => /prefers-color-scheme\s*:\s*light/i.test(m)) ? 'light' : 'any');
// The value of a colour declaration in the light or the dark scheme, a custom property resolved to its last definition
// that applies in that scheme (as if every definition were on the root). Null is a colour that cannot be resolved.
function colourValues(value, vars, scheme) {
  const v = value.replace(/!\s*important\s*$/i, '').trim(), ref = v.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)$/);
  if (!ref) return [v];
  const last = vars.filter(d => d.prop === ref[1] && (d.scheme === 'any' || d.scheme === scheme)).at(-1);   // the cascade's winner on one selector
  if (!last) return ref[2] ? [ref[2].trim()] : [null];
  return [last.value.includes('var(') ? null : last.value.replace(/!\s*important\s*$/i, '').trim()];
}
// The first finding for one declaration, or ''. near: the rule can reach protected text or an element that holds it.
function styleFinding({ prop, value }, near, vars) {
  if (prop.startsWith('--')) return '';
  const v = value.replace(/!\s*important\s*$/i, '').trim(), low = v.toLowerCase(), fns = functions(low), nums = numbers(low), negative = nums.some(x => x.n < 0);
  if (GLOBAL.test(low)) return '';
  if (/(?:^|[^\w-])(?:url|image-set|-webkit-image-set|element|-moz-element|attr|env|paint)\s*\(/i.test(low)) return `style resource in ${prop}`;
  if (COLOUR.test(prop) || BORDER.test(prop)) {
    if (fns.some(f => !['var', 'rgb', 'rgba', 'hsl', 'hsla'].includes(f))) return `colour function in ${prop}`;
    if (BORDER.test(prop)) return negative ? `negative ${prop}` : '';
    if (prop !== 'color') return '';
    for (const scheme of ['light', 'dark']) for (const c of colourValues(v, vars, scheme)) {
      if (c === null || /^(?:currentcolor|inherit)$/i.test(c)) continue; const rgba = parseColour(c);
      if (rgba ? rgba[3] < 0.5 : near) return 'text colour transparent or not readable';
    }
    return '';
  }
  if (fns.length) return `style function in ${prop}`;
  if (negative) return `negative ${prop}`;
  if (near && !NEAR.has(prop) && !['font', 'font-size', 'font-family', 'line-height', 'opacity', 'display', 'visibility', 'position', 'content', 'overflow', 'overflow-x', 'overflow-y', 'max-width', 'width', 'min-height', 'vertical-align'].includes(prop) && !/^(?:margin|padding|border)/.test(prop) && !/^(?:gap|row-gap|column-gap|letter-spacing|word-spacing|outline|outline-width|outline-offset)$/.test(prop)) return `${prop} on protected text`;
  const size = s => {
    if (/^(?:xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large|larger|math)$/.test(s)) return true;
    if (s === 'smaller') return !near;
    const x = numbers(s)[0]; if (!x || numbers(s).length !== 1) return false;
    const min = near ? { px: 9, pt: 7, em: 1, rem: 1, '%': 100 } : { px: 9, pt: 7, em: 0.6, rem: 0.6, '%': 60 };
    return x.unit in min && x.n >= min[x.unit];
  };
  const lineHeight = s => s === 'normal' || (numbers(s).length === 1 && (({ '': 0.8, em: 0.8, '%': 80, px: 9, rem: 0.8 })[numbers(s)[0].unit] ?? Infinity) <= numbers(s)[0].n);
  switch (prop) {
    case 'font-size': return size(low) ? '' : 'font size too small or unreadable';
    case 'line-height': return lineHeight(low) ? '' : 'line height too small';
    case 'font-family': return !near || low.split(',').every(f => GENERIC.test(f.trim())) ? '' : 'font family on protected text is not generic';
    case 'font': {
      if (/^(?:caption|icon|menu|message-box|small-caption|status-bar)$/.test(low)) return near ? 'system font keyword on protected text' : '';
      // The size is the first token with a unit, a unitless 0 or a size keyword (a bare number before it is a weight).
      const m = low.match(/(?:^|\s)((?:\d*\.?\d+(?:e[+-]?\d+)?(?:[a-z]+|%)|0|xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large|smaller|larger|math))(?:\s*\/\s*([\d.]+[a-z%]*|normal))?\s+(.+)$/);
      if (!m || !size(m[1])) return 'font size too small or unreadable';
      if (m[2] && !lineHeight(m[2])) return 'line height too small';
      return !near || m[3].split(',').every(f => GENERIC.test(f.trim())) ? '' : 'font family on protected text is not generic';
    }
    case 'opacity': { const x = nums[0]; return nums.length === 1 && low === `${low.match(/^[\d.e+-]+%?$/)?.[0]}` && (x.unit === '%' ? x.n >= 50 : x.unit === '' && x.n >= 0.5) ? '' : 'opacity below 0.5'; }
    case 'display': return /^(?:block|inline|inline-block|flex|inline-flex|flow-root|list-item|contents)$/.test(low) || (!near && /^(?:grid|inline-grid|table|inline-table|table-row|table-cell)$/.test(low)) ? '' : `display ${low}`;
    case 'visibility': return low === 'visible' ? '' : `visibility ${low}`;
    case 'position': return /^(?:static|relative)$/.test(low) ? '' : `position ${low}`;
    case 'content': return /^(?:none|normal)$/.test(low) ? '' : 'style-generated text';
    case 'vertical-align': return /^(?:baseline|middle|top|bottom|text-top|text-bottom|sub|super)$/.test(low) ? '' : 'vertical-align by length';
    case 'overflow': case 'overflow-x': case 'overflow-y': return low.split(/\s+/).every(x => x === 'visible' || (!near && (x === 'auto' || x === 'scroll'))) ? '' : `overflow ${low}${near ? ' on protected text' : ''}`;
  }
  if (SIZE.test(prop)) {
    if (!near) return '';
    if (!/width|inline-size/.test(prop)) return `${prop} on protected text`;
    const x = nums[0]; return low === 'auto' || low === 'none' || (nums.length === 1 && x.n >= ({ px: 200, '%': 50, em: 15, rem: 15, ch: 30, vw: 50 })[x.unit]) ? '' : `${prop} narrows protected text`;
  }
  if (SPACING.test(prop) || BORDER.test(prop) || FREE.has(prop)) return '';
  return `style property ${prop}`;
}
// Style findings for the whole page: every <style> sheet and every style attribute (quoted or not), read as CSS.
function styleFindings(all, elements) {
  const sheets = all.filter(el => el.tag === 'style').map(el => cssDeclarations(el.text)), out = new Set();
  const inline = all.filter(el => 'style' in el.attrs).map(el => ({ el, decls: cssDeclarations(`x{${el.attrs.style}}`).decls }));
  const decls = [...sheets.flatMap(s => s.decls), ...inline.flatMap(x => x.decls.map(d => ({ ...d, element: x.el })))];
  for (const s of sheets) for (const name of s.atRules) out.add(`style at-rule @${name}`);
  const vars = decls.filter(d => d.prop.startsWith('--')).map(d => ({ prop: d.prop, value: d.value, scheme: schemeOf(d.media) }));
  const holds = new Set(elements), nearOf = d => (d.element ? holds.has(d.element) : reaches(d.selector, elements));
  const texts = [], grounds = [];
  for (const d of decls) {
    const near = nearOf(d), f = styleFinding(d, near, vars); if (f) out.add(f);
    if (near && (d.prop === 'color' || d.prop === 'background' || d.prop === 'background-color')) (d.prop === 'color' ? texts : grounds).push({ ...d, scheme: schemeOf(d.media) });
  }
  // Contrast between every text colour and every background that may apply to protected text, per colour scheme.
  for (const scheme of ['light', 'dark']) for (const t of texts.filter(x => x.scheme === 'any' || x.scheme === scheme)) for (const g of grounds.filter(x => x.scheme === 'any' || x.scheme === scheme)) {
    const ground = g.prop === 'background' ? g.value.replace(/!\s*important\s*$/i, '').trim().split(/\s+(?![^(]*\))/).find(x => /^(?:#|rgb|hsl|var\(|black$|white$|transparent$)/i.test(x)) : g.value;
    if (!ground) { if (!/^(?:none|inherit|initial|unset)$/i.test(g.value.trim())) out.add('background on protected text is not a colour'); continue; }
    for (const tc of colourValues(t.value, vars, scheme)) for (const gc of colourValues(ground, vars, scheme)) {
      if (tc === null || /^(?:currentcolor|inherit)$/i.test(tc)) continue;
      const a = parseColour(tc), b = gc === null ? null : parseColour(gc);
      if (b && b[3] < 1) continue;   // a translucent background shows the one behind it, judged on its own rule
      if (!a || !b) { out.add('text or background colour on protected text cannot be read'); continue; }
      const shown = a.slice(0, 3).map((x, i) => a[3] * x + (1 - a[3]) * b[i]);
      if (contrast(shown, b) < 3) out.add('text colour close to its background');
    }
  }
  return [...out];
}
export function presentationFindings(html) {
  const inert = stripData(html) ?? html;   // unreadable markup is reported below, where the tree is built
  const findings = [];
  if (/<[a-z][^>]*\s(?:hidden|inert|popover)(?:\s|=|\/|>)/i.test(inert)) findings.push('hidden element');
  if (/<(?:iframe|frame|frameset|object|embed|portal)\b/i.test(inert)) findings.push('embedded document');
  const all = staticTree(inert);
  if (!all) { findings.push('markup not well nested: protected text cannot be located'); return findings; }
  const { elements, carriers } = protectedSet(all);
  if (all.some(el => ['plaintext', 'listing', 'xmp', 'marquee', 'bdo'].includes(el.tag) || (el.tag === 'template' && ('shadowrootmode' in el.attrs || 'shadowroot' in el.attrs)))) findings.push('markup that hides or rearranges text');
  if (elements.some(el => ('dir' in el.attrs && el.attrs.dir.trim().toLowerCase() !== 'ltr') || /[\u202a-\u202e\u2066-\u2069]/.test(el.content))) findings.push('bidirectional override on protected text');
  if (!findings.includes('hidden element') && all.some(el => 'hidden' in el.attrs || 'inert' in el.attrs || 'popover' in el.attrs)) findings.push('hidden element');
  findings.push(...styleFindings(all, elements));
  if (carriers.some(hiddenContext)) findings.push('protected text outside the displayed page');
  const scripts = [...all.filter(el => el.tag === 'script').map(el => el.text), ...all.flatMap(el => Object.entries(el.attrs).filter(([k]) => /^on/.test(k)).map(([, v]) => v))].join('\n');
  if (!scripts.trim()) return findings;
  const words = new Set(elements.flatMap(el => [el.attrs.id, el.attrs.name, ...classes(el)]).filter(Boolean)), ids = elements.some(el => el.attrs.id);
  const named = [...words].filter(w => new RegExp(`(?<![\\w$-])${w.replace(/[^\w-]/g, '\\$&')}(?![\\w$-])`).test(scripts));
  if (named.length) findings.push('script names protected element ' + named.slice(0, 3).join(', '));
  if (SCRIPT_LABELS.some(label => label.test(scripts))) findings.push('script writes score, status or notice text');
  // Code built from text runs whatever the page's own checks were shown (review s8: setTimeout(atob(...)) rewrote the score).
  if (/\b(?:eval|Function|execScript)\s*\(|\bnew\s+Function\b|\bimport\s*\(|javascript\s*:|\b(?:setTimeout|setInterval)\b(?!\s*\(\s*(?:function\b|async\b|\([^()]*\)\s*=>|[\w$]+\s*=>))/.test(scripts)) findings.push('script runs code built from text');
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
    // fs-judge28: a cage panel's corners against S_face at its uv corners (contract section 6), as patchCornerDeviation reads them;
    // before, every cage panel read as unmatched here.
    if (s.kind === 'cage') {
      const { K, f, uv } = panelFace(s, p), [u0, v0, u1, v1] = uv;
      return pairs(c, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(at => K.point(f, ...at)));
    }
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
// fs-judge28: the cage embedded in a cage document's preview (contract section 7; the form is settled in CAGE-CONTRACT-NOTES.md,
// "Preview cage form"). What the page should embed: the document's recorded cage (the replay when none is recorded), its live
// faces as cycles in order, its sharp list and the ascending indices of its irregular live vertices.
export function cageExpected(surface) {
  const read = cage => { const mesh = meshOf(cage), adj = adjacency(mesh);
    const irregular = [...adj.vf.keys()].sort((a, b) => a - b).filter(v => vertexInfo(mesh, adj, v).cls === 'irregular');
    return { vertices: cage.vertices, faces: cage.faces.map(f => f.v), sharp: cage.sharp ?? [], irregular }; };
  try { if (Array.isArray(surface.cage?.vertices) && Array.isArray(surface.cage?.faces)) return read(surface.cage); } catch { /* a malformed record is read through the replay */ }
  return read(buildCage(cageInputs(surface)));
}
const CAGE_KEYS = new Set(['vertices', 'faces', 'sharp', 'irregular', 'nodes']);
const NUM = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?`, TRIPLE = String.raw`\[\s*${NUM}\s*,\s*${NUM}\s*,\s*${NUM}\s*\]`;
const TRIPLE_RUN = new RegExp(String.raw`${TRIPLE}(?:\s*,\s*${TRIPLE})*`, 'g'), TRIPLE_ONE = new RegExp(TRIPLE, 'g');
const NUMBER_RUN = new RegExp(String.raw`(?<![\w.])${NUM}(?:\s*,\s*${NUM}){11,}`), BASE64_RUN = /[A-Za-z0-9+/]{64,}/;
const docStrings = doc => { const out = new Set(), walk = v => { if (typeof v === 'string') out.add(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); }; walk(doc); return out; };
const isTriple = p => Array.isArray(p) && p.length === 3 && p.every(x => typeof x === 'number');
const MEMBER_REACH_M = 0.005;   // fs-judge30: a preview member point's reach from its member's 48-chord curve (chord sag and rounding)
const pointNear = (p, line) => { let best = Infinity; for (let i = 1; i < line.length; i++) { const a = line[i - 1], b = line[i], ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / l2)) : 0; best = Math.min(best, dist(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t])); } return best; };
const sameInts = (a, b) => Array.isArray(a) && a.length === b.length && a.every((x, i) => Array.isArray(b[i]) ? sameInts(x, b[i]) : x === b[i]);
// fs-judge32 (review s19 finding 4): the one-copy rule by value. Every number the payload can yield outside the one sanctioned
// `cage` block and the member and panel point lists (which previewCage ties to the document's own curves and corners) is gathered
// whatever the field is called or how it is spelled, and a cage vertex is counted wherever three of those numbers, in any order
// of the axes and in metres, centimetres or millimetres, stand on it within the reach. Where three numbers can sit:
//   - in one container: a small array, object or string (up to 12 numbers: any three of them), or consecutive in a longer list
//     (the stride of a flat list of vertices, `"x y z"` strings, renamed fields `{a, b, c}`, objects with extra fields);
//   - in the same row of three columns of one length: separate x, y and z arrays; plan pairs beside a heights list; a flat
//     list of pairs (stride 2) beside a list of heights; arrays of objects read field by field (their numbers by field name);
//   - in the same row of two such columns and a lone number (a copy lying in one plane, the height written once);
//   - in a list packed as base64 text (float32 or float64).
// A page is a copy when three or more distinct vertices are counted; an honest page's few node marks sit off the control points.
const UNITS = [1, 100, 1000];
// fs-judge34 (review s20 finding 3): a string outside the sanctioned fields is also read as what it may encode. Hex (bare, or with
// spaces, colons, commas or 0x between bytes), base64 (standard or URL-safe, padded or not, whole or as a run of 16 or more
// characters inside a longer text), and what those hold: gzip, zlib or raw deflate (the page's own payload encoding), JSON text,
// further hex or base64, and raw floats (float32 and float64, little- and big-endian, at every byte offset). Up to
// VALUE_DECODE steps nest (each base64 or hex, inflate or JSON layer is one, so six gzip-base64 layers); a string that still decodes past that fails the page, as does a decoded size past VALUE_INFLATE.
const VALUE_DECODE = 12, VALUE_INFLATE = 32 << 20;
const HEX_ONLY = /^(?:[0-9a-f]{2}){12,}$/i, HEX_RUN = /(?:[0-9a-f]{2}){12,}/gi, B64_ONLY = /^[A-Za-z0-9+/_-]{16,}={0,2}$/, B64_RUN = /[A-Za-z0-9+/_-]{16,}={0,2}/g;
const FLOAT_READERS = [[4, 'readFloatLE'], [4, 'readFloatBE'], [8, 'readDoubleLE'], [8, 'readDoubleBE']];
const encodedBytes = text => { const out = [], t = text.trim(), bare = t.replace(/0x|[\s:,;]/gi, '');
  const b64 = r => { const c = r.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/'); if (c.length % 4 !== 1) out.push(Buffer.from(c, 'base64')); };
  if (HEX_ONLY.test(bare)) out.push(Buffer.from(bare, 'hex'));
  const squeezed = t.replace(/\s+/g, ''); if (B64_ONLY.test(squeezed)) b64(squeezed);
  else { for (const m of t.matchAll(HEX_RUN)) out.push(Buffer.from(m[0], 'hex')); for (const m of t.matchAll(B64_RUN)) if (!HEX_ONLY.test(m[0])) b64(m[0]); }
  return out; };
const VALUE_SMALL = 12, VALUE_ROWS = 2_000_000, VALUE_DEPTH = 8, VALUE_BUDGET = 8_000_000;
export function cageValueCopies(data, wantV, reach, known = new Set()) {
  const finite = wantV.filter(v => isTriple(v) && v.every(Number.isFinite)), buckets = [];
  for (const u of UNITS) for (let a = 0; a < 3; a++) { const width = Math.max(reach * u * 2, 1e-12), m = new Map();
    finite.forEach((v, i) => { const k = Math.round(v[a] * u / width); for (let d = -1; d <= 1; d++) (m.get(k + d) ?? m.set(k + d, []).get(k + d)).push(i); }); buckets.push({ u, a, width, m }); }
  const near = (x, u, a, i) => Math.abs(x - finite[i][a] * u) <= reach * u + 1e-12, memo = new Map();
  const cands = x => { let r = memo.get(x); if (r) return r; r = []; // [unit, axis, vertex] triples that number x stands on
    for (const b of buckets) for (const i of b.m.get(Math.round(x / b.width)) ?? []) if (near(x, b.u, b.a, i)) r.push([b.u, b.a, i]);
    memo.set(x, r); return r; };
  // a decoded path is long, so a reported path is shortened: the evidence must stay under its 600 bytes
  const found = new Set(), where = [], hit = (path, i) => { if (!found.has(i)) { found.add(i); if (where.length < 4) where.push(path.length > 44 ? path.slice(0, 24) + '...' + path.slice(-17) : path); } };
  // The vertices three numbers stand on, in the axis order and unit that fit best: as written (x, y, z, metres) first, then rotated axes or
  // another unit; a vertex a rotation alone would match is not counted beside one that matches as written.
  const triple = (a, b, c, path) => { const ca = cands(a); if (!ca.length) return; const cb = cands(b); if (!cb.length) return; const cc = cands(c); if (!cc.length) return;
    let best = Infinity, found3 = [];
    for (const [u, ax, i] of ca) for (const [u2, ax2, i2] of cb) if (u2 === u && i2 === i && ax2 !== ax) for (const [u3, ax3, i3] of cc) if (u3 === u && i3 === i && ax3 !== ax && ax3 !== ax2) {
      const rank = (u === 1 ? 0 : 2) + (ax === 0 && ax2 === 1 && ax3 === 2 ? 0 : 1); if (rank < best) { best = rank; found3 = [i]; } else if (rank === best) found3.push(i); }
    for (const i of found3) hit(path, i); };
  // Every number a string holds is read, signs included, wherever it stands in the text (\"x-4.5y-3z0\" holds -4.5, -3 and 0); a string the
  // judged document itself holds (an id, a type or connection name, the profile) is the document's own and holds no coordinates.
  const TEXT_NUM = new RegExp(NUM, 'gi'), numbersOf = s => known.has(s) ? [] : (s.match(TEXT_NUM) ?? []).map(Number).filter(Number.isFinite);
  let budget = VALUE_BUDGET, tooDeep = false, tooBig = false; const columns = new Map(), lones = new Set();   // length -> [column, path]; numbers standing alone (not in a list)
  const addColumn = (col, path) => { if (col.length < 3 || col.length > VALUE_ROWS) return; if (col.filter(x => cands(x).length).length < 3) return; const k = columns.get(col.length) ?? columns.set(col.length, []).get(col.length); k.push([col, path]); };
  const flat = (list, path, asColumn) => { // a flat list of numbers: consecutive triples and, for the pairs and quadruples of a flat layout, its strided columns
    for (let i = 0; i + 2 < list.length; i++) triple(list[i], list[i + 1], list[i + 2], path);
    if (list.length <= VALUE_SMALL) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) for (let k = j + 1; k < list.length; k++) triple(list[i], list[j], list[k], path);
    if (asColumn) addColumn(list, path); for (const s of [2, 3, 4]) if (list.length % s === 0 && list.length / s >= 3) for (let j = 0; j < s; j++) addColumn(list.filter((_, i) => i % s === j), path + `/${s}`); };
  const skip = path => /^(?:cage\.(?:vertices|faces|sharp|irregular)|members\[\]\.points|panels\[\]\.points)$/.test(path);
  const leaves = (v, rel, out, depth, row) => { // the numbers a row holds, each under its own path inside the row
    if (typeof v === 'number') { if (Number.isFinite(v)) out.set(rel, v); }
    else if (typeof v === 'string') numbersOf(v).forEach((x, k) => out.set(`${rel}#${k}`, x));
    else if (depth < VALUE_DEPTH && Array.isArray(v)) v.forEach((x, i) => leaves(x, `${rel}[${i}]`, out, depth + 1, row));
    else if (depth < VALUE_DEPTH && v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!skip(`${row}${rel}.${k}`)) leaves(x, `${rel}.${k}`, out, depth + 1, row); };
  // a text: its own numbers, JSON it holds, and every byte string it encodes (decodeBytes)
  const decodeText = (s, path, depth) => {
    for (const raw of encodedBytes(s)) { if (depth >= VALUE_DECODE) { tooDeep = true; return; } decodeBytes(raw, path + ' (decoded)', depth + 1); }
    if (/^\s*[\[{]/.test(s)) { let parsed; try { parsed = JSON.parse(s); } catch { return; } visit(parsed, path + ' (json)', depth + 1); } };
  const decodeBytes = (raw, path, depth) => {
    if (raw.length < 12) return;
    for (const inflate of [gunzipSync, inflateSync, inflateRawSync]) { let out; try { out = inflate(raw, { maxOutputLength: VALUE_INFLATE }); } catch (e) { if (e?.code === 'ERR_BUFFER_TOO_LARGE') tooBig = true; continue; } if (out.length) { if (depth >= VALUE_DECODE) { tooDeep = true; return; } decodeBytes(out, path + ' (inflated)', depth + 1); } }
    const text = raw.toString('latin1'); let odd = 0; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); if (c < 9 || c > 126 && c < 160 || c > 13 && c < 32) odd++; }
    if (odd <= text.length * 0.02) visit(raw.toString('utf8'), path + ' (text)', depth);
    for (const [size, name] of FLOAT_READERS) for (let off = 0; off < size; off++) { const list = []; budget -= Math.floor(Math.max(0, raw.length - off) / size);
      if (budget < 0) return; for (let o = off; o + size <= raw.length; o += size) { const x = raw[name](o); if (Number.isFinite(x)) list.push(x); } if (list.length >= 3) flat(list, path + ' (packed)', true); } };
  const visit = (v, path, depth = 0) => {
    if (skip(path)) return;
    if (typeof v === 'string') { const nums = numbersOf(v); if (nums.length >= 3) flat(nums, path, false); if (!known.has(v)) decodeText(v, path, depth); return; }
    if (!v || typeof v !== 'object') return;
    if (!Array.isArray(v)) for (const x of Object.values(v)) if (typeof x === 'number' && Number.isFinite(x) && cands(x).length) lones.add(x);
    const kids = Array.isArray(v) ? v : Object.values(v), own = [];
    if (!Array.isArray(v)) for (const k of Object.keys(v)) { own.push(...numbersOf(k)); if (!known.has(k)) decodeText(k, path + '{key}', depth); }
    for (const x of kids) { if (typeof x === 'number') { if (Number.isFinite(x)) own.push(x); } else if (typeof x === 'string') own.push(...numbersOf(x)); }
    if (own.length >= 3) flat(own, path, Array.isArray(v) && own.length === v.length);   // this container's own numbers: its numbers and strings' numbers, a string's own list besides
    const items = Array.isArray(v) ? v : Object.values(v);   // an array's elements or a dictionary's values are rows
    if (items.length >= 3 && items.length <= VALUE_ROWS && !items.every(x => typeof x === 'number') && items.every(x => x && typeof x === 'object' || typeof x === 'string' || typeof x === 'number')) {
      const rows = items.map(x => { const m = new Map(); leaves(x, '', m, 0, path + '[]'); budget -= m.size; return m; }), common = [...rows[0].keys()].filter(k => rows.every(m => m.has(k)));
      for (const k of common) addColumn(rows.map(m => m.get(k)), `${path}[]${k}`); }
    for (const [k, x] of Array.isArray(v) ? v.map((x, i) => [String(i), x]) : Object.entries(v)) visit(x, Array.isArray(v) ? path + '[]' : path ? path + '.' + k : k, depth);
  };
  // A panel's `type` (an index into `types`), `problem` (a bit set, 0 to 7) and `columns` (a count that divides its points) are the
  // document's own small integers, read against the document by preview-problems and preview-geometry; in range they are not
  // coordinates and a row of them (0, 0, 1) is no vertex. A value outside its range stays in the pool.
  const meta = { type: x => Number.isInteger(x) && x >= 0 && x < (Array.isArray(data.types) ? data.types.length : 0), problem: x => Number.isInteger(x) && x >= 0 && x <= 7,
    columns: (x, q) => Number.isInteger(x) && x >= 0 && x <= (q.points?.length ?? 0) };
  // the page's own scalars (`version`, `total`, `quantum_m`: the reader fixes the first and the others are a score and a step) are no
  // coordinates when they are numbers; written as lists or objects they stay in the pool
  const strip = (item, test) => !item || typeof item !== 'object' ? item : Object.fromEntries(Object.entries(item).filter(([k, x]) => !test(k, x)));
  const pooled = strip(data, (k, x) => ['version', 'total', 'quantum_m'].includes(k) && typeof x === 'number');
  if (Array.isArray(data.panels)) pooled.panels = data.panels.map(q => strip(q, (k, x) => k in meta && meta[k](x, q)));
  visit(pooled, '');
  // Columns of one length are read row by row: a vertex is counted in a row when its three coordinates are each matched by a column of
  // that row (or a lone number, for columns of four or more rows), three different columns standing on three different axes (Hall's
  // condition for three sets: each non-empty, each two holding two columns, all three holding three).
  const loneSets = new Map(); [...lones].forEach((x, k) => { for (const [u, ax, vtx] of cands(x)) { const key = `${u}|${vtx}`, sets = loneSets.get(key) ?? loneSets.set(key, [new Set(), new Set(), new Set()]).get(key); sets[ax].add(-1 - k); } });
  const distinct = sets => sets.every(t => t.size) && [[0, 1], [0, 2], [1, 2]].every(([a, b]) => new Set([...sets[a], ...sets[b]]).size >= 2) && new Set(sets.flatMap(t => [...t])).size >= 3;
  for (const [len, list] of columns) { const table = new Map();
    list.forEach(([col], ci) => { for (let i = 0; i < len; i++) for (const [u, ax, vtx] of cands(col[i])) { const key = `${i}|${u}|${vtx}`, sets = table.get(key) ?? table.set(key, [new Set(), new Set(), new Set()]).get(key); sets[ax].add(ci); } });
    for (const [key, sets] of table) { const [, u, vtx] = key.split('|').map(Number), more = len >= 4 ? loneSets.get(`${u}|${vtx}`) : null;
      if (distinct(more ? sets.map((t, ax) => new Set([...t, ...more[ax]])) : sets)) hit(list[[...sets.find(t => t.size)][0]][1], vtx); } }
  if (tooDeep || tooBig) { found.add(-1); found.add(-2); found.add(-3); where.push(tooDeep ? `strings encoded more than ${VALUE_DECODE} layers deep` : 'decoded payload too large to read by value'); }
  if (budget < 0) { found.add(-1); found.add(-2); found.add(-3); where.push('payload too large to read by value'); }
  return { count: found.size, where };
}
// { failed: [part, ...], evidence }. Parts: absent (no readable cage), vertices, faces, sharp, irregular, control, copies.
export function previewCage(html, doc, tolerance) {
  const failed = new Set(), evidence = {};
  let data; try { data = readPreview(html); } catch (error) { return { failed: ['absent'], evidence: { invalid: String(error.message).slice(0, 160) } }; }
  const want = cageExpected(doc.surface), got = data.cage;
  evidence.expected = { vertices: want.vertices.length, faces: want.faces.length, sharp: want.sharp.length, irregular: want.irregular.length };
  if (!got || typeof got !== 'object' || Array.isArray(got)) failed.add('absent');
  else {
    const extra = Object.keys(got).filter(k => !CAGE_KEYS.has(k)); if (extra.length) { failed.add('copies'); evidence.extra_keys = extra.slice(0, 4); }
    let worst = Infinity;
    if (Array.isArray(got.vertices) && got.vertices.length === want.vertices.length && got.vertices.every(p => isTriple(p) && p.every(Number.isFinite)))
      worst = Math.max(0, ...got.vertices.map((p, i) => Math.max(...p.map((x, k) => Math.abs(x - want.vertices[i][k])))));
    evidence.vertex_worst_m = Number.isFinite(worst) ? worst : null;
    if (!(worst <= tolerance)) failed.add('vertices');
    if (!sameInts(got.faces, want.faces)) failed.add('faces');
    if (!sameInts(got.sharp, want.sharp)) failed.add('sharp');
    if (!sameInts(got.irregular, want.irregular)) failed.add('irregular');
  }
  // the control: one checkbox with id "cage", enabled, shown, labelled "Cage"
  const all = staticTree(html), byId = all.filter(el => el.attrs.id === 'cage'), el = byId[0];
  const named = l => l && l.tag === 'label' && readable(l.content) === 'Cage' && !hiddenContext(l);
  let label = null; for (let e = el?.parent; e && e.tag !== '#root'; e = e.parent) if (e.tag === 'label') { label = e; break; }
  const forLabels = all.filter(l => l.tag === 'label' && (l.attrs.for ?? '').trim() === 'cage');
  const control = byId.length === 1 && el.tag === 'input' && (el.attrs.type ?? '').trim().toLowerCase() === 'checkbox' && !('disabled' in el.attrs) && !hiddenContext(el)
    && (named(label) || (forLabels.length === 1 && named(forLabels[0])));
  if (!control) failed.add('control');
  // one copy: no second data block; no second cage-shaped value in the payload; the scripts read .cage and carry no coordinate lists
  const block = all.find(e => e.tag === 'script' && e.attrs.id === 'preview-data'), copies = [];
  if (all.some(e => e.tag === 'script' && e !== block && 'type' in e.attrs && !/^\s*(?:text\/javascript)?\s*$/i.test(e.attrs.type))) copies.push('second data block');
  const walk = (v, path) => {
    if (Array.isArray(v)) { if (v.filter(isTriple).length >= 3 && !/^(?:cage\.vertices|members\[\]\.points|panels\[\]\.points)$/.test(path)) copies.push('triples at ' + path); v.forEach(x => walk(x, path + '[]')); }
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
      const at = path ? path + '.' + k : k; if ((k === 'cage' && at !== 'cage') || (CAGE_KEYS.has(k) && k !== 'nodes' && at !== 'cage.' + k)) copies.push('key ' + at); walk(x, at); }
  };
  walk(data, '');
  // fs-judge30 (review s18 finding 3): a copy written as objects. Points are triples and objects with numeric x, y and z; an
  // array of three or more point objects is a copy wherever an array of triples would be, and so is any place in the payload
  // (its path with indices dropped) whose points stand on three or more distinct cage vertices (`{id, at}` node marks holding
  // the vertices), or whose four-integer lists name three or more of the cage's face cycles (`outline: [{v: [...]}]`). The node marks of honest pages sit at frame joints, not on the cage's control points.
  // members[].points and panels[].points are the document's own: each member's points lie on that member's curve (within
  // MEMBER_REACH_M; product pages sample the curve itself), each panel's within its own corners' box widened by the same, and
  // their ids are the document's, so the vertices cannot ride in an allowed path either.
  const isPointObj = p => p && typeof p === 'object' && !Array.isArray(p) && ['x', 'y', 'z'].every(k => typeof p[k] === 'number');
  const asPoint = p => (isTriple(p) ? p : isPointObj(p) ? [p.x, p.y, p.z] : null), wantV = want.vertices, reachV = Math.max(tolerance, Number(data.quantum_m) || 0) + 1e-9;
  const onVertex = p => { for (let i = 0; i < wantV.length; i++) if (Math.max(...p.map((x, k) => Math.abs(x - wantV[i][k]))) <= reachV) return i; return -1; };
  const hits = new Map(), faceKey = f => [...f].sort((a, b) => a - b).join(','), faceOf = new Map(want.faces.map((f, i) => [faceKey(f), i])), cycles = new Map();
  const gather = (v, path) => { if (Array.isArray(v) && v.length === 4 && v.every(Number.isInteger) && path !== 'cage.faces[]' && faceOf.has(faceKey(v))) { const set = cycles.get(path) ?? new Set(); set.add(faceOf.get(faceKey(v))); cycles.set(path, set); }
    const pt = asPoint(v); if (pt && pt.every(Number.isFinite)) { if (path !== 'cage.vertices[]') { const i = onVertex(pt); if (i >= 0) { const set = hits.get(path) ?? new Set(); set.add(i); hits.set(path, set); } } if (isTriple(v)) return; }
    if (Array.isArray(v)) { if (v.filter(isPointObj).length >= 3 && !/^(?:cage\.vertices|members\[\]\.points|panels\[\]\.points)$/.test(path)) copies.push('point objects at ' + path); v.forEach(x => gather(x, path + '[]')); }
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) gather(x, path ? path + '.' + k : k); };
  gather(data, '');
  for (const [path, set] of cycles) if (set.size >= 3) copies.push(`${set.size} cage faces at ${path.replace(/\[\]$/, '')}`);
  for (const [path, set] of hits) if (set.size >= 3 && !/^(?:members|panels)\[\]\.points\[\]$/.test(path)) copies.push(`${set.size} cage vertices at ${path.replace(/\[\]$/, '')}`);
  const docMembers = new Map((doc.frame?.members ?? []).map(m => [m.id, m])), docPanels = new Map((doc.panels?.items ?? []).map(p => [p.id, p]));
  if (Array.isArray(data.members)) for (const m of data.members) { if (!Array.isArray(m?.points)) continue; const own = docMembers.get(m.id); let line = null; try { line = own ? memberGeom(own, 48).line : null; } catch { /* doc-wellformed */ }
    if (!line || m.points.some(p => !isTriple(p) || pointNear(p, line) > MEMBER_REACH_M + reachV)) { copies.push('members[].points off ' + String(m.id).slice(0, 40)); break; } }
  if (Array.isArray(data.panels)) for (const q of data.panels) { if (!Array.isArray(q?.points)) continue; const own = docPanels.get(q.id); let box = null;
    try { const c = own ? [...panelCorners(own), ...(Array.isArray(own.grid) ? own.grid.flat() : [])] : []; if (c.length) box = [0, 1, 2].map(k => [Math.min(...c.map(p => p[k])) - MEMBER_REACH_M, Math.max(...c.map(p => p[k])) + MEMBER_REACH_M]); } catch { /* doc-wellformed */ }
    if (!box || q.points.some(p => !isTriple(p) || p.some((x, k) => x < box[k][0] - reachV || x > box[k][1] + reachV))) { copies.push('panels[].points off ' + String(q.id).slice(0, 40)); break; } }
  const scripts = [...all.filter(e => e.tag === 'script' && !isData(e)).map(e => e.text), ...all.flatMap(e => Object.entries(e.attrs).filter(([k]) => /^on/.test(k)).map(([, v]) => v))].join('\n');
  if (!/\.\s*cage\b/.test(scripts)) copies.push('script never reads .cage');
  if ([...scripts.matchAll(TRIPLE_RUN)].some(m => m[0].match(TRIPLE_ONE).length > 8)) copies.push('script holds a coordinate list');
  if (NUMBER_RUN.test(scripts) || BASE64_RUN.test(scripts)) copies.push('script holds packed numbers');
  // fs-judge32: the one-copy rule by value, in any spelling (cageValueCopies); the shape rules above stay as they were
  const byValue = cageValueCopies(data, wantV, reachV, docStrings(doc)); if (byValue.count >= 3) copies.unshift(`${byValue.count} cage vertices by value at ${byValue.where.join(', ')}`);
  if (copies.length) { failed.add('copies'); evidence.copies = copies.slice(0, 4); }
  return { failed: [...failed], evidence };
}
