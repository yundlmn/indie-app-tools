import { lang, t } from '../../shared/i18n.js';
import '../../shared/site.js';
import { lookupApp, parseAppInput, pool, SEARCH_LIMIT, searchApps } from '../../shared/appstore/apple.js';
import { byName, countryName, flag, isAllowed } from '../../shared/appstore/countries.js';
import { errorText, exampleLine } from '../../shared/appstore/ui.js';
import { looksLikePlay, lookupPlayApp, parsePlayInput, playCategoryName, searchPlay } from '../../shared/playstore/google.js';
import { trackEvent } from '../../shared/stats.js';
import '../../shared/tool.css';
import './style.css';

const $ = (s) => document.querySelector(s);
const MAX_KEYWORDS = 30;

// results: [{ keyword, position (1-based or null), apps (search results), before }]
// platform: 'apple' or 'play'. Google Play's web search shows only its first
// 20–30 results (and no rating counts), so positions there stop at that.
const state = { platform: 'apple', app: null, country: 'us', results: [], open: new Set() };
let busy = false;
const isPlay = () => state.platform === 'play';
// How far a keyword's results were checked: Apple's 200, or what Google Play returned.
const reach = (r) => (isPlay() ? r.apps.length : SEARCH_LIMIT);

// ---------- platform ----------
const PLAY_EXAMPLE = {
  id: 'com.duolingo',
  name: 'Duolingo',
  url: 'https://play.google.com/store/apps/details?id=com.duolingo',
  country: 'us',
  keywords: ['learn spanish', 'language learning', 'learn english', 'duolingo'],
};
function setPlatform(p) {
  state.platform = p;
  $('#platform').querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.platform === p));
  $('#app-input').placeholder = p === 'play' ? 'https://play.google.com/store/apps/details?id=com.example.app' : 'https://apps.apple.com/…/id123456789';
  $('#footnote').textContent = t(p === 'play' ? 'aso.footnotePlay' : 'aso.footnote');
  exampleLine(
    $('#example'),
    (ex) => {
      $('#app-input').value = ex.url;
      openApp(ex.id, ex.country, { keywords: ex.keywords.join('\n'), run: true });
    },
    p === 'play' ? PLAY_EXAMPLE : undefined,
  );
}
$('#platform').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b && !busy) setPlatform(b.dataset.platform);
});

// ---------- lookup ----------
$('#lookup').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('#app-input').value;
  // A Play link or package name switches to Google Play by itself, and an App Store link back.
  if (looksLikePlay(text)) setPlatform('play');
  else if (parseAppInput(text)) setPlatform('apple');
  const parsed = isPlay() ? parsePlayInput(text) : parseAppInput(text);
  if (!parsed) return showError(t('rev.pasteError'));
  openApp(parsed.id, parsed.country ?? null);
});

// Google Play's app details, shaped like Apple's (see lookupApp in apple.js).
async function lookupPlay(id) {
  const p = await lookupPlayApp(id, 'en');
  return { ...p, genres: [{ id: p.genre, name: playCategoryName(p.genre) }], store: 'us' };
}

function showError(msg) {
  $('#error').textContent = msg;
  $('#error').hidden = !msg;
}

async function openApp(id, country, { keywords = null, run = false } = {}) {
  showError('');
  // Stores outside the list (see countries.js) open the US store instead.
  if (country && !isAllowed(country)) country = null;
  const btn = $('#lookup-btn');
  btn.disabled = true;
  btn.textContent = t('common.loading');
  try {
    const app = isPlay() ? await lookupPlay(id) : await lookupApp(id, country ?? 'us');
    state.app = app;
    state.results = [];
    state.open = new Set();
    renderApp();
    $('#country').replaceChildren(...byName().map((c) => new Option(`${flag(c)} ${countryName(c)}`, c)));
    $('#country').value = country ?? (isAllowed(app.store) ? app.store : 'us');
    const suggestions = suggestKeywords(app);
    renderSuggestions(suggestions);
    $('#keywords').value = keywords ?? '';
    updateCount();
    $('#results-panel').hidden = true;
    $('#result').hidden = false;
    if (run && parseKeywords().length) await check();
  } catch (err) {
    showError(!isPlay() ? errorText(err) : err?.code === 'notFound' ? t('rev.playNotFound') : t('rev.playError', { error: err?.message ?? err }));
  } finally {
    btn.disabled = false;
    btn.textContent = t('aso.load');
  }
}

function renderApp() {
  const a = state.app;
  const rating = a.rating ? ` · ★ ${a.rating.toFixed(1)} (${a.ratings})` : '';
  $('#app-card').innerHTML = `
    <img alt="" width="72" height="72" />
    <div><strong></strong><span></span></div>
    <a target="_blank" rel="noopener"></a>`;
  $('#app-card img').src = a.icon;
  $('#app-card strong').textContent = a.name;
  $('#app-card span').textContent = `${a.developer} · ${a.genres.map((g) => g.name).join(', ')}${rating}`;
  $('#app-card a').href = a.url;
  $('#app-card a').textContent = t(isPlay() ? 'rev.viewPlay' : 'common.viewStore');
}

// ---------- keywords ----------
function parseKeywords() {
  const seen = new Set();
  return $('#keywords')
    .value.split(/[\n,]+/)
    .map((k) => k.trim().toLowerCase().replace(/\s+/g, ' '))
    .filter((k) => k && !seen.has(k) && seen.add(k))
    .slice(0, MAX_KEYWORDS);
}

function updateCount() {
  const n = parseKeywords().length;
  $('#kw-count').textContent = `${n} / ${MAX_KEYWORDS}`;
  $('#run').disabled = !n || busy;
}
$('#keywords').addEventListener('input', updateCount);

// Ideas from the app's own listing: the phrase after the colon in its name
// ("AI Money Manager"), its two-word parts, and the words its name and
// description use most.
const STOP = new Set(
  'the and for you your with app apps from that this are can all our has have will into more any get not but its also use using what when where which how who one new best free just make makes keep every each more most than then them they their there here been were was over only very much many such like about after before while out off way waiting works work need needs want wants help helps start find even still always never right ever'.split(' '),
);
function suggestKeywords(app) {
  const ideas = [];
  const [, ...rest] = app.name.split(/[:–—-]/);
  const subtitle = rest.join(' ').trim().toLowerCase();
  if (subtitle) {
    ideas.push(subtitle);
    const words = subtitle.split(/\s+/).filter((w) => w.length > 1);
    for (let i = 0; i < words.length - 1; i++) ideas.push(`${words[i]} ${words[i + 1]}`);
  }
  // Name words count double; description words need to come up at least twice.
  const text = `${app.name} ${app.name} ${app.description}`.toLowerCase();
  const counts = new Map();
  for (const w of text.match(/(?<![\p{L}'’])\p{L}[\p{L}-]{3,}(?![\p{L}'’])/gu) ?? []) {
    if (!STOP.has(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  ideas.push(
    ...[...counts]
      .filter(([, n]) => n >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([w]) => w),
  );
  return [...new Set(ideas)].slice(0, 12);
}

function renderSuggestions(list) {
  const box = $('#suggest');
  box.replaceChildren();
  if (!list.length) return;
  box.append(Object.assign(document.createElement('span'), { className: 'hint', textContent: t('aso.fromListing') }));
  for (const k of list) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = `+ ${k}`;
    b.addEventListener('click', () => {
      const current = parseKeywords();
      if (!current.includes(k)) $('#keywords').value = [...current, k].join('\n');
      b.disabled = true;
      updateCount();
    });
    box.append(b);
  }
}

// ---------- checking ----------
$('#run').addEventListener('click', () => check());
$('#country').addEventListener('change', () => {
  if (state.results.length) check();
});

async function check() {
  const keywords = parseKeywords();
  if (busy || !keywords.length || !state.app) return;
  busy = true;
  updateCount();
  const { app } = state;
  const country = $('#country').value;
  syncUrl(keywords, country);
  const bar = $('#progress');
  bar.classList.add('is-on');
  bar.firstElementChild.style.width = '0%';
  const play = isPlay();
  const results = await pool(
    keywords,
    play ? 2 : 4,
    async (keyword) => {
      const apps = play ? await searchPlay(keyword, country) : await searchApps(keyword, country);
      const i = apps.findIndex((a) => a.id === app.id);
      return { keyword, position: i >= 0 ? i + 1 : null, apps };
    },
    (done, total) => (bar.firstElementChild.style.width = `${(done / total) * 100}%`),
  );
  busy = false;
  updateCount();
  bar.classList.remove('is-on');
  if (state.app !== app) return;
  state.country = country;
  trackEvent('keywords', keywords.length);
  state.results = results.map((r, i) => (r?.error ? { keyword: keywords[i], error: r.error } : { ...r, before: record(app.id, country, r) }));
  state.open = new Set();
  renderResults();
}

// ---------- change since the last check (kept in this browser) ----------
const HISTORY_KEY = 'app-aso:history';

// Saves this check (replacing one from the last hour) and returns the most
// recent earlier check from another day, if any.
function record(id, country, { keyword, position }) {
  let all = {};
  try {
    all = JSON.parse(localStorage.getItem(HISTORY_KEY) || '{}');
  } catch {}
  const key = `${id}|${country}|${keyword}`;
  const list = all[key] ?? [];
  const now = Date.now();
  if (list.length && now - list.at(-1).t < 3600e3) list.pop();
  const today = new Date().toDateString();
  const before = [...list].reverse().find((e) => new Date(e.t).toDateString() !== today) ?? null;
  list.push({ t: now, position });
  all[key] = list.slice(-60);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(all));
  } catch {}
  return before;
}

function change(r) {
  const { position, before } = r;
  if (!before) return { text: t('aso.new'), cls: 'flat' };
  if (!before.position && !position) return { text: '—', cls: 'flat' };
  if (!before.position) return { text: t('aso.inTop', { n: reach(r) }), cls: 'up' };
  if (!position) return { text: t('aso.out', { was: before.position }), cls: 'down' };
  if (position === before.position) return { text: '=', cls: 'flat' };
  const d = before.position - position;
  return d > 0 ? { text: `▲ ${d}`, cls: 'up' } : { text: `▼ ${-d}`, cls: 'down' };
}

// ---------- results ----------
const compact = new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 });

// Median rating count of the top 10: how established the competition is.
// (Google Play's search results don't include rating counts.)
function competition(apps) {
  if (apps.some((a) => a.ratings == null)) return null;
  const counts = apps
    .slice(0, 10)
    .map((a) => a.ratings)
    .sort((a, b) => a - b);
  if (!counts.length) return null;
  const mid = Math.floor(counts.length / 2);
  return counts.length % 2 ? counts[mid] : Math.round((counts[mid - 1] + counts[mid]) / 2);
}

const tier = (p) => (!p ? 'none' : p <= 10 ? 'top' : p <= 50 ? 'mid' : 'low');

function renderResults() {
  const ok = state.results.filter((r) => !r.error);
  const found = ok.filter((r) => r.position);
  $('#results-panel').hidden = false;
  const top10 = found.filter((r) => r.position <= 10).length;
  $('#results-title').textContent = t('aso.resultsTitle', { country: `${flag(state.country)} ${countryName(state.country)}` });
  $('#results-meta').textContent = t('aso.meta', { found: found.length, total: ok.length }) + (top10 ? t('aso.metaTop', { n: top10 }) : '');
  const rows = [];
  for (const r of state.results) {
    const tr = document.createElement('tr');
    tr.className = 'kw-row';
    tr.tabIndex = 0;
    if (r.error) {
      tr.innerHTML = `<td class="kw"></td><td colspan="4" class="hint"></td>`;
      tr.lastElementChild.textContent = t('aso.couldNotCheck', { error: errorText(r.error) });
      tr.querySelector('.kw').textContent = r.keyword;
      rows.push(tr);
      continue;
    }
    const c = change(r);
    const comp = competition(r.apps);
    tr.innerHTML = `
      <td class="kw"></td>
      <td><span class="pos pos-${tier(r.position)}"></span></td>
      <td class="hide-sm"><span class="delta ${c.cls}"></span></td>
      <td><span class="tops"></span></td>
      <td class="hide-sm num"></td>`;
    tr.querySelector('.kw').textContent = r.keyword;
    tr.querySelector('.pos').textContent = r.position ? `#${r.position}` : `>${reach(r)}`;
    tr.querySelector('.delta').textContent = c.text;
    tr.querySelector('.tops').append(
      ...r.apps.slice(0, 3).map((a) => {
        const img = document.createElement('img');
        img.src = a.icon;
        img.alt = a.name;
        img.title = a.name;
        img.width = img.height = 26;
        img.loading = 'lazy';
        if (a.id === state.app.id) img.className = 'is-you';
        return img;
      }),
    );
    tr.querySelector('.num').textContent = comp == null ? '—' : compact.format(comp);
    const toggle = () => {
      if (state.open.has(r.keyword)) state.open.delete(r.keyword);
      else state.open.add(r.keyword);
      renderResults();
    };
    tr.addEventListener('click', toggle);
    tr.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle()));
    tr.classList.toggle('is-open', state.open.has(r.keyword));
    rows.push(tr);
    if (state.open.has(r.keyword)) rows.push(detailRow(r));
  }
  $('#kw-rows').replaceChildren(...rows);
}

// The top 10 for a keyword, with the app highlighted (or its position below).
function detailRow(r) {
  const tr = document.createElement('tr');
  tr.className = 'kw-detail';
  const td = document.createElement('td');
  td.colSpan = 5;
  const ol = document.createElement('ol');
  ol.className = 'top10';
  for (const [i, a] of r.apps.slice(0, 10).entries()) {
    const li = document.createElement('li');
    li.classList.toggle('is-you', a.id === state.app.id);
    li.innerHTML = '<span class="n"></span><img alt="" width="32" height="32" loading="lazy" /><span class="nm"><strong></strong><small></small></span>';
    li.querySelector('.n').textContent = i + 1;
    li.querySelector('img').src = a.icon;
    li.querySelector('strong').textContent = a.name;
    const rated = a.ratings != null ? (a.ratings ? t('aso.ratings', { n: a.ratings, count: compact.format(a.ratings) }) : t('aso.noRatings')) : a.score ? `★ ${a.score.toFixed(1)}` : '';
    li.querySelector('small').textContent = [a.developer, rated].filter(Boolean).join(' · ');
    ol.append(li);
  }
  td.append(ol);
  if (r.position && r.position > 10) {
    td.append(Object.assign(document.createElement('p'), { className: 'hint', textContent: t('aso.yourPos', { pos: r.position, kw: r.keyword }) }));
  } else if (!r.position) {
    td.append(Object.assign(document.createElement('p'), { className: 'hint', textContent: t('aso.notIn', { n: reach(r), kw: r.keyword }) }));
  }
  tr.append(td);
  return tr;
}

// ---------- export and links ----------
$('#csv').addEventListener('click', () => {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    ['keyword', 'position', 'change', 'top_1', 'top_2', 'top_3', 'top10_median_ratings'].join(','),
    ...state.results
      .filter((r) => !r.error)
      .map((r) => [r.keyword, r.position ?? `>${reach(r)}`, change(r).text, ...[0, 1, 2].map((i) => r.apps[i]?.name ?? ''), competition(r.apps) ?? ''].map(cell).join(',')),
  ];
  const url = URL.createObjectURL(new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${state.app.name.split(':')[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-keywords-${state.country}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
});

// ?id=…&country=…&kw=a,b,c opens the app with those keywords and checks them.
function syncUrl(keywords, country) {
  history.replaceState(null, '', `?${new URLSearchParams({ [isPlay() ? 'play' : 'id']: state.app.id, country, kw: keywords.join(',') })}`);
}

const params = new URLSearchParams(location.search);
const linked = params.get('play') ?? params.get('id');
setPlatform(params.get('play') ? 'play' : 'apple');
if (linked) {
  $('#app-input').value = params.get('play') ?? `id${linked}`;
  const kw = params.get('kw');
  openApp(linked, params.get('country'), { keywords: kw ? kw.split(',').join('\n') : null, run: !!kw });
}
