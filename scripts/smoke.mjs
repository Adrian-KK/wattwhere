import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as scoring from '../assets/js/scoring.js';
import * as i18nMod from '../assets/js/i18n.js';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const html = (await readFile(new URL('../index.html', import.meta.url), 'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<link[^>]+stylesheet[^>]*>/g, '');
const source = (await readFile(new URL('../assets/js/app.js', import.meta.url), 'utf8')).replace(/^import .+;\n/gm, '').replaceAll('import.meta.url', "'http://localhost/assets/js/app.js'");
const data = Object.fromEntries(await Promise.all(['tiles', 'ev'].map(async name => [name, JSON.parse(await readFile(new URL(`../assets/data/${name}.json`, import.meta.url), 'utf8'))])));
let copied = '';
async function boot(hash = '', { lang = 'zh', navLang = null } = {}) {
  const dom = new JSDOM(html, { url: `http://localhost/${hash}`, runScripts: 'outside-only', resources: 'usable', pretendToBeVisual: true });
  const w = dom.window;
  Object.assign(w, scoring);
  w.i18nt = i18nMod.t;
  w.STRINGS = i18nMod.STRINGS;
  w.detectLang = navLang
    ? () => navLang.startsWith('zh') ? 'zh' : 'en'
    : i18nMod.detectLang;
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.fetch = async url => ({ ok: true, json: async () => data[String(url).includes('ev.json') ? 'ev' : 'tiles'] });
  w.HTMLElement.prototype.scrollIntoView = function () {};
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async value => { copied = value; } } });
  if (lang !== null) w.localStorage.setItem('wattwhere.lang', lang);
  w.eval(source);
  if (hash === '#/tour') {
    await wait(() => !w.document.querySelector('#tour-page').hidden);
  } else {
    await wait(() => w.document.querySelectorAll('#leaderboard .board-entry').length > 0);
  }
  return w;
}
async function wait(test) { for (let i = 0; i < 100; i++) { if (test()) return; await new Promise(r => setTimeout(r, 20)); } throw Error('Timed out'); }

// ── existing smoke flow (boots in zh) ──────────────────────────────────────
const w = await boot(); const d = w.document; const click = selector => { const el = d.querySelector(selector); assert.ok(el, selector); el.click(); };
assert.equal(d.querySelector('#guide').hidden, false); click('#guide-skip'); assert.equal(d.querySelector('#guide').hidden, true); assert.equal(w.localStorage.getItem('wattwhere.guide.seen'), '1');
click('#guide-replay'); assert.equal(d.querySelector('#guide').hidden, false); click('#guide-skip');
click('#leaderboard .board-entry'); assert.ok(d.querySelector('.verdict')); assert.equal(d.querySelector('#view-comparison').disabled, true); assert.equal(d.querySelector('.comparison-hint').hidden, false);
const first = d.querySelector('.tile-id').textContent; click('[data-slot="a"]'); click('#save-tile');
click('#leaderboard .board-entry:nth-child(1)');
click('#leaderboard li:nth-child(2) .board-entry'); const second = d.querySelector('.tile-detail .tile-id').textContent; click('[data-slot="b"]'); click('#save-tile');
assert.equal(d.querySelector('#view-comparison').disabled, false);
assert.equal(d.querySelectorAll('#shortlist li').length, 2);
// position-based selectors (language-independent)
click('#shortlist li:nth-child(2) button:nth-child(2)'); // move-up button (2nd child of li)
assert.match(d.querySelector('#shortlist li:first-child').textContent, new RegExp(second));
click('#shortlist li:first-child button:last-child'); // remove button (last child of li)
assert.equal(d.querySelectorAll('#shortlist li').length, 1); click('#save-tile');
const before = d.querySelector('#leaderboard').textContent; const slider = d.querySelector('#weight-energy'); slider.value = '100'; slider.dispatchEvent(new w.Event('input', { bubbles: true })); await wait(() => d.querySelector('#leaderboard').textContent !== before);
click('[data-mode="ev"]'); await wait(() => !d.querySelector('#mode-recalculation').hidden && d.querySelector('#shortlist-mode').textContent.includes('EV'));
assert.match(d.querySelector('#comparison').textContent, new RegExp(first)); assert.match(d.querySelector('#comparison').textContent, new RegExp(second)); assert.match(d.querySelector('#mode-recalculation').textContent, /Δ/);
click('#share-view'); await wait(() => copied.includes('#view=')); const restored = await boot(new URL(copied).hash); assert.equal(restored.document.querySelector('[data-mode="ev"]').getAttribute('aria-pressed'), 'true'); assert.equal(restored.document.querySelectorAll('#shortlist li').length, 2); assert.ok(restored.document.querySelector('.verdict')); assert.equal(restored.document.querySelector('.tile-detail .tile-id').textContent, second);
assert.ok(d.querySelector('#reset-view')); click('#reset-view');
console.log('PASS smoke: guide, verdict, comparison, mode recalculation, weights, share restore, shortlist, disabled feedback, reset view');
w.close(); restored.close();

// ── i18n cases ─────────────────────────────────────────────────────────────
// toggle: EN → Chinese labels flip to English
const wi = await boot(); const di = wi.document;
const atlasTitle = () => di.querySelector('#map-title').textContent;
const verdictText = () => di.querySelector('.verdict')?.textContent ?? '';
const guideText = () => di.querySelector('#guide-text').textContent;
// verify booted in zh
assert.equal(di.querySelector('.lang-btn[data-lang="zh"]').getAttribute('aria-pressed'), 'true');
assert.match(atlasTitle(), /地图集|爱尔兰/);
// click a tile to get a verdict
di.querySelector('#leaderboard .board-entry').click();
assert.ok(verdictText().length > 0);
// show guide
di.querySelector('#guide-replay').click();
assert.ok(guideText().includes('/ 5 ·'));
// click EN toggle
di.querySelector('.lang-btn[data-lang="en"]').click();
assert.equal(di.querySelector('.lang-btn[data-lang="en"]').getAttribute('aria-pressed'), 'true');
assert.match(atlasTitle(), /Ireland|atlas/i);
assert.ok(verdictText().includes('Score') || verdictText().includes('Excellent') || verdictText().includes('Viable') || verdictText().includes('Weak') || verdictText().includes('Excluded'));
assert.ok(guideText().includes('/ 5 ·'));
// click 中文 toggle → back to Chinese
di.querySelector('.lang-btn[data-lang="zh"]').click();
assert.match(atlasTitle(), /地图集|爱尔兰/);
// executive summary lines switch language
const execSection = di.querySelector('.executive-summary');
assert.ok(execSection, 'executive summary present');
const execText = execSection.textContent;
assert.ok(execText.includes('总分') || execText.includes('分数') || execText.includes('/100'), 'exec summary contains zh content');
// toggle to EN and check exec summary
di.querySelector('.lang-btn[data-lang="en"]').click();
const execTextEn = di.querySelector('.executive-summary').textContent;
assert.ok(execTextEn.includes('scores') || execTextEn.includes('/100 overall'), 'exec summary contains en content');
wi.close();

// toggle visible on tour route
const wt = await boot('#/tour');
assert.ok(wt.document.querySelector('.lang-btn[data-lang="en"]'), 'EN toggle on tour page');
assert.ok(wt.document.querySelector('.lang-btn[data-lang="zh"]'), '中文 toggle on tour page');
wt.close();

// persistence: boot with lang=en stored → English
const wp = await boot('', { lang: 'en' });
assert.match(wp.document.querySelector('#map-title').textContent, /Ireland|atlas/i);
wp.close();

// auto-detect zh-CN → Chinese
const wz = await boot('', { lang: null, navLang: 'zh-CN' });
await wait(() => wz.document.querySelectorAll('#leaderboard .board-entry').length > 0);
assert.match(wz.document.querySelector('#map-title').textContent, /地图集|爱尔兰/);
wz.close();

// auto-detect en-US → English
const we = await boot('', { lang: null, navLang: 'en-US' });
await wait(() => we.document.querySelectorAll('#leaderboard .board-entry').length > 0);
assert.match(we.document.querySelector('#map-title').textContent, /Ireland|atlas/i);
we.close();

console.log('PASS i18n: toggle, persistence, auto-detect, exec summary');
