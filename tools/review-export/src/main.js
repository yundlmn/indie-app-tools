import '../../shared/site.js';
import { EXAMPLE } from '../../shared/tools.js';
import { fetchReviews, lookupApp, parseAppInput, pool, REVIEW_PAGES } from '../../shared/appstore/apple.js';
import { ALL, MAJOR, byName, countryName, flag, isAllowed } from '../../shared/appstore/countries.js';
import '../../shared/tool.css';
import './style.css';

const $ = (s) => document.querySelector(s);
const PAGE = 50; // reviews shown per "Show more"
const MAX_PER_COUNTRY = REVIEW_PAGES * 50;

// reviews: every review fetched so far. fetched: country → number of reviews.
const state = { app: null, reviews: [], fetched: new Map(), stars: new Set(), shown: PAGE };
let busy = false;

// ---------- lookup ----------
$('#lookup').addEventListener('submit', (e) => {
  e.preventDefault();
  const parsed = parseAppInput($('#app-input').value);
  if (!parsed) return showError('Paste an App Store link (apps.apple.com/…/id123…) or an app ID.');
  openApp(parsed.id, parsed.country);
});

function showError(msg) {
  $('#error').textContent = msg;
  $('#error').hidden = !msg;
}

async function openApp(id, country) {
  if (busy) return;
  showError('');
  // Stores outside the list (see countries.js) open the US store instead.
  if (country && !isAllowed(country)) country = null;
  const btn = $('#lookup-btn');
  btn.disabled = true;
  btn.textContent = 'Loading…';
  try {
    const app = await lookupApp(id, country ?? 'us');
    Object.assign(state, { app, reviews: [], fetched: new Map(), stars: new Set(), shown: PAGE });
    const store = country ?? (isAllowed(app.store) ? app.store : 'us');
    renderApp();
    $('#country').replaceChildren(...byName().map((c) => new Option(`${flag(c)} ${countryName(c)}`, c)));
    $('#country').value = store;
    $('#search').value = '';
    $('#sort').value = 'newest';
    $('#result').hidden = false;
    history.replaceState(null, '', `?${new URLSearchParams({ id: app.id, country: store })}`);
    await fetchCountries([store]);
  } catch (err) {
    showError(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Get reviews';
  }
}

function renderApp() {
  const a = state.app;
  const rating = a.rating ? ` · ★ ${a.rating.toFixed(1)} from ${a.ratings} ratings` : '';
  $('#app-card').innerHTML = `
    <img alt="" width="72" height="72" />
    <div><strong></strong><span></span></div>
    <a target="_blank" rel="noopener">View on the App Store</a>`;
  $('#app-card img').src = a.icon;
  $('#app-card strong').textContent = a.name;
  $('#app-card span').textContent = `${a.developer}${rating}`;
  $('#app-card a').href = a.url;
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
  const status = (extra = '') =>
    ($('#fetch-status').textContent = `Fetching ${todo.length === 1 ? countryName(todo[0]) : `${done} of ${todo.length} stores`}… ${found} reviews${extra}`);
  status();
  const results = await pool(
    todo,
    4,
    async (country) => {
      const reviews = await fetchReviews(app.id, country, () => status());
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
    `${state.reviews.length} reviews from ${stores} store${stores === 1 ? '' : 's'}` +
    (failed ? ` · ${failed} store${failed === 1 ? '' : 's'} couldn’t be loaded` : '');
  state.shown = PAGE;
  renderFilters();
  render();
}

function setButtons(on) {
  for (const b of ['#add-major', '#add-all', '#country']) $(b).disabled = !on;
}

$('#country').addEventListener('change', (e) => fetchCountries([e.target.value]));
$('#add-major').addEventListener('click', () => fetchCountries(MAJOR));
$('#add-all').addEventListener('click', () => fetchCountries(ALL));

// ---------- filters ----------
function renderFilters() {
  const countries = [...state.fetched.keys()].filter((c) => state.fetched.get(c) > 0);
  const fc = $('#f-country');
  const keepCountry = fc.value;
  fc.replaceChildren(
    new Option(`All stores (${countries.length})`, ''),
    ...countries
      .sort((a, b) => countryName(a).localeCompare(countryName(b)))
      .map((c) => new Option(`${flag(c)} ${countryName(c)} (${state.fetched.get(c)})`, c)),
  );
  fc.value = countries.includes(keepCountry) ? keepCountry : '';
  fc.hidden = countries.length < 2;

  // Versions, newest first.
  const versions = [...new Set(state.reviews.map((r) => r.version).filter(Boolean))].sort((a, b) =>
    b.localeCompare(a, undefined, { numeric: true }),
  );
  const fv = $('#f-version');
  const keepVersion = fv.value;
  fv.replaceChildren(new Option('All versions', ''), ...versions.map((v) => new Option(`v${v}`, v)));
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
    ? `<strong>${avg.toFixed(2)}</strong><span>${'★'.repeat(Math.round(avg))}${'☆'.repeat(5 - Math.round(avg))}</span><small>${base.length} reviews</small>`
    : '<small>No reviews here yet.</small>';
  $('#bars').replaceChildren(
    ...counts.map(([stars, n]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'bar';
      b.classList.toggle('is-on', state.stars.has(stars));
      b.title = state.stars.has(stars) ? `Show all ratings` : `Only ${stars}-star reviews`;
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
  const full = [...state.fetched].filter(([, n]) => n >= MAX_PER_COUNTRY).map(([c]) => countryName(c));
  $('#summary-note').textContent = full.length
    ? `Reached Apple’s limit of ${MAX_PER_COUNTRY} recent reviews in ${full.join(', ')}.`
    : 'Click a bar to filter by rating.';
}

const dateFmt = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' });

function renderList(view) {
  $('#count').textContent = `${view.length} review${view.length === 1 ? '' : 's'}${view.length !== state.reviews.length ? ` of ${state.reviews.length}` : ''}`;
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
      const meta = [`${flag(r.country)} ${r.author || 'Anonymous'}`, r.version && `v${r.version}`, r.date && dateFmt.format(new Date(r.date))];
      if (r.votes) meta.push(`${r.helpful} of ${r.votes} found helpful`);
      li.querySelector('.review-meta').textContent = meta.filter(Boolean).join(' · ');
      return li;
    }),
  );
  if (!state.reviews.length && state.fetched.size) {
    const li = document.createElement('li');
    li.className = 'empty';
    const where = state.fetched.size === 1 ? `the ${countryName([...state.fetched.keys()][0])} store` : 'these stores';
    li.textContent = `No written reviews in ${where} yet. Try another store, or add the 30 major stores above.`;
    $('#reviews').append(li);
  }
  $('#more').hidden = view.length <= state.shown;
  $('#more').textContent = `Show more (${view.length - state.shown} left)`;
  $('#csv').disabled = !view.length;
  $('#json').disabled = !view.length;
}

// ---------- export ----------
// What's in view (filters and sort applied).
const COLUMNS = ['country', 'date', 'rating', 'title', 'review', 'version', 'author', 'helpful_votes', 'total_votes', 'review_id'];
const row = (r) => [countryName(r.country), r.date, r.rating, r.title, r.text, r.version, r.author, r.helpful, r.votes, r.id];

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
if (params.get('id')) {
  $('#app-input').value = `id${params.get('id')}`;
  openApp(params.get('id'), params.get('country'));
}

// The example: an app every developer knows (EXAMPLE in shared/tools.js).
const exampleLink = document.createElement('a');
exampleLink.href = '#';
exampleLink.textContent = EXAMPLE.name;
exampleLink.addEventListener('click', (e) => {
  e.preventDefault();
  $('#app-input').value = EXAMPLE.url;
  openApp(EXAMPLE.id, EXAMPLE.country);
});
$('#example').append('No link handy? Try ', exampleLink, '.');
