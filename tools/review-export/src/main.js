import { lang, t } from '../../shared/i18n.js';
import '../../shared/site.js';
import { fetchReviews, lookupApp, parseAppInput, pool, REVIEW_PAGES } from '../../shared/appstore/apple.js';
import { ALL, MAJOR, byName, countryName, flag, isAllowed } from '../../shared/appstore/countries.js';
import { errorText, exampleLine } from '../../shared/appstore/ui.js';
import { fetchPlayReviews, looksLikePlay, lookupPlayApp, parsePlayInput, PLAY_LANGS, PLAY_MAJOR, PLAY_PAGES } from '../../shared/playstore/google.js';
import { trackEvent } from '../../shared/stats.js';
import '../../shared/tool.css';
import './style.css';

const $ = (s) => document.querySelector(s);
const PAGE = 50; // reviews shown per "Show more"

// platform: 'apple' or 'play'. A "store" is an App Store country, or a
// Google Play language (Google Play groups reviews by language).
// reviews: every review fetched so far. fetched: store → number of reviews.
const state = { platform: 'apple', app: null, reviews: [], fetched: new Map(), stars: new Set(), shown: PAGE };
let busy = false;
const isPlay = () => state.platform === 'play';
const maxPerStore = () => (isPlay() ? PLAY_PAGES * 100 : REVIEW_PAGES * 50);

const langNames = new Intl.DisplayNames([lang, 'en'], { type: 'language' });
const langName = (code) => {
  const name = langNames.of(code) ?? code;
  return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
};
// How a store is shown: "🇩🇪 Germany" or "Deutsch"-style language names.
const storeName = (code) => (isPlay() ? langName(code) : countryName(code));
const storeLabel = (code) => (isPlay() ? langName(code) : `${flag(code)} ${countryName(code)}`);

// ---------- platform ----------
function setPlatform(p) {
  state.platform = p;
  $('#feed-note').hidden = true;
  $('#platform').querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.platform === p));
  $('#app-input').placeholder = p === 'play' ? 'https://play.google.com/store/apps/details?id=com.example.app' : 'https://apps.apple.com/…/id123456789';
  $('#add-store-label').textContent = t(p === 'play' ? 'rev.addLanguage' : 'rev.addStore');
  $('#add-major').textContent = t(p === 'play' ? 'rev.addMajorLangs' : 'rev.addMajor');
  $('#add-all').hidden = p === 'play';
  $('#footnote').textContent = t(p === 'play' ? 'rev.footnotePlay' : 'rev.footnote');
  exampleLine($('#example'), pickExample, p === 'play');
}
function pickExample(ex) {
  $('#app-input').value = ex.url;
  if (isPlay()) openApp(ex.id, null);
  else openApp(ex.id, ex.country);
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

function showError(msg) {
  $('#error').textContent = msg;
  $('#error').hidden = !msg;
}

// store: an App Store country, or (Google Play) a language.
async function openApp(id, store) {
  if (busy) return;
  showError('');
  const play = isPlay();
  // Stores outside the list (see countries.js) open the US store instead.
  if (store && !(play ? store in PLAY_LANGS : isAllowed(store))) store = null;
  const btn = $('#lookup-btn');
  btn.disabled = true;
  btn.textContent = t('common.loading');
  try {
    // Google Play: start with the page's language if Google Play has it, else English.
    const first = play ? (store ?? (lang in PLAY_LANGS ? lang : 'en')) : null;
    const app = play ? await lookupPlayApp(id, first) : await lookupApp(id, store ?? 'us');
    Object.assign(state, { app, reviews: [], fetched: new Map(), stars: new Set(), shown: PAGE });
    if (!play) store = store ?? (isAllowed(app.store) ? app.store : 'us');
    else store = first;
    renderApp();
    const codes = play ? Object.keys(PLAY_LANGS).sort((a, b) => langName(a).localeCompare(langName(b), lang)) : byName();
    $('#country').replaceChildren(...codes.map((c) => new Option(storeLabel(c), c)));
    $('#country').value = store;
    $('#search').value = '';
    $('#sort').value = 'newest';
    $('#result').hidden = false;
    history.replaceState(null, '', `?${new URLSearchParams(play ? { play: app.id, lang: store } : { id: app.id, country: store })}`);
    await fetchCountries([store]);
  } catch (err) {
    showError(play ? playErrorText(err) : errorText(err));
  } finally {
    btn.disabled = false;
    btn.textContent = t('rev.get');
  }
}

function renderApp() {
  const a = state.app;
  const rating = a.rating ? ` · ${t('rev.ratingsFrom', { rating: a.rating.toFixed(1), n: a.ratings })}` : '';
  $('#app-card').innerHTML = `
    <img alt="" width="72" height="72" />
    <div><strong></strong><span></span></div>
    <a target="_blank" rel="noopener"></a>`;
  $('#app-card img').src = a.icon;
  $('#app-card strong').textContent = a.name;
  $('#app-card span').textContent = `${a.developer}${rating}`;
  $('#app-card a').href = a.url;
  $('#app-card a').textContent = t(isPlay() ? 'rev.viewPlay' : 'common.viewStore');
}

function playErrorText(err) {
  if (err?.code === 'notFound') return t('rev.playNotFound');
  return t('rev.playError', { error: err?.message ?? String(err) });
}

// ---------- fetching ----------
async function fetchCountries(codes) {
  const todo = codes.filter((c) => !state.fetched.has(c));
  if (busy || !todo.length) return;
  busy = true;
  const app = state.app;
  const bar = $('#progress');
  bar.classList.add('is-on');
  setButtons(false);
  let done = 0;
  let found = 0;
  const status = () =>
    ($('#fetch-status').textContent =
      todo.length === 1
        ? t('rev.fetchingOne', { country: storeName(todo[0]), reviews: t('rev.nReviews', { n: found }) })
        : t(isPlay() ? 'rev.fetchingManyLangs' : 'rev.fetchingMany', { done, total: todo.length, reviews: t('rev.nReviews', { n: found }) }));
  status();
  const play = isPlay();
  const results = await pool(
    todo,
    play ? 2 : 4,
    async (country) => {
      const reviews = play ? await fetchPlayReviews(app.id, country, () => status()) : await fetchReviews(app.id, country, () => status());
      found += reviews.length;
      return { country, reviews };
    },
    (n, total) => {
      done = n;
      bar.firstElementChild.style.width = `${(n / total) * 100}%`;
      status();
    },
  );
  busy = false;
  setButtons(true);
  bar.classList.remove('is-on');
  if (state.app !== app) return; // another app was opened meanwhile
  let failed = 0;
  for (const r of results) {
    if (r?.error) {
      failed++;
      continue;
    }
    state.fetched.set(r.country, r.reviews.length);
    state.reviews.push(...r.reviews);
  }
  const stores = state.fetched.size;
  $('#fetch-status').textContent =
    t('rev.fetched', { reviews: t('rev.nReviews', { n: state.reviews.length }), stores: t(play ? 'rev.nLanguages' : 'rev.nStores', { n: stores }) }) +
    (failed ? ` · ${t(play ? 'rev.langsFailed' : 'rev.storesFailed', { n: failed })}` : '');
  // Apple's review feed came back empty, so these came from the App Store pages.
  $('#feed-note').hidden = !state.reviews.some((r) => r.source === 'page');
  state.shown = PAGE;
  trackEvent('reviews');
  renderFilters();
  render();
}

function setButtons(on) {
  for (const b of ['#add-major', '#add-all', '#country']) $(b).disabled = !on;
}

$('#country').addEventListener('change', (e) => fetchCountries([e.target.value]));
$('#add-major').addEventListener('click', () => fetchCountries(isPlay() ? PLAY_MAJOR : MAJOR));
$('#add-all').addEventListener('click', () => fetchCountries(ALL));

// ---------- filters ----------
function renderFilters() {
  const countries = [...state.fetched.keys()].filter((c) => state.fetched.get(c) > 0);
  const fc = $('#f-country');
  const keepCountry = fc.value;
  fc.replaceChildren(
    new Option(t(isPlay() ? 'rev.allLanguages' : 'rev.allStores', { n: countries.length }), ''),
    ...countries
      .sort((a, b) => storeName(a).localeCompare(storeName(b)))
      .map((c) => new Option(`${storeLabel(c)} (${state.fetched.get(c)})`, c)),
  );
  fc.value = countries.includes(keepCountry) ? keepCountry : '';
  fc.hidden = countries.length < 2;

  // Versions, newest first.
  const versions = [...new Set(state.reviews.map((r) => r.version).filter(Boolean))].sort((a, b) =>
    b.localeCompare(a, undefined, { numeric: true }),
  );
  const fv = $('#f-version');
  const keepVersion = fv.value;
  fv.replaceChildren(new Option(t('rev.allVersions'), ''), ...versions.map((v) => new Option(`${/^v/i.test(v) ? '' : 'v'}${v}`, v)));
  fv.value = versions.includes(keepVersion) ? keepVersion : '';
}

// Reviews matching everything except the star filter, then with it.
function filtered({ ignoreStars = false } = {}) {
  const q = $('#search').value.trim().toLowerCase();
  const country = $('#f-country').value;
  const version = $('#f-version').value;
  return state.reviews.filter(
    (r) =>
      (!country || r.country === country) &&
      (!version || r.version === version) &&
      (ignoreStars || !state.stars.size || state.stars.has(r.rating)) &&
      (!q || r.title.toLowerCase().includes(q) || r.text.toLowerCase().includes(q) || r.author.toLowerCase().includes(q)),
  );
}

const SORTS = {
  newest: (a, b) => b.date.localeCompare(a.date),
  oldest: (a, b) => a.date.localeCompare(b.date),
  lowest: (a, b) => a.rating - b.rating || b.date.localeCompare(a.date),
  highest: (a, b) => b.rating - a.rating || b.date.localeCompare(a.date),
  helpful: (a, b) => b.helpful - a.helpful || b.date.localeCompare(a.date),
};

for (const id of ['#search', '#f-country', '#f-version', '#sort']) {
  $(id).addEventListener(id === '#search' ? 'input' : 'change', () => {
    state.shown = PAGE;
    render();
  });
}

$('#more').addEventListener('click', () => {
  state.shown += PAGE;
  renderList(sortedView());
});

// ---------- rendering ----------
const sortedView = () => filtered().sort(SORTS[$('#sort').value]);

function render() {
  renderSummary();
  renderList(sortedView());
}

// Average and the 5→1 star breakdown of the reviews in view (before the star
// filter). Clicking a bar filters by that rating.
function renderSummary() {
  const base = filtered({ ignoreStars: true });
  const counts = [5, 4, 3, 2, 1].map((s) => [s, base.filter((r) => r.rating === s).length]);
  const avg = base.length ? base.reduce((sum, r) => sum + r.rating, 0) / base.length : 0;
  $('#avg').innerHTML = base.length
    ? `<strong>${avg.toFixed(2)}</strong><span>${'★'.repeat(Math.round(avg))}${'☆'.repeat(5 - Math.round(avg))}</span><small>${t('rev.nReviews', { n: base.length })}</small>`
    : `<small>${t('rev.noneHere')}</small>`;
  $('#bars').replaceChildren(
    ...counts.map(([stars, n]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'bar';
      b.classList.toggle('is-on', state.stars.has(stars));
      b.title = state.stars.has(stars) ? t('rev.showAll') : t('rev.onlyStars', { n: stars });
      const pct = base.length ? (n / base.length) * 100 : 0;
      b.innerHTML = `<span class="bar-label">${stars}★</span><span class="bar-track"><i style="width:${pct}%"></i></span><span class="bar-count">${n}</span>`;
      b.addEventListener('click', () => {
        if (state.stars.has(stars)) state.stars.delete(stars);
        else state.stars.add(stars);
        state.shown = PAGE;
        render();
      });
      return b;
    }),
  );
  const full = [...state.fetched].filter(([c, n]) => n >= maxPerStore() && !state.reviews.some((r) => r.country === c && r.source === 'page')).map(([c]) => storeName(c));
  $('#summary-note').textContent = full.length
    ? t(isPlay() ? 'rev.limitNotePlay' : 'rev.limitNote', { n: maxPerStore(), countries: full.join(', ') })
    : t('rev.clickBar');
}

const dateFmt = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' });

function renderList(view) {
  $('#count').textContent =
    view.length === state.reviews.length
      ? t('rev.nReviews', { n: view.length })
      : t('rev.countOf', { shown: t('rev.nReviews', { n: view.length }), total: state.reviews.length });
  $('#reviews').replaceChildren(
    ...view.slice(0, state.shown).map((r) => {
      const li = document.createElement('li');
      li.className = `review r${r.rating}`;
      li.innerHTML = `
        <div class="review-top"><span class="stars"></span><strong></strong></div>
        <p></p>
        <div class="review-meta"></div>`;
      li.querySelector('.stars').textContent = '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating);
      li.querySelector('strong').textContent = r.title;
      li.querySelector('p').textContent = r.text;
      const who = isPlay() ? `${langName(r.country)} · ${r.author || t('rev.anonymous')}` : `${flag(r.country)} ${r.author || t('rev.anonymous')}`;
      const meta = [who, r.version && `${/^v/i.test(r.version) ? '' : 'v'}${r.version}`, r.date && dateFmt.format(new Date(r.date))];
      if (isPlay() && r.votes) meta.push(t('rev.likes', { n: r.votes }));
      else if (r.votes) meta.push(t('rev.helpful', { helpful: r.helpful, votes: r.votes }));
      if (r.reply) {
        const reply = document.createElement('blockquote');
        reply.className = 'reply';
        reply.append(Object.assign(document.createElement('b'), { textContent: t('rev.reply') }), r.reply.text);
        li.append(reply);
      }
      li.querySelector('.review-meta').textContent = meta.filter(Boolean).join(' · ');
      return li;
    }),
  );
  if (!state.reviews.length && state.fetched.size) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent =
      isPlay()
        ? t('rev.emptyPlay')
        : state.fetched.size === 1
          ? t('rev.emptyOne', { country: countryName([...state.fetched.keys()][0]) })
          : t('rev.emptyMany');
    $('#reviews').append(li);
  }
  $('#more').hidden = view.length <= state.shown;
  $('#more').textContent = t('rev.more', { n: view.length - state.shown });
  $('#csv').disabled = !view.length;
  $('#json').disabled = !view.length;
}

// ---------- export ----------
// What's in view (filters and sort applied).
// Google Play rows: language instead of country, likes as votes, plus the developer's reply.
const COLUMNS = ['store', 'country_or_language', 'date', 'rating', 'title', 'review', 'version', 'author', 'helpful_votes', 'total_votes', 'developer_reply', 'reply_date', 'review_id'];
const row = (r) => [
  isPlay() ? 'Google Play' : 'App Store',
  storeName(r.country),
  r.date,
  r.rating,
  r.title,
  r.text,
  r.version,
  r.author,
  r.helpful,
  r.votes,
  r.reply?.text ?? '',
  r.reply?.date ?? '',
  r.id,
];

// Quotes every field; text starting with = + - @ gets a leading apostrophe so
// spreadsheet apps don't run it as a formula.
function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const fileBase = () => `${state.app.name.split(':')[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-reviews`;

$('#csv').addEventListener('click', () => {
  const lines = [COLUMNS.join(','), ...sortedView().map((r) => row(r).map(csvCell).join(','))];
  // BOM so Excel opens it as UTF-8 (reviews come in every language).
  download(`${fileBase()}.csv`, 'text/csv;charset=utf-8', `﻿${lines.join('\r\n')}`);
});

$('#json').addEventListener('click', () => {
  download(`${fileBase()}.json`, 'application/json', JSON.stringify({ app: state.app, reviews: sortedView() }, null, 2));
});

// ---------- links and example ----------
const params = new URLSearchParams(location.search);
setPlatform(params.get('play') ? 'play' : 'apple');
if (params.get('play')) {
  $('#app-input').value = params.get('play');
  openApp(params.get('play'), params.get('lang'));
} else if (params.get('id')) {
  $('#app-input').value = `id${params.get('id')}`;
  openApp(params.get('id'), params.get('country'));
}
