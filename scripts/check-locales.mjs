// Checks the interface translations (tools/shared/locales/):
// - every key the code and pages use exists in English
// - every language has exactly the English keys
// - each translation keeps the English {placeholders}
// - plural values cover the forms the language needs (Intl.PluralRules)
// Run: npm run check:locales
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const LOCALES = join(ROOT, 'tools/shared/locales');
const en = (await import(join(LOCALES, 'en.js'))).default;
let problems = 0;
const fail = (msg) => {
  problems++;
  console.log(`✗ ${msg}`);
};

// 1. Keys used in code (t('…'), t(`…`)) and pages (data-i18n, data-i18n-attr).
function files(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === 'locales' ? [] : files(p);
    return /\.(js|html)$/.test(f) ? [p] : [];
  });
}
const used = new Set();
const prefixes = new Set(); // from t(`ar.preset.${id}`) and the like
for (const file of files(join(ROOT, 'tools'))) {
  if (file.endsWith('shared/i18n.js')) continue; // its comments show example keys
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/\bt\('([^']+)'/g)) used.add(m[1]);
  for (const m of src.matchAll(/\bt\(`([^`$]+)\$\{/g)) prefixes.add(m[1]);
  for (const m of src.matchAll(/data-i18n="([^"]+)"/g)) used.add(m[1]);
  for (const m of src.matchAll(/data-i18n-attr="([^"]+)"/g)) for (const pair of m[1].split(',')) used.add(pair.split(':')[1].trim());
}
for (const key of used) if (!(key in en)) fail(`en: missing "${key}" (used in code)`);
// about.app.<id>: descriptions of upcoming apps (DEVELOPER.upcoming), only
// while there are any.
const MAY_BE_EMPTY = ['about.app.'];
for (const p of prefixes) {
  if (!MAY_BE_EMPTY.includes(p) && !Object.keys(en).some((k) => k.startsWith(p))) fail(`en: no keys start with "${p}" (used in code)`);
}

// 2–4. Every other language against English.
const placeholders = (v) =>
  [...new Set((typeof v === 'object' ? Object.values(v).join(' ') : v).match(/\{\w+\}/g) ?? [])].sort().join(' ');
for (const file of readdirSync(LOCALES).filter((f) => f !== 'en.js')) {
  const code = file.replace('.js', '');
  const loc = (await import(join(LOCALES, file))).default;
  const needed = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
  for (const key of Object.keys(en)) {
    if (!(key in loc)) {
      fail(`${code}: missing "${key}"`);
      continue;
    }
    const want = placeholders(en[key]);
    const got = placeholders(loc[key]);
    // A language may drop {n} where its plural form doesn't show the number.
    if (want.replace('{n}', '').trim() !== got.replace('{n}', '').trim()) fail(`${code}: "${key}" has ${got || 'no placeholders'}, English has ${want}`);
    if (typeof en[key] === 'object') {
      if (typeof loc[key] !== 'object') fail(`${code}: "${key}" needs plural forms`);
      else for (const cat of needed) if (!(cat in loc[key]) && cat !== 'zero' && cat !== 'two') fail(`${code}: "${key}" is missing the "${cat}" plural form`);
    }
  }
  for (const key of Object.keys(loc)) if (!(key in en)) fail(`${code}: extra key "${key}"`);
}

console.log(problems ? `\n${problems} problem(s)` : `✓ ${used.size} keys used, all present; every language complete`);
process.exit(problems ? 1 : 0);
