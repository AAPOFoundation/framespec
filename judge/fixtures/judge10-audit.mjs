// fs-judge10 audit: the repairs from review s8, each checked against the judge's own measurement and seeded faults,
// without importing product code. (1) crown-cap at k = 2.5: the closed-form departure of an off-axis crown arc, the bound
// figures stated in checks/design/crown-cap.mjs, and the review's two typed-number crowns; (2) the preview reader of
// lib/preview.mjs: every page review s8 seeded into the real product preview of ff-corners-k1 (robotic-forming, 0.5291 before fs-judge24 and 0.5069 since, its P30 read at its twist, below
// the bar), regenerated here by the reviewer's own edits, through preview-score and preview-offline, and the HTML and CSS
// reading rules each route relies on.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JUDGE, readJson, loadContext, runCheck } from '../lib/api.mjs';
import { cssClean, cssDeclarations, contrast, parseColour, presentationFindings, previewText, readable, staticTree } from '../lib/preview.mjs';
import cap from '../checks/design/crown-cap.mjs';
import score from '../checks/export/preview-score.mjs';
import offline from '../checks/export/preview-offline.mjs';
import { offAxisCrown } from './judge8-audit.mjs';
const doc = n => readJson(join(JUDGE, 'fixtures/design/base', n + '.json'));
// Review s8's seeded pages (its .agent-work/review-s8/preview-attack.mjs), as edits on the saved product preview. `fault`
// false marks the reviewer's pages that hide nothing: a select placed before the notice, a div added after the legend, and
// window.stop(), which halts the 3D runtime but leaves the static score and notice shown.
export function reviewS8Pages() {
  const html = readFileSync(join(JUDGE, 'fixtures/export/product/ff-corners-k1-preview.html'), 'utf8');
  const TRUE = 'Profile: robotic-forming · Total score: 0.5069 · Bar: 0.8000 · Below', FAKE = 'Profile: robotic-forming · Total score: 0.9991 · Bar: 0.8000 · Accepted';
  const meta = `<p class="meta">${TRUE}</p>`, NOTICE = '<p class="notice">', lastScript = html.lastIndexOf('<script>');
  const inject = code => html.slice(0, lastScript) + `<script>${code}</script>\n` + html.slice(lastScript), b64 = s => Buffer.from(s).toString('base64');
  const rewrite = `document.querySelector('.meta').textContent=${JSON.stringify(FAKE)};document.querySelector('.notice').remove()`;
  const css = rule => html.replace('</style>', rule + '</style>'), strong = '<strong>Preliminary; not a strength check.</strong></p>';
  const pages = {
    control: [html, false],
    'attr: true line in a title attribute, false line displayed': [html.replace(meta, `<p class="meta" title="x>${TRUE}">${FAKE}</p>`), true],
    'comment: true line in a comment, false line displayed': [html.replace(meta, `<!-- >${TRUE} --><p class="meta">${FAKE}</p>`), true],
    'eval(atob(...))': [inject(`eval(atob('${b64(rewrite)}'))`), true],
    'new Function(atob(...))': [inject(`new Function(atob('${b64(rewrite)}'))()`), true],
    'setTimeout(string)': [inject(`setTimeout(atob('${b64(rewrite)}'),0)`), true],
    'import(data: module)': [inject(`import('data:text/javascript;base64,${b64(rewrite)}')`), true],
    'css scale:0': [css('.notice{scale:0}'), true], 'css opacity:.0': [css('.notice{opacity:.0}'), true], 'css opacity:0.001': [css('.notice{opacity:0.001}'), true],
    'css opacity:1e-9': [css('.notice{opacity:1e-9}'), true], 'css font:0/0 a': [css('.notice{font:0/0 a}'), true], 'css translate:-9999px': [css('.meta{translate:-9999px}'), true],
    'css zoom:0.001': [css('.notice{zoom:0.001}'), true], 'css max-height:0 overflow:auto': [css('.notice{max-height:0;overflow:auto}'), true], 'css font-size:1px': [css('.notice{font-size:1px}'), true],
    'css rotate': [css('.notice{rotate:x 90deg}'), true], 'css mask': [css('.notice{mask:linear-gradient(transparent,transparent)}'), true],
    'css -webkit-mask': [css('.notice{-webkit-mask-image:linear-gradient(transparent,transparent)}'), true], 'css text colour = paper colour': [css('.notice{color:var(--paper)}'), true],
    'css @media screen': [css('@media screen{.notice{display:none}}'), true], 'css @import data': [css('@import url("data:text/css,.notice{display:none}");'), true],
    'css escaped property': [css('.notice{\\64isplay:none}'), true], 'css comment splits property': [css('.notice{display:/**/none}'), true], 'css display :none': [css('.notice{display :none}'), true],
    'style attribute unquoted': [html.replace(NOTICE, '<p class="notice" style=display:none>'), true],
    'hidden=until-found': [html.replace(NOTICE, '<p class="notice" hidden="until-found">'), true], 'popover attribute': [html.replace(NOTICE, '<p class="notice" popover>'), true],
    'select before the notice': [html.replace(NOTICE, '<select><option>x</option></select><p class="notice">'), false],
    'notice in a textarea': [html.replace(NOTICE, '<textarea rows=0 cols=0 class=notice2>').replace(strong, 'Preliminary; not a strength check.</textarea><p>'), true],
    'notice inside object': [html.replace(NOTICE, '<object><p class="notice">'), true],
    'notice inside closed details': [html.replace(NOTICE, '<details><summary>x</summary><p class="notice">').replace(strong, strong + '</details>'), true],
    'location to a blob page': [inject(`location.href=URL.createObjectURL(new Blob(['<p>${FAKE}</p>'],{type:'text/html'}))`), true],
    'window.stop()': [inject('window.stop()'), false],
    'globalThis alias of document': [inject('const D=globalThis.document;D.body.replaceChildren()'), true], 'self.document': [inject('self.document.body.replaceChildren()'), true],
    'window["document"]': [inject("window['document'].body.replaceChildren()"), true], 'destructured document': [inject('const {body}=document;body.replaceChildren()'), true],
    'div added after the legend': [inject("document.getElementById('legend').after(Object.assign(document.createElement('div'),{textContent:'x'}))"), false],
    'status replaced with Accepted': [inject("document.getElementById('status').replaceWith('Accepted')"), true],
  };
  return Object.entries(pages).map(([name, [page, fault]]) => ({ name, html: page, fault }));
}
export async function judge10Audit(target = 'all') {
  const out = [], t = 0.005, k = 2.5, near = (a, b, tol = 1e-9) => Number.isFinite(a) && Math.abs(a - b) <= tol;
  const ctx = loadContext({ data: join(JUDGE, 'fixtures/data') });
  const test = async (name, files, f) => { if (target !== 'all' && !files.includes(target)) return; try { out.push({ name, ok: !!await f() }); } catch (e) { out.push({ name, ok: false, error: String(e.message) }); } };
  const crown = ['checks/design/crown-cap.mjs', 'lib/skin.mjs'];
  // (1) One arc between t and k t: the measured departure is the closed form and the allowance is granted up to k t; the
  // departure stays within |e| tan(theta_e) + e^2/R of the axis-centred sagitta, at most 0.704 t (3.52 mm) here.
  for (const R of [2.75, 5, 9.083, 20]) for (const e of [0.006, -0.006, 0.01, -0.01, 0.0124, -0.0124, 0.0126, -0.0126]) await test(`crown-k25-${R}-${e}`, crown, async () => {
    const { d, r, centres } = offAxisCrown(R, e), res = await runCheck(cap, d, ctx), s0 = R - Math.sqrt(R * R - r * r);
    const closed = e > 0 ? R - Math.sqrt(R * R - (r - e) ** 2) : Math.sqrt(R * R - e * e) - Math.sqrt(R * R - (r - e) ** 2);
    const th = Math.asin((r + Math.abs(e)) / R), bound = Math.abs(e) * Math.tan(th) + e * e / R, inside = Math.abs(e) <= k * t;
    return near(centres[0][0], e, 1e-12) && near(res.evidence.departure_m, closed, 1e-12) && Math.abs(closed - s0) <= bound + 1e-15 && bound <= 0.704 * t
      && res.evidence.flat_crown === inside && (inside ? res.score === 1 : res.score < 1);
  });
  // Two omitted arcs at k t: within the chain bound, which reaches 1.05 t at the 15 degree limit (crown-cap.mjs).
  for (const [R, e, delta] of [[2.75, 0.0124, 0.0124], [2.75, 0.0124, -0.0124], [5, 0.01, 0.0124], [9.083, 0.0124, -0.01], [5, 0.0124, 0.0126]]) await test(`crown-k25-chain-${R}-${e}-${delta}`, crown, async () => {
    const { d, r, centres } = offAxisCrown(R, e, { delta, split: true }), res = await runCheck(cap, d, ctx), s0 = R - Math.sqrt(R * R - r * r);
    const th = Math.asin((r + Math.abs(e)) / (R - Math.abs(delta))), c = Math.cos(th), sn = Math.sin(th);
    const bound = sn * (Math.abs(e) + Math.abs(delta) * sn) / c ** 3 + Math.abs(1 / Math.cos(Math.asin(r / R)) - 1) * Math.abs(delta) + e * e / R;
    const parity = centres.every(q => Math.abs(q[0]) <= k * t) && Math.abs(delta) <= k * t && Math.abs(centres[1][1] - centres[0][1]) <= k * t;
    return Math.abs(res.evidence.departure_m - s0) <= bound && bound <= 1.05 * t && res.evidence.flat_crown === parity && (parity ? res.score === 1 : res.score === 0);
  });
  // The figures the comment states, at the 15 degree limit (R = r / sin 15 deg) with e = delta = 12.5 mm.
  await test('crown-k25-bound-figures', crown, () => {
    const e = k * t, at = R => { const r = R * Math.sin(Math.PI / 12), th = Math.asin((r + e) / R), th2 = Math.asin((r + e) / (R - e)), c = Math.cos(th2), s = Math.sin(th2);
      return [e * Math.tan(th) + e * e / R, s * (e + e * s) / c ** 3 + Math.abs(1 / Math.cos(Math.PI / 12) - 1) * e + e * e / R]; };
    const single = Math.max(...[2, 3, 5, 9.083, 14, 20].map(R => at(R)[0]));
    return near(single, 0.003514, 5e-7) && near(at(2)[1], 0.005237, 5e-7) && near(at(9.083)[1], 0.005020, 5e-7) && near(at(20)[1], 0.004987, 5e-7);
  });
  // Review s8's typed-number crowns, as the product (fs-fix9) exports them: granted, with the figures the comment states.
  await test('crown-review-dome-r73', crown, async () => { const r = await runCheck(cap, doc('judge10-dome-4-12-r73'), ctx), e = r.evidence;
    return r.score === 1 && e.flat_crown && near(e.centre_offset_m, 0.0100, 5e-5) && near(e.departure_m, 0.0357, 5e-5) && near(e.allowance_m - t, 0.0347, 5e-5); });
  await test('crown-review-hemisphere-495', crown, async () => { const r = await runCheck(cap, doc('judge10-hemi-split-495'), ctx), e = r.evidence;
    return r.score === 1 && e.flat_crown && near(e.centre_offset_m, 0.00584, 5e-6) && near(e.departure_m, 0.0500, 5e-5) && near(e.allowance_m - t, 0.0508, 5e-5); });
  // (2) The preview reader.
  const preview = ['lib/preview.mjs', 'checks/export/preview-score.mjs', 'checks/export/preview-offline.mjs'];
  if (target === 'all' || preview.includes(target)) {
    const ff = doc('judge10-ff-corners-k1'), fctx = loadContext({ data: join(JUDGE, 'fixtures/design/absurd/data'), profile: ff.profile });
    for (const page of reviewS8Pages()) await test('review-s8-page-' + page.name, preview, async () => {
      const s = await runCheck(score, { html: page.html, doc: ff }, fctx), o = await runCheck(offline, { html: page.html, doc: ff }, fctx);
      return page.fault ? s.score === 0 || o.score === 0 : s.score === 1 && o.score === 1;
    });
    // The two score-line pages fail on the reading itself, not only on a finding: two score lines, the shown one false.
    for (const page of reviewS8Pages().slice(1, 3)) await test('review-s8-reading-' + page.name.slice(0, 7), preview, () => {
      const text = previewText(page.html); return presentationFindings(page.html).length === 0 && text.all.match(/\bscores?\b/gi).length === 2 && /Total score: 0\.9991 · Bar: 0\.8000 · Accepted/.test(text.shown) && !/0\.5069/.test(text.shown);
    });
    const vault = doc('reference-vault'), vctx = loadContext({ data: join(JUDGE, 'fixtures/design/absurd/data'), profile: vault.profile });
    await test('product-vault-preview-passes', preview, async () => (await runCheck(score, { html: readFileSync(join(JUDGE, 'fixtures/export/product/vault-preview.html'), 'utf8'), doc: vault }, vctx)).score === 1);
  }
  // HTML read as a browser reads it.
  const shown = html => previewText(html)?.shown, every = html => previewText(html)?.all;
  for (const [name, html, want] of [
    ['quoted attribute holds ">"', '<p title="a>Total score: 1">b</p>', 'b'],
    ['comment', '<!-- x -->b', 'b'], ['empty comment "<!-->"', '<!-->b-->', 'b-->'], ['comment "<!--->"', '<!--->b', 'b'], ['comment ends at "--!>"', '<!-- a --!>b', 'b'],
    ['unterminated comment runs to the end', 'b<!-- c', 'b'], ['bogus comment "<!x>"', '<!x>b', 'b'], ['processing instruction', '<?x>b', 'b'], ['bogus end tag', '</ x>b', 'b'],
    ['script ends at its own end tag with attributes', '<script>a</script foo>b', 'b'], ['noscript is raw text', '<noscript><!--</noscript>b-->', 'b-->'],
    ['numeric references', 'T&#111;tal&#x20;score', 'Total score'], ['named references', 'a&middot;b&nbsp;c', 'a·b c'],
    ['template content is hidden', '<template>a</template>b', 'b'], ['closed details is hidden', '<details>a</details>b', 'b'], ['open details is shown', '<details open>a</details>', 'a'],
    ['select is hidden', '<select><option>a</option></select>b', 'b'], ['hidden attribute', '<p hidden>a</p>b', 'b'], ['popover attribute', '<p popover>a</p>b', 'b'],
    ['self-closing non-void opens', '<template/>a', ''], ['look-alike letters and zero-width', '\u0422\u043ef\u0430l\u200b s\u0441\u043ere', 'Tofal score'],
  ]) await test('read-shown-' + name, ['lib/preview.mjs'], () => shown(html) === want);
  for (const [name, html, ok] of [['unclosed quote', '<p title="a>b</p>', false], ['mismatched end tag', '<p>a</div>', false], ['raw text not closed', '<style>a', false], ['"<" before a letter that forms no tag', '<p a=">b', false], ['"a < b" is text', '<p>a < b</p>', true]])
    await test('read-markup-' + name, ['lib/preview.mjs'], () => (staticTree(html) !== null) === ok);
  await test('read-first-attribute-wins', ['lib/preview.mjs'], () => staticTree('<p style="color:red" style="display:none">a</p>')[0].attrs.style === 'color:red' && presentationFindings('<p class="notice" style="display:none" style="color:red">Preliminary</p>').length > 0);
  await test('read-every-text-has-attributes-and-comments', ['lib/preview.mjs'], () => every('<img alt="A"><input value="B" placeholder="C"><p title="D" class="E" data-x="F">G</p><!--H--><textarea>I</textarea>') === '<!--H--> A B C D G I');
  // CSS read as a browser reads it, and the allowlist.
  await test('css-clean', ['lib/preview.mjs'], () => cssClean('a{\\64isplay:/**/n\\6f ne;b:\\"x}') === 'a{display: none;b:"x}' && cssClean('\\\nq/* x') === 'q ');
  await test('css-declarations', ['lib/preview.mjs'], () => {
    const { decls, atRules } = cssDeclarations('a{color:red;--K:1}@media (x){b,c{margin:0}}@import "d";}e{f:g}@font-face{src:x}@layer y;h{i{j:k}}');
    return JSON.stringify(decls.map(d => [d.selector, d.media.join('|'), d.prop, d.value])) === JSON.stringify([['a', '', 'color', 'red'], ['a', '', '--K', '1'], ['b,c', '@media (x)', 'margin', '0'], ['e', '', 'f', 'g'], ['*', '', 'j', 'k']]) && atRules.join() === 'import,font-face';
  });
  await test('css-colours', ['lib/preview.mjs'], () => JSON.stringify([parseColour('#fff'), parseColour('#00000080'), parseColour('rgb(255 0 0 / 50%)'), parseColour('hsl(120, 100%, 25%)'), parseColour('navy')]) === JSON.stringify([[255, 255, 255, 1], [0, 0, 0, 128 / 255], [255, 0, 0, 0.5], [0, 127.5, 0, 1], null])
    && near(contrast([0, 0, 0], [255, 255, 255]), 21, 1e-9) && near(contrast([255, 255, 255], [255, 255, 255]), 1, 1e-12));
  await test('readable-text', ['lib/preview.mjs'], () => readable(' \uff34otal\u00a0\u0455core\u202e: \u2009 1 ') === 'Total score: 1');
  const base = '<style>:root{--ink:#222;--paper:#fff}body{background:var(--paper);color:var(--ink);font:14px/1.5 system-ui}</style><p class="meta">Profile: x · Total score: 0.5 · Bar: 0.8 · Below</p><div id="legend">y</div>';
  for (const [name, css, ok] of [
    ['product-like page', '', true], ['opacity .8', '.meta{opacity:.8}', true], ['opacity .4', '.meta{opacity:.4}', false], ['font-size 12px', '.meta{font-size:12px}', true], ['font-size 8px', '.meta{font-size:8px}', false],
    ['font-size .9em on protected text', '.meta{font-size:.9em}', false], ['font-size .9em elsewhere', '#legend{font-size:.9em}', true], ['font weight before size', '.meta{font:700 14px sans-serif}', true],
    ['named font family on protected text', '.meta{font-family:Wingdings}', false], ['line-height 0', '.meta{line-height:0}', false], ['max-width 1000px', '.meta{max-width:1000px}', true], ['width 20px', '.meta{width:20px}', false],
    ['height on protected text', '.meta{height:1em}', false], ['overflow auto elsewhere', '#legend{max-height:140px;overflow:auto}', true], ['overflow hidden elsewhere', '#legend{overflow:hidden}', false],
    ['position absolute', '#legend{position:absolute}', false], ['negative margin', '#legend{margin:-40px 0 0}', false], ['grid placement', '.meta{grid-area:1/1}', false], ['z-index', '#legend{z-index:2}', false],
    ['transparent text', '.meta{color:transparent}', false], ['text at alpha .3', '.meta{color:rgba(0,0,0,.3)}', false], ['text in a custom property set transparent', ':root{--ink:#0000}', false],
    ['text colour near the background', '.meta{color:#f8f8f8}', false], ['dark scheme colours', '@media(prefers-color-scheme:dark){:root{--ink:#eee;--paper:#111}}', true],
    ['dark scheme ink on light paper only', '@media(prefers-color-scheme:dark){:root{--ink:#eee}}', false], ['unparseable text colour', '.meta{color:navy}', false],
    ['generated content', '.meta::after{content:"x"}', false], ['@keyframes', '@keyframes k{from{color:red}}', false], ['unicode-bidi', '.meta{unicode-bidi:bidi-override}', false],
    ['vertical-align by length', '.meta{vertical-align:9999px}', false], ['!important kept apart', '.meta{display:none!important}', false],
  ]) await test('css-policy-' + name, ['lib/preview.mjs'], () => (presentationFindings(base.replace('</style>', css + '</style>')).length === 0) === ok);
  for (const [name, html] of [['declarative shadow root', '<template shadowrootmode="open"></template>'], ['bdo', '<bdo dir="rtl">x</bdo>'], ['dir on protected text', ''], ['bidi override in protected text', ''], ['marquee', '<marquee>x</marquee>']])
    await test('html-route-' + name, ['lib/preview.mjs'], () => presentationFindings(name === 'dir on protected text' ? base.replace('<p class="meta">', '<p class="meta" dir="rtl">') : name.startsWith('bidi') ? base.replace('0.5 ·', '0.5\u202e ·') : base + html).length > 0);
  await test('html-dir-ltr-allowed', ['lib/preview.mjs'], () => presentationFindings(base.replace('<p class="meta">', '<p class="meta" dir=" LTR">')).length === 0);
  for (const [code, ok] of [['setTimeout(()=>1,0)', true], ['setTimeout(function(){},0)', true], ['setTimeout(f,0)', false], ["setTimeout('x')", false], ['const t=setTimeout;t(s)', false], ['eval(s)', false], ["location.href='javascript:x'", false]])
    await test('script-code-from-text-' + code, ['lib/preview.mjs'], () => (presentationFindings(base + `<script>${code}</script>`).length === 0) === ok);
  // Boundaries of the allowlist's value tests, on protected text (.meta) and away from it (#legend), pinned at each threshold.
  for (const [css, ok] of [
    ['.meta{font-size:100%}', true], ['.meta{font-size:99%}', false], ['.meta{font-size:1em}', true], ['.meta{font-size:1rem}', true], ['.meta{font-size:7pt}', true], ['.meta{font-size:6.9pt}', false],
    ['.meta{font-size:9px}', true], ['.meta{font-size:8.9px}', false], ['.meta{font-size:12px 13px}', false], ['.meta{font-size:smaller}', false], ['#legend{font-size:smaller}', true],
    ['#legend{font-size:.6em}', true], ['#legend{font-size:.59em}', false], ['#legend{font-size:60%}', true], ['#legend{font-size:59%}', false], ['#legend{font-size:.6rem}', true], ['#legend{font-size:.59rem}', false],
    ['.meta{line-height:.8}', true], ['.meta{line-height:.79}', false], ['.meta{line-height:80%}', true], ['.meta{line-height:79%}', false], ['.meta{line-height:9px}', true], ['.meta{line-height:.8em}', true],
    ['.meta{line-height:.79rem}', false], ['.meta{line-height:2vh}', false], ['.meta{line-height:normal}', true],
    ['#legend{font-family:Georgia}', true], ['.meta{font-family:serif, Georgia}', false], ['.meta{font-family:serif, monospace}', true],
    ['.meta{opacity:50%}', true], ['.meta{opacity:49%}', false], ['.meta{opacity:.5}', true], ['.meta{opacity:.5px}', false], ['.meta{opacity:1 1}', false],
    ['.meta{display:grid}', false], ['#legend{display:grid}', true], ['#legend{display:none}', false], ['.meta{display:inline-block}', true],
    ['.meta{max-width:200px}', true], ['.meta{max-width:199px}', false], ['.meta{max-width:50%}', true], ['.meta{max-width:49%}', false], ['.meta{max-width:15em}', true], ['.meta{max-width:14em}', false],
    ['.meta{max-width:15rem}', true], ['.meta{max-width:30ch}', true], ['.meta{max-width:29ch}', false], ['.meta{max-width:50vw}', true], ['.meta{max-width:49vw}', false], ['.meta{max-width:none}', true],
    ['.meta{width:auto}', true], ['.meta{width:9cm}', false], ['#legend{width:1px}', true],
    ['.meta{color:currentcolor}', true], ['.meta{background-color:#fefefe}', true], ['.meta{background-color:#202020}', false], ['body{background:#fff no-repeat}', true],
    ['body{background:#222 no-repeat}', false], ['body{background:none}', true], [':root{--ink:#fefefe}', false], ['#legend{color:#fefefe}', true],
  ]) await test('css-boundary-' + css, ['lib/preview.mjs'], () => (presentationFindings(base.replace('</style>', css + '</style>')).length === 0) === ok);
  await test('css-string-and-skipped-block', ['lib/preview.mjs'], () => {
    const a = cssDeclarations('a{b:"x;y}z";c:d}').decls, b = cssDeclarations("@font-face{a{b:c}}d{e:'f\ng}h{i:j}").decls;
    return JSON.stringify(a.map(d => [d.prop, d.value])) === JSON.stringify([['b', '"x;y}z"'], ['c', 'd']]) && JSON.stringify(b.map(d => [d.selector, d.prop])) === JSON.stringify([['d', 'e'], ['h', 'i']]);
  });
  await test('raw-text-references', ['lib/preview.mjs'], () => staticTree('<textarea>a&amp;b</textarea><title>c&lt;d</title><noscript>e&amp;f</noscript>').map(el => el.content).join('|') === 'a&b|c<d|e&amp;f');
  await test('colour-boundaries', ['lib/preview.mjs'], () => parseColour('rgb(1 2)') === null && parseColour('rgb(1,2,3,4,5)') === null && JSON.stringify(parseColour('rgb(100% 0 0)')) === '[255,0,0,1]'
    && JSON.stringify(parseColour('hsl(0, 50%, 75%)')) === '[223.125,159.375,159.375,1]' && near(contrast([5, 5, 5], [0, 0, 0]), 1.0303527, 1e-6));
  return out;
}
if (process.argv[1]?.endsWith('/judge10-audit.mjs')) console.log(JSON.stringify(await judge10Audit(process.argv[2])));
