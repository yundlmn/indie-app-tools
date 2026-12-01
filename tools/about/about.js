import APPS from '../shared/apps.json';
import { t } from '../shared/i18n.js';
import { DEVELOPER, SITE } from '../shared/tools.js';
import '../shared/site.js';
import '../home.css';
import './about.css';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};

// The apps: the App Store ones (apps.json), then upcoming ones from tools.js.
$('#about-apps').replaceChildren(
  ...APPS.apps.map((app) =>
    el(
      'a',
      { className: 'about-app', href: app.url, target: '_blank', rel: 'noopener' },
      el('img', { src: app.icon, alt: '', width: 56, height: 56, loading: 'lazy' }),
      el('span', {}, el('strong', {}, app.name), el('small', {}, app.tagline), el('em', {}, `${t('common.viewStore')} ↗`)),
    ),
  ),
  ...(DEVELOPER.upcoming ?? []).map((app) =>
    el(
      app.url ? 'a' : 'div',
      { className: 'about-app is-soon', ...(app.url ? { href: app.url, target: '_blank', rel: 'noopener' } : {}) },
      app.icon
        ? el('img', { src: app.icon, alt: '', width: 56, height: 56, loading: 'lazy' })
        : el('span', { className: 'about-app-blank', ariaHidden: 'true' }, '>_'),
      el(
        'span',
        {},
        el('strong', {}, app.name),
        el('small', {}, t(`about.app.${app.id}`)),
        el('em', {}, app.url ? `${t('about.comingSoon')} · ${new URL(app.url).host} ↗` : t('about.comingSoon')),
      ),
    ),
  ),
);

$('#about-links').replaceChildren(
  el('li', {}, el('a', { href: APPS.developer.url, target: '_blank', rel: 'noopener' }, `${t('about.appStore')} ↗`)),
  el('li', {}, el('a', { href: DEVELOPER.linkedin, target: '_blank', rel: 'noopener' }, 'LinkedIn ↗')),
  el('li', {}, el('a', { href: DEVELOPER.threads, target: '_blank', rel: 'noopener' }, 'Threads ↗')),
  el('li', {}, el('a', { href: SITE.repo, target: '_blank', rel: 'noopener' }, 'GitHub ↗')),
);
