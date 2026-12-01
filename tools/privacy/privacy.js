import { lang, t } from '../shared/i18n.js';
import { SITE } from '../shared/tools.js';
import '../shared/site.js';
import '../home.css';

// When this page last changed.
const UPDATED = new Date(2026, 11, 1);

document.querySelector('#repo').href = SITE.repo;
document.querySelector('#updated').textContent = t('privacy.updated', {
  date: UPDATED.toLocaleDateString(lang, { month: 'long', year: 'numeric' }),
});
