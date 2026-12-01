// Rank-alert notifications in the language the browser used when it turned
// alerts on, from the site's own translations (alerts.push.* keys).
import cs from '../tools/shared/locales/cs.js';
import de from '../tools/shared/locales/de.js';
import en from '../tools/shared/locales/en.js';
import es from '../tools/shared/locales/es.js';
import fr from '../tools/shared/locales/fr.js';
import it from '../tools/shared/locales/it.js';
import pl from '../tools/shared/locales/pl.js';
import ro from '../tools/shared/locales/ro.js';
import tr from '../tools/shared/locales/tr.js';
import uk from '../tools/shared/locales/uk.js';
import { flag } from '../tools/shared/appstore/country-codes.js';

const LOCALES = { en, uk, de, es, it, fr, ro, pl, cs, tr };
export const LANG_CODES = Object.keys(LOCALES);
const SHOWN = 8; // countries listed in a daily summary before "+N more"

function translator(lang) {
  const strings = LOCALES[lang] ?? en;
  const plurals = new Intl.PluralRules(lang);
  const t = (key, vars = {}) => {
    let v = strings[key] ?? en[key];
    if (typeof v === 'object') v = v[plurals.select(vars.n ?? 0)] ?? v.other;
    return v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  };
  let names;
  try {
    names = new Intl.DisplayNames([lang, 'en'], { type: 'region' });
  } catch {}
  const country = (code) => `${flag(code)} ${names?.of(code.toUpperCase()) ?? code.toUpperCase()}`;
  return { t, country };
}

const link = (w, genre) =>
  `/app-ranking/?${new URLSearchParams({ [w.store === 'play' ? 'play' : 'id']: w.app, country: w.country, genre, chart: w.chart })}`;
// The chart's length: the App Store's public charts list 100, Google Play's 200.
const top = (w) => (w.store === 'play' ? 200 : 100);

export const texts = {
  // event: { kind: enter | leave | best | up | down, scope: cat | all, rank, was? }
  hourly(w, event) {
    const { t, country } = translator(w.lang);
    const overall = event.scope === 'all' || w.genre === 'all';
    const where = t('rank.where', {
      genre: overall ? t('rank.allAppsTitle') : w.genre_name,
      chart: t(`rank.chart.${w.chart}`),
      country: country(w.country),
    });
    const vars = { app: w.name, rank: event.rank, was: event.was, where, n: top(w) };
    return {
      title: t(`alerts.push.${event.kind}`, vars),
      body: t(event.kind === 'up' || event.kind === 'down' ? 'alerts.push.moveBody' : event.kind === 'leave' ? 'alerts.push.leaveBody' : 'alerts.push.body', vars),
      icon: w.icon,
      url: link(w, overall ? 'all' : w.genre),
      tag: `rank-${w.app}`,
    };
  },

  // entered: [{ country, rank }] best first; left: [{ country, rank }]
  daily(w, entered, left) {
    const { t } = translator(w.lang);
    const list = (items, withRank) => {
      const shown = items.slice(0, SHOWN).map((x) => (withRank ? `${flag(x.country)} #${x.rank}` : flag(x.country)));
      if (items.length > SHOWN) shown.push(t('alerts.push.more', { n: items.length - SHOWN }));
      return shown.join(' ');
    };
    const lines = [];
    if (entered.length) lines.push(t('alerts.push.dailyIn', { list: list(entered, true) }));
    if (left.length) lines.push(t('alerts.push.dailyOut', { list: list(left, false) }));
    return {
      title: t('alerts.push.daily', { app: w.name, genre: w.genre === 'all' ? t('rank.allAppsTitle') : w.genre_name, n: top(w) }),
      body: lines.join('\n'),
      icon: w.icon,
      url: link(w, w.genre),
      tag: `rank-${w.app}-daily`,
    };
  },
};
