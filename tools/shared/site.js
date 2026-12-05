// Every page: fills <header class="site-header"> (logo, tool switcher, links)
// and adds the footer with the developer's apps (apps.json, see
// scripts/fetch-apps.mjs).
import APPS from './apps.json';
import { ACCENTS, currentAccent, setAccent } from './accent.js';
import { LANGS, lang, langLabel, langUrl, t } from './i18n.js';
import { DEVELOPER, SITE, TOOLS } from './tools.js';
import './stats.js';
import './site.css';

const here = location.pathname.split('/').filter(Boolean)[0] ?? '';
const header = document.querySelector('.site-header');

// The >_ prompt (public/logo.svg), plus a hidden eye and grin: hovering the
// logo turns it into a winking face (see .site-logo in site.css).
const LOGO = `<svg class="logo-mark" viewBox="0 0 64 64" fill="none" aria-hidden="true">
  <rect width="64" height="64" rx="14" fill="#0f1114"/>
  <rect x="1" y="1" width="62" height="62" rx="13" stroke="currentColor" stroke-opacity="0.45" stroke-width="2"/>
  <path class="logo-chevron" d="M15 22 L27 32 L15 42" stroke="currentColor" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>
  <rect class="logo-cursor" x="31" y="39" width="18" height="5.5" rx="2.75" fill="#e6e8eb"/>
  <circle class="logo-eye" cx="42" cy="25.5" r="4.6" fill="currentColor"/>
  <path class="logo-grin" d="M20 41 Q32 48.5 45 38.5" pathLength="1" stroke="#e6e8eb" stroke-width="5.5" stroke-linecap="round"/>
</svg>`;

const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};

if (header) {
  const logo = el('a', { className: 'site-logo', href: '/', title: SITE.name });
  logo.innerHTML = LOGO;
  logo.append(el('span', {}, el('b', {}, '~/'), 'indie-app-tools'));
  const nav = el(
    'nav',
    { className: 'site-nav', ariaLabel: 'Tools' },
    ...TOOLS.map((tool) => {
      if (tool.status !== 'live') return el('span', { title: t('site.soonTitle', { name: tool.name }) }, tool.id, el('small', {}, t('site.soon')));
      const a = el('a', { href: `/${tool.id}/`, title: tool.name }, tool.id);
      if (tool.id === here) a.setAttribute('aria-current', 'page');
      return a;
    }),
  );
  // About and GitHub, where there's room (site.css hides them first when the
  // header gets narrow; they're in the footer too).
  const links = el('div', { className: 'site-links' });
  const about = el('a', { href: '/about/' }, t('site.about'));
  if (here === 'about') about.setAttribute('aria-current', 'page');
  links.append(about, el('a', { href: SITE.repo, target: '_blank', rel: 'noopener' }, 'github ↗'));
  header.replaceChildren(logo, nav, links, languageMenu());
}

// The language menu: the current code, opening a list of the languages in
// their own names. Plain links (?lang=…), so it works without JavaScript
// state and search engines can follow them.
function languageMenu() {
  const menu = el('details', { className: 'site-lang' });
  menu.append(
    el('summary', { title: t('site.language'), ariaLabel: t('site.language') }, langLabel(lang)),
    el(
      'ul',
      {},
      ...LANGS.map(([code, name]) => {
        const a = el('a', { href: langUrl(code), lang: code, hreflang: code }, el('b', {}, langLabel(code)), name);
        if (code === lang) a.setAttribute('aria-current', 'true');
        return el('li', {}, a);
      }),
    ),
  );
  // Close when clicking elsewhere or pressing Escape.
  document.addEventListener('click', (e) => {
    if (menu.open && !menu.contains(e.target)) menu.open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.open) {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });
  return menu;
}

// "Brought to you by", the apps (icon, name, tagline) and the repo link.
const footer = el('footer', { className: 'site-footer', id: 'site-footer' });
const byline = el('p', { className: 'site-byline' }, `${t('site.broughtBy')} `);
// The name as written in the page's language (about.name; Ukrainian: Юлій Нудельман).
byline.append(el('a', { href: '/about/' }, (DEVELOPER.name && t('about.name')) || APPS.developer.name || t('site.someone')));
// The accent colour dots open the footer, above the byline.
footer.append(el('div', { className: 'site-accent' }, accentPicker()), byline);
if (APPS.apps.length) {
  footer.append(
    el(
      'ul',
      { className: 'site-apps' },
      ...APPS.apps.map((app) =>
        el(
          'li',
          {},
          el(
            'a',
            { href: app.url, target: '_blank', rel: 'noopener' },
            el('img', { src: app.icon, alt: '', width: 40, height: 40, loading: 'lazy' }),
            el('span', {}, el('strong', {}, app.name), el('small', {}, app.tagline)),
          ),
        ),
      ),
    ),
  );
}
footer.append(
  el(
    'p',
    { className: 'site-legal' },
    el('b', {}, 'exit 0'),
    ` · ${t('site.license')} · `,
    el('a', { href: '/privacy/' }, t('site.privacy')),
    ' · ',
    el('a', { href: SITE.repo, target: '_blank', rel: 'noopener' }, t('site.source')),
  ),
);
document.body.append(footer);

// An app icon that fails to load (stores sometimes refuse when many are asked
// for at once) becomes a plain tile instead of a broken-image symbol.
const ICON_FALLBACK =
  'data:image/svg+xml,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1c1f24"/><rect x="20" y="20" width="24" height="24" rx="6" fill="#2c3037"/></svg>');
document.addEventListener(
  'error',
  (e) => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.src !== ICON_FALLBACK && /mzstatic\.com|googleusercontent\.com/.test(img.src)) img.src = ICON_FALLBACK;
  },
  true,
);

// ---------- accent colour: dots at the top of the footer ----------
function accentPicker() {
  const picker = el('span', { className: 'accent-picker', role: 'radiogroup', ariaLabel: t('site.accent') });
  const sync = () => picker.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.accent === currentAccent())));
  for (const [name, { hex }] of Object.entries(ACCENTS)) {
    const dot = el('button', { type: 'button', className: 'accent-dot', title: t(`site.accent.${name}`), ariaLabel: t(`site.accent.${name}`) });
    dot.dataset.accent = name;
    dot.setAttribute('role', 'radio');
    dot.style.setProperty('--dot', hex);
    dot.addEventListener('click', () => {
      setAccent(name);
      sync();
    });
    picker.append(dot);
  }
  sync();
  return picker;
}

// ---------- back to top: appears once the page is scrolled a screen down ----------
const toTop = el('button', { type: 'button', className: 'to-top', title: t('site.toTop'), ariaLabel: t('site.toTop') });
// An SVG, not a ↑ glyph: text arrows sit by font metrics (and fall back to
// other fonts on iOS), so they never quite centre in the square.
toTop.innerHTML =
  '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5"/></svg>';
toTop.addEventListener('click', () => scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
document.body.append(toTop);
const syncToTop = () => toTop.classList.toggle('is-shown', scrollY > innerHeight * 0.8);
addEventListener('scroll', syncToTop, { passive: true });
syncToTop();

