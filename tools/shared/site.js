// Every page: fills <header class="site-header"> (logo, tool switcher, links)
// and adds the footer with the developer's apps (apps.json, see
// scripts/fetch-apps.mjs).
import APPS from './apps.json';
import { SITE, TOOLS } from './tools.js';
import './site.css';

const here = location.pathname.split('/').filter(Boolean)[0] ?? '';
const header = document.querySelector('.site-header');

const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};

if (header) {
  const logo = el('a', { className: 'site-logo', href: '/', title: SITE.name }, el('img', { src: '/logo.svg', alt: '' }), el('span', {}, el('b', {}, '~/'), 'indie-app-tools'));
  const nav = el(
    'nav',
    { className: 'site-nav', ariaLabel: 'Tools' },
    ...TOOLS.map((t) => {
      if (t.status !== 'live') return el('span', { title: `${t.name}: coming soon` }, t.id, el('small', {}, 'soon'));
      const a = el('a', { href: `/${t.id}/`, title: t.name }, t.id);
      if (t.id === here) a.setAttribute('aria-current', 'page');
      return a;
    }),
  );
  const links = el('div', { className: 'site-links' });
  if (APPS.apps.length) links.append(el('a', { href: '#site-footer' }, 'my-apps'));
  links.append(el('a', { className: 'site-github', href: SITE.repo, target: '_blank', rel: 'noopener' }, 'github ↗'));
  header.replaceChildren(logo, nav, links);
}

// "Brought to you by", the apps (icon, name, tagline) and the repo link.
const footer = el('footer', { className: 'site-footer', id: 'site-footer' });
const byline = el('p', { className: 'site-byline' }, 'Brought to you by ');
byline.append(APPS.developer.name ? el('a', { href: APPS.developer.url, target: '_blank', rel: 'noopener' }, APPS.developer.name) : 'an indie developer');
footer.append(byline);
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
    ' · free & open source (MIT) · ',
    el('a', { href: '/privacy/' }, 'privacy'),
    ' · ',
    el('a', { href: SITE.repo, target: '_blank', rel: 'noopener' }, 'source on github ↗'),
  ),
);
document.body.append(footer);
