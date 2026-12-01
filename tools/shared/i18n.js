// Interface language. The choice comes from ?lang=… (then remembered), the
// remembered choice, or the browser's languages, falling back to English.
// Only the chosen language's strings are downloaded; English is always there
// as the fallback for anything missing.
//
//   t('ranking.notRanked', { n: 100 })   text by key, {placeholders} filled in;
//                                        a value can be { one, few, many, other }
//                                        plural forms, picked by `n`
//   translate(root)                      fills elements marked in HTML:
//                                        data-i18n="key" (text),
//                                        data-i18n-attr="title:key,placeholder:key"
import en from './locales/en.js';

// [code, name]; the code is ISO 639 (what <html lang> and Intl expect).
export const LANGS = [
  ['en', 'English'],
  ['uk', 'Українська'],
  ['de', 'Deutsch'],
  ['es', 'Español'],
  ['it', 'Italiano'],
  ['fr', 'Français'],
  ['ro', 'Română'],
  ['pl', 'Polski'],
  ['cs', 'Čeština'],
  ['tr', 'Türkçe'],
];
const CODES = LANGS.map(([c]) => c);

// The short label shown in the language menu. Ukrainian's code is "uk",
// which reads as the United Kingdom, so it's shown as UA.
export const langLabel = (code) => (code === 'uk' ? 'UA' : code.toUpperCase());
const STORE_KEY = 'iat:lang';

function chooseLang() {
  const url = new URL(location.href);
  const asked = url.searchParams.get('lang');
  if (asked && CODES.includes(asked)) {
    try {
      localStorage.setItem(STORE_KEY, asked);
    } catch {}
    // Keep shared links clean: the choice is remembered from now on.
    url.searchParams.delete('lang');
    history.replaceState(history.state, '', url);
    return asked;
  }
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (CODES.includes(saved)) return saved;
  } catch {}
  for (const l of navigator.languages ?? [navigator.language]) {
    const base = String(l).toLowerCase().split('-')[0];
    if (CODES.includes(base)) return base;
  }
  return 'en';
}

export const lang = chooseLang();

const LOCALES = import.meta.glob(['./locales/*.js', '!./locales/en.js']);
const strings = lang === 'en' ? en : (await LOCALES[`./locales/${lang}.js`]()).default;
const plurals = new Intl.PluralRules(lang);

export function t(key, vars = {}) {
  let v = strings[key] ?? en[key];
  if (v == null) return key;
  if (typeof v === 'object') v = v[plurals.select(vars.n ?? 0)] ?? v.other;
  return v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

export function translate(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of el.dataset.i18nAttr.split(',')) {
      const [attr, key] = pair.split(':').map((s) => s.trim());
      el.setAttribute(attr, t(key));
    }
  }
}

// Switching reloads the page in the new language (?lang= is remembered).
export function langUrl(code) {
  const url = new URL(location.href);
  url.searchParams.set('lang', code);
  return url.pathname + url.search + url.hash;
}

document.documentElement.lang = lang;
translate();
// Pages hide themselves until translated (see the inline script in each page).
document.documentElement.classList.remove('i18n-pending');
