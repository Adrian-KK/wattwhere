import { STRINGS } from '../assets/js/i18n.js';
import { FACTOR_SETS } from '../assets/js/scoring.js';
import { readFile } from 'node:fs/promises';

const appSrc = await readFile(new URL('../assets/js/app.js', import.meta.url), 'utf8');
const htmlSrc = await readFile(new URL('../index.html', import.meta.url), 'utf8');

const used = new Set();

// Collect data-i18n="key" attributes in index.html
for (const m of htmlSrc.matchAll(/data-i18n="([^"]+)"/g)) used.add(m[1]);

const enKeys = new Set(Object.keys(STRINGS.en));
const zhKeys = new Set(Object.keys(STRINGS.zh));
const allKeys = new Set([...enKeys, ...zhKeys]);

// A literal is a plausible full dictionary key when it looks like
// word[.word]* with no leading/trailing dot or hyphen in any segment
// (e.g. 'tile.verdict', 'exec.wind-solar', 'guide.0').
// Fragments from key construction ('mode.', '.label', 'btn.set-', 'ev',
// 'dc') do not match and are ignored here; their families are expanded
// explicitly below.
const SEG = '[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?';
const KEY_RE = new RegExp(`^${SEG}(\\.${SEG})+$`);

// Collect every quoted literal inside every t(...) call in app.js.
// t() is called in several shapes a naive regex misses:
//   t('key') / t('key', { vars }) / t(cond ? 'a' : 'b') / t('prefix.' + x)
// so scan each t( call with balanced parens and take the quoted literals.
function collectTCalls(source) {
  const calls = [];
  let i = 0;
  while (true) {
    const start = source.indexOf('t(', i);
    if (start < 0) break;
    // Only the i18n helper: the char before 't' must not be an identifier
    // char (skips rawText(, element(, get(, set(, etc.).
    const prev = start > 0 ? source[start - 1] : '';
    if (/[\w$]/.test(prev)) { i = start + 2; continue; }
    let depth = 0, j = start + 1, quote = null, escaped = false;
    for (; j < source.length; j++) {
      const ch = source[j];
      if (quote) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === quote) quote = null;
      } else if (ch === "'" || ch === '"' || ch === '`') quote = ch;
      else if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (depth === 0) break; }
    }
    calls.push(source.slice(start + 2, j));
    i = j + 1;
  }
  return calls;
}
for (const call of collectTCalls(appSrc)) {
  for (const m of call.matchAll(/'([^'\n]+)'|"([^"\n]+)"/g)) {
    const literal = m[1] ?? m[2];
    if (KEY_RE.test(literal) || allKeys.has(literal)) used.add(literal);
  }
}

// Expand dynamic factor/metric families from FACTOR_SETS
used.add('factor.overall.label');
for (const [, fset] of Object.entries(FACTOR_SETS)) {
  for (const factor of fset.factors) {
    used.add(`factor.${factor.key}.label`);
    used.add(`factor.${factor.key}.desc`);
    for (const metric of factor.subMetrics) {
      used.add(`metric.${metric.key}.label`);
    }
  }
}

// Expand preset slugs (t('preset.' + slug))
const PRESET_SLUGS = [
  'default',
  'green-energy-first', 'grid-first', 'low-risk-first',
  'traffic-first', 'grid-capacity-first', 'low-cost-first',
];
for (const slug of PRESET_SLUGS) used.add(`preset.${slug}`);

// Expand guide step keys 0–4
for (let i = 0; i <= 4; i++) used.add(`guide.${i}`);

// Expand verdict keys (used via dynamic verdictKey variable)
for (const v of ['excellent', 'viable', 'weak', 'excluded']) used.add(`verdict.${v}`);

// Expand dynamic mode/shortlist keys
for (const suffix of ['dc', 'ev']) {
  used.add(`mode.label.${suffix}`);
  used.add(`shortlist.label.${suffix}`);
  used.add(`shortlist.mode.${suffix}`);
}
// t('mode.' + mode)
used.add('mode.datacentre');
used.add('mode.ev');
// t('btn.set-' + slot)
used.add('btn.set-a');
used.add('btn.set-b');

// Expand tour step keys (data-i18n in HTML uses tour.step.N)
for (let i = 0; i <= 4; i++) used.add(`tour.step.${i}`);

let errors = 0;

for (const key of used) {
  if (!enKeys.has(key)) { console.error(`MISSING en: ${key}`); errors++; }
  if (!zhKeys.has(key)) { console.error(`MISSING zh: ${key}`); errors++; }
}
for (const key of enKeys) {
  if (!used.has(key)) { console.error(`UNUSED en key: ${key}`); errors++; }
}
for (const key of zhKeys) {
  if (!used.has(key)) { console.error(`UNUSED zh key: ${key}`); errors++; }
}

if (errors) { console.error(`i18n FAIL: ${errors} error(s)`); process.exit(1); }
console.log(`i18n OK: ${enKeys.size} keys in en + zh`);
