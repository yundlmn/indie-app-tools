import { lang, t } from '../../shared/i18n.js';
import '../../shared/site.js';
import { pool, searchApps } from '../../shared/appstore/apple.js';
import { byName, countryName, flag, isAllowed } from '../../shared/appstore/countries.js';
import { lookupPlayApp, searchPlay } from '../../shared/playstore/google.js';
import { trackEvent } from '../../shared/stats.js';
import { analyze, daysAgo } from './analyze.js';
import '../../shared/tool.css';
import './style.css';

const $ = (s) => document.querySelector(s);
const TOP = 20;
const EXAMPLES = ['habit tracker', 'mood journal', 'plant care', 'budget planner'];
const HISTORY_KEY = 'niche-research:history';

// platform: 'apple' or 'play'. result: { term, platform, country, apps, analysis }.
const state = { platform: 'apple', result: null };
let busy = false;
const isPlay = () => state.platform === 'play';

const compact = new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 });
const monthYear = new Intl.DateTimeFormat(lang, { month: 'short', year: 'numeric' });

// ---------- platform and form ----------
function setPlatform(p) {
  state.platform = p;
  $('#platform').querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.platform === p));
  $('#footnote').textContent = t(p === 'play' ? 'nr.footnotePlay' : 'nr.footnote');
}
$('#platform').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b && !busy) setPlatform(b.dataset.platform);
});

$('#country').replaceChildren(...byName().map((c) => new Option(`${flag(c)} ${countryName(c)}`, c)));
$('#country').value = 'us';

function renderExamples() {
  const links = EXAMPLES.map((term) => {
    const a = Object.assign(document.createElement('a'), { href: '#', textContent: term });
    a.addEventListener('click', (e) => {
      e.preventDefault();
      $('#term').value = term;
      run();
    });
    return a;
  });
  $('#examples').replaceChildren(`${t('nr.try')} `, ...links.flatMap((a, i) => (i ? [' · ', a] : [a])));
}

$('#lookup').addEventListener('submit', (e) => {
  e.preventDefault();
  run();
});

function showError(msg) {
  $('#error').textContent = msg;
  $('#error').hidden = !msg;
}

// ---------- the analysis ----------
// The top apps for a term, with what the store shares about each. Google
// Play's search has no rating counts or dates, so its top 20 are looked up
// one by one (counts and price; dates aren't public there).
async function topApps(term, country) {
  if (!isPlay()) return (await searchApps(term, country)).slice(0, TOP);
  const found = (await searchPlay(term, country)).slice(0, TOP);
  const details = await pool(found, 3, (a) => lookupPlayApp(a.id, 'en'));
  return found.map((a, i) => {
    const d = details[i]?.error ? null : details[i];
    return {
      ...a,
      url: `https://play.google.com/store/apps/details?id=${a.id}`,
      rating: d?.rating ?? a.score ?? null,
      ratings: d?.ratings ?? null,
      free: d?.free ?? true,
      price: d && !d.free ? '$' : t('common.free'),
    };
  });
}

async function run() {
  const term = $('#term').value.trim();
  if (!term || busy) return;
  const country = $('#country').value;
  showError('');
  busy = true;
  const btn = $('#go');
  btn.disabled = true;
  btn.textContent = t('nr.working');
  try {
    const apps = await topApps(term, country);
    if (!apps.length) throw Object.assign(new Error('none'), { code: 'none' });
    state.result = { term, platform: state.platform, country, apps, analysis: analyze(apps) };
    history.replaceState(null, '', `?${new URLSearchParams({ q: term, store: state.platform, country })}`);
    remember(state.result);
    render();
    trackEvent('niches');
  } catch (err) {
    showError(err.code === 'none' ? t('nr.noApps', { term }) : t('nr.failed', { error: err.message }));
  } finally {
    busy = false;
    btn.disabled = false;
    btn.textContent = t('nr.go');
  }
}

// ---------- rendering ----------
const SIGNALS = ['competition', 'freshness', 'quality', 'newcomers'];

function signalValue(key, m) {
  if (key === 'competition') return m.medianRatings == null ? '—' : compact.format(Math.round(m.medianRatings));
  if (key === 'freshness') return m.stale == null ? '—' : `${m.stale}/10`;
  if (key === 'quality') return m.avgRating == null ? '—' : `★ ${m.avgRating.toFixed(1)}`;
  return m.newcomers == null ? '—' : String(m.newcomers);
}

function render() {
  const { term, country, apps, analysis: a } = state.result;
  $('#result').hidden = false;
  $('#verdict').dataset.level = a.level ?? '';
  $('#score').textContent = a.score ?? '—';
  $('#verdict-title').textContent = t(`nr.level.${a.level}`, { term });
  $('#verdict-sub').textContent = t('nr.verdictSub', { store: isPlay() ? 'Google Play' : 'App Store', country: `${flag(country)} ${countryName(country)}`, n: apps.length });

  $('#signals').replaceChildren(
    ...SIGNALS.map((key) => {
      const v = a.signals[key];
      const card = document.createElement('div');
      card.className = `signal${v == null ? ' is-off' : ''}`;
      card.innerHTML = '<span class="name"></span><strong></strong><span class="bar"><i></i></span><small></small>';
      card.querySelector('.name').textContent = t(`nr.sig.${key}`);
      card.querySelector('strong').textContent = signalValue(key, a.metrics);
      card.querySelector('.bar i').style.width = `${Math.round((v ?? 0) * 100)}%`;
      card.querySelector('small').textContent = v == null ? t('nr.sig.unavailable') : t(`nr.sig.${key}Hint`);
      return card;
    }),
  );

  $('#insights').replaceChildren(
    ...a.insights.map(([key, vars]) =>
      // A rating count is shown abbreviated ("53.4K"), and words agree with
      // that, not the exact number: n is left to pick the "many" form, or the
      // "one" form for a count of exactly 1.
      Object.assign(document.createElement('li'), {
        textContent: t(key, vars.ratings == null ? vars : { count: compact.format(vars.ratings), ...(vars.ratings === 1 && { n: 1 }) }),
      }),
    ),
  );

  $('#table-title').textContent = t('nr.tableTitle', { term });
  $('#apps').replaceChildren(
    ...apps.map((app, i) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td class="pos"></td><td><a class="app" target="_blank" rel="noopener"><img alt="" width="32" height="32" loading="lazy" /><span><strong></strong><small></small></span></a></td>
        <td class="num"></td><td class="num"></td><td class="num hide-sm"></td><td class="num hide-sm"></td><td class="num hide-sm"></td>`;
      const c = tr.children;
      c[0].textContent = i + 1;
      tr.querySelector('a').href = app.url;
      tr.querySelector('img').src = app.icon;
      tr.querySelector('strong').textContent = app.name;
      tr.querySelector('small').textContent = app.developer;
      c[2].textContent = app.rating ? `★ ${app.rating.toFixed(1)}` : '—';
      c[3].textContent = app.ratings == null ? '—' : compact.format(app.ratings);
      c[4].textContent = app.released ? monthYear.format(new Date(app.released)) : '—';
      c[5].textContent = app.updated ? monthYear.format(new Date(app.updated)) : '—';
      const days = daysAgo(app.updated, Date.now());
      c[5].classList.toggle('is-stale', days > 365);
      if (days > 365) c[5].title = t('nr.staleTitle');
      c[4].classList.toggle('is-new', daysAgo(app.released, Date.now()) < 548);
      c[6].textContent = app.free ? t('common.free') : app.price;
      return tr;
    }),
  );
  $('#result').scrollIntoView({ block: 'start', behavior: 'smooth' });
}

// ---------- your niches (kept in this browser) ----------
function readHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
  } catch {
    return [];
  }
}

function remember({ term, platform, country, analysis }) {
  const list = readHistory().filter((h) => !(h.term === term && h.platform === platform && h.country === country));
  list.unshift({ term, platform, country, score: analysis.score, median: analysis.metrics.medianRatings, t: Date.now() });
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {}
  renderHistory();
}

const dateShort = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' });
function renderHistory() {
  const list = readHistory();
  $('#compare').hidden = !list.length;
  $('#history').replaceChildren(
    ...list
      .slice()
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
      .map((h) => {
        const tr = document.createElement('tr');
        tr.tabIndex = 0;
        tr.innerHTML = '<td><strong></strong> <small></small></td><td class="num"><span class="pill"></span></td><td class="num hide-sm"></td><td class="num hide-sm"></td>';
        tr.querySelector('strong').textContent = h.term;
        tr.querySelector('small').textContent = `${h.platform === 'play' ? 'Google Play' : 'App Store'} · ${flag(h.country)}`;
        const pill = tr.querySelector('.pill');
        pill.textContent = h.score ?? '—';
        pill.dataset.level = h.score == null ? '' : h.score >= 60 ? 'good' : h.score >= 35 ? 'fair' : 'hard';
        tr.children[2].textContent = h.median == null ? '—' : compact.format(Math.round(h.median));
        tr.children[3].textContent = dateShort.format(new Date(h.t));
        const open = () => {
          setPlatform(h.platform);
          $('#term').value = h.term;
          $('#country').value = h.country;
          run();
        };
        tr.addEventListener('click', open);
        tr.addEventListener('keydown', (e) => e.key === 'Enter' && open());
        return tr;
      }),
  );
}
$('#clear').addEventListener('click', () => {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {}
  renderHistory();
});

// ---------- CSV ----------
$('#csv').addEventListener('click', () => {
  const { term, country, apps } = state.result;
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = [
    ['rank', 'app', 'developer', 'rating', 'ratings', 'released', 'updated', 'free', 'url'].join(','),
    ...apps.map((a, i) => [i + 1, a.name, a.developer, a.rating ?? '', a.ratings ?? '', a.released ?? '', a.updated ?? '', a.free ? 'yes' : 'no', a.url].map(cell).join(',')),
  ];
  const url = URL.createObjectURL(new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `niche-${term.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${country}.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
});

// ---------- start: ?q=…&store=apple|play&country=… opens a niche ----------
const params = new URLSearchParams(location.search);
setPlatform(params.get('store') === 'play' ? 'play' : 'apple');
renderExamples();
renderHistory();
if (params.get('q')) {
  $('#term').value = params.get('q');
  if (isAllowed(params.get('country'))) $('#country').value = params.get('country');
  run();
}
