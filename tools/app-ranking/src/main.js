import { EXAMPLE, SITE } from '../../shared/tools.js';
import '../../shared/site.js';
import { CHART_SIZE, CHARTS, fetchChart, lookupApp, parseAppInput, pool } from '../../shared/appstore/apple.js';
import { ALL, MAJOR, byName, countryName, flag, isAllowed } from '../../shared/appstore/countries.js';
import { confetti, drawShareCard, shareText } from './share.js';
import '../../shared/tool.css';
import './style.css';

const $ = (s) => document.querySelector(s);

// app: from lookupApp. chart: 'free' | 'paid' | 'grossing'. sales: the app's
// own sales chart ('free' or 'paid'). scan: country → { sales, grossing } ranks.
const state = { app: null, country: 'us', genre: 'all', chart: 'free', sales: 'free', rank: null, scan: new Map() };
let loadId = 0;

// ---------- lookup ----------
$('#lookup').addEventListener('submit', (e) => {
  e.preventDefault();
  const parsed = parseAppInput($('#app-input').value);
  if (!parsed) return showError('Paste an App Store link (apps.apple.com/…/id123…) or an app ID.');
  openApp(parsed.id, { country: parsed.country });
});

async function openApp(id, { country = null, genre = null, chart = null } = {}) {
  showError('');
  // Stores outside the list (see countries.js) open the US store instead.
  if (country && !isAllowed(country)) country = null;
  const btn = $('#lookup-btn');
  btn.disabled = true;
  btn.textContent = 'Checking…';
  try {
    const app = await lookupApp(id, country ?? 'us');
    state.app = app;
    state.country = country ?? (isAllowed(app.store) ? app.store : 'us');
    state.genre = genre && (genre === 'all' || app.genres.some((g) => g.id === genre)) ? genre : app.primaryGenre;
    state.sales = app.free ? 'free' : 'paid';
    state.chart = chart === 'grossing' ? 'grossing' : state.sales;
    state.scan = new Map();
    renderApp();
    renderControls();
    resetScan();
    $('#result').hidden = false;
    await loadChart();
  } catch (err) {
    showError(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Check ranking';
  }
}

function showError(msg) {
  $('#error').textContent = msg;
  $('#error').hidden = !msg;
}

function renderApp() {
  const a = state.app;
  const rating = a.rating ? ` · ★ ${a.rating.toFixed(1)} (${a.ratings})` : '';
  $('#app-card').innerHTML = `
    <img alt="" width="72" height="72" />
    <div><strong></strong><span></span></div>
    <a target="_blank" rel="noopener">View on the App Store</a>`;
  $('#app-card img').src = a.icon;
  $('#app-card strong').textContent = a.name;
  $('#app-card span').textContent = `${a.developer} · ${a.free ? 'Free' : a.price}${rating}`;
  $('#app-card a').href = a.url;
}

// ---------- controls ----------
const genreName = () =>
  state.genre === 'all' ? 'all apps' : (state.app.genres.find((g) => g.id === state.genre)?.name ?? 'its category');

function renderControls() {
  const country = $('#country');
  country.replaceChildren(...byName().map((c) => new Option(`${flag(c)} ${countryName(c)}`, c)));
  country.value = state.country;

  $('#genre').replaceChildren(
    ...state.app.genres.map((g) => new Option(g.name, g.id)),
    new Option('All apps (overall chart)', 'all'),
  );
  $('#genre').value = state.genre;

  $('#chart').replaceChildren(
    ...[state.sales, 'grossing'].map((id) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.chart = id;
      b.textContent = CHARTS[id].label;
      b.classList.toggle('is-active', id === state.chart);
      return b;
    }),
  );
  $('#scan-col-sales').textContent = CHARTS[state.sales].label.replace('Top ', '');
}

$('#country').addEventListener('change', (e) => {
  state.country = e.target.value;
  loadChart();
});
$('#genre').addEventListener('change', (e) => {
  state.genre = e.target.value;
  resetScan(); // scan results are per category
  loadChart();
});
$('#chart').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  state.chart = b.dataset.chart;
  $('#chart')
    .querySelectorAll('button')
    .forEach((x) => x.classList.toggle('is-active', x === b));
  loadChart();
});

// ---------- the chart ----------
async function loadChart() {
  const id = ++loadId;
  const { app, country, genre, chart } = state;
  syncUrl();
  $('#rank-panel').classList.add('is-loading');
  try {
    const data = await fetchChart(country, chart, genre);
    if (id !== loadId) return;
    const index = data.apps.findIndex((a) => a.id === app.id);
    state.rank = index >= 0 ? index + 1 : null;
    renderRank(data);
    renderList(data);
    if (state.rank && state.rank <= 10) celebrateOnce();
  } catch (err) {
    if (id !== loadId) return;
    state.rank = null;
    $('#rank-big').textContent = '—';
    $('#rank-sub').textContent = `Couldn’t load this chart (${err.message}). This store may not have one.`;
    $('#rank-delta').textContent = '';
    $('#chart-list').replaceChildren();
    $('#share-btn').hidden = true;
    $('#jump-btn').hidden = true;
  } finally {
    if (id === loadId) $('#rank-panel').classList.remove('is-loading');
  }
}

function renderRank(data) {
  const { rank } = state;
  const where = `in ${genreName()} · ${CHARTS[state.chart].label} · ${flag(state.country)} ${countryName(state.country)}`;
  $('#rank-panel').classList.toggle('is-ranked', !!rank);
  $('#rank-panel').classList.toggle('is-top', !!rank && rank <= 10);
  $('#rank-big').textContent = rank ? `#${rank}` : `Not in the top ${CHART_SIZE}`;
  $('#rank-sub').textContent = rank
    ? where
    : `${where}. Try another category, the overall chart, or scan other countries below.`;
  $('#rank-delta').textContent = describeChange(recordHistory(rank));
  $('#share-btn').hidden = !rank;
  $('#jump-btn').hidden = !rank;
  $('#list-title').textContent = `${CHARTS[state.chart].label} ${data.apps.length} · ${state.genre === 'all' ? 'All apps' : genreName()}`;
  $('#list-updated').textContent = data.updated
    ? `Updated ${new Date(data.updated).toLocaleString('en', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`
    : '';
}

function renderList(data) {
  $('#chart-list').replaceChildren(
    ...data.apps.map((a, i) => {
      const li = document.createElement('li');
      li.classList.toggle('is-you', a.id === state.app.id);
      li.innerHTML = `<span class="pos"></span><img alt="" width="40" height="40" loading="lazy" /><a target="_blank" rel="noopener"><strong></strong><span></span></a>`;
      li.querySelector('.pos').textContent = i + 1;
      li.querySelector('img').src = a.icon;
      li.querySelector('a').href = a.url;
      li.querySelector('strong').textContent = a.name;
      li.querySelector('a span').textContent = a.developer;
      return li;
    }),
  );
}

$('#jump-btn').addEventListener('click', () => {
  $('#chart-list .is-you')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
});

let celebrated = '';
function celebrateOnce() {
  const key = `${state.app.id}|${state.country}|${state.genre}|${state.chart}`;
  if (celebrated === key) return;
  celebrated = key;
  confetti();
}

// ---------- change since the last check (kept in this browser) ----------
const HISTORY_KEY = 'app-ranking:history';
const historyKey = () => `${state.app.id}|${state.country}|${state.genre}|${state.chart}`;

function readHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || '{}');
  } catch {
    return {};
  }
}

// Saves this check (replacing one from the last hour) and returns the most
// recent earlier check from another day, if any.
function recordHistory(rank) {
  const all = readHistory();
  const list = all[historyKey()] ?? [];
  const now = Date.now();
  if (list.length && now - list.at(-1).t < 3600e3) list.pop();
  const today = new Date().toDateString();
  const before = [...list].reverse().find((e) => new Date(e.t).toDateString() !== today) ?? null;
  list.push({ t: now, rank });
  all[historyKey()] = list.slice(-60);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(all));
  } catch {}
  return before;
}

function describeChange(before) {
  if (!before) return 'First check of this chart in this browser. Come back later to see how it moves.';
  const when = new Date(before.t).toLocaleDateString('en', { day: 'numeric', month: 'short' });
  const { rank } = state;
  if (!before.rank && !rank) return `Also not in the top ${CHART_SIZE} on ${when}.`;
  if (!before.rank) return `New in the top ${CHART_SIZE} since ${when}.`;
  if (!rank) return `Dropped out of the top ${CHART_SIZE} since ${when} (was #${before.rank}).`;
  if (rank === before.rank) return `Same as on ${when}.`;
  return rank < before.rank ? `▲ Up ${before.rank - rank} since ${when} (was #${before.rank}).` : `▼ Down ${rank - before.rank} since ${when} (was #${before.rank}).`;
}

// ---------- other countries ----------
function resetScan() {
  state.scan = new Map();
  $('#scan-table').hidden = true;
  $('#scan-table tbody').replaceChildren();
  $('#scan-summary').textContent = '';
  $('#scan-progress').classList.remove('is-on');
}

let scanning = false;
async function scan(codes) {
  if (scanning || !state.app) return;
  scanning = true;
  const { app, genre, sales } = state;
  const bar = $('#scan-progress');
  bar.classList.add('is-on');
  for (const b of document.querySelectorAll('.scan-actions button')) b.disabled = true;
  const jobs = codes.flatMap((c) => [
    [c, 'sales', sales],
    [c, 'grossing', 'grossing'],
  ]);
  const ranks = new Map();
  let failed = 0;
  await pool(
    jobs,
    6,
    async ([country, kind, chart]) => {
      const data = await fetchChart(country, chart, genre);
      const i = data.apps.findIndex((a) => a.id === app.id);
      const entry = ranks.get(country) ?? {};
      entry[kind] = i >= 0 ? i + 1 : null;
      ranks.set(country, entry);
    },
    (done, total) => (bar.firstElementChild.style.width = `${(done / total) * 100}%`),
  ).then((results) => (failed = results.filter((r) => r?.error).length));
  scanning = false;
  for (const b of document.querySelectorAll('.scan-actions button')) b.disabled = false;
  bar.classList.remove('is-on');
  if (state.app !== app || state.genre !== genre) return; // user moved on
  for (const [c, r] of ranks) state.scan.set(c, r);
  renderScan(failed);
}

function renderScan(failed) {
  const ranked = [...state.scan].filter(([, r]) => r.sales || r.grossing);
  const best = (r) => Math.min(r.sales ?? Infinity, r.grossing ?? Infinity);
  ranked.sort((a, b) => best(a[1]) - best(b[1]));
  const cell = (n) => (n ? `#${n}` : '—');
  $('#scan-table tbody').replaceChildren(
    ...ranked.map(([c, r]) => {
      const tr = document.createElement('tr');
      tr.title = 'Show this store';
      tr.innerHTML = '<td></td><td></td><td></td>';
      tr.children[0].textContent = `${flag(c)} ${countryName(c)}`;
      tr.children[1].textContent = cell(r.sales);
      tr.children[2].textContent = cell(r.grossing);
      tr.classList.toggle('is-current', c === state.country);
      tr.addEventListener('click', () => {
        state.country = c;
        $('#country').value = c;
        loadChart();
        $('#rank-panel').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
      return tr;
    }),
  );
  $('#scan-table').hidden = !ranked.length;
  const checked = state.scan.size;
  const skipped = failed ? ` ${failed} chart${failed === 1 ? '' : 's'} couldn’t be loaded.` : '';
  $('#scan-summary').textContent = ranked.length
    ? `Charts in ${ranked.length} of ${checked} stores checked in ${genreName()}.${skipped}`
    : `Not in the top ${CHART_SIZE} of ${genreName()} in any of the ${checked} stores checked.${skipped}`;
}

$('#scan-major').addEventListener('click', () => scan(MAJOR));
$('#scan-all').addEventListener('click', () => scan(ALL));

// ---------- sharing ----------
let shareBlob = null;
$('#share-btn').addEventListener('click', async () => {
  if (!state.rank) return;
  const others = [...state.scan]
    .map(([country, r]) => ({ country, rank: state.chart === 'grossing' ? r.grossing : r.sales }))
    .filter((o) => o.rank)
    .sort((a, b) => a.rank - b.rank);
  const result = {
    app: state.app,
    rank: state.rank,
    chartLabel: CHARTS[state.chart].label,
    genreName: state.genre === 'all' ? 'all apps' : genreName(),
    country: state.country,
    others,
    site: SITE.domain,
  };
  const canvas = await drawShareCard(result);
  shareBlob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const preview = $('#share-preview');
  if (preview.src) URL.revokeObjectURL(preview.src);
  preview.src = URL.createObjectURL(shareBlob);
  $('#share-dialog').dataset.text = `${shareText(result)} ${location.href}`;
  const file = new File([shareBlob], 'app-rank.png', { type: 'image/png' });
  $('#share-native').hidden = !navigator.canShare?.({ files: [file] });
  $('#share-dialog').showModal();
});

$('#share-native').addEventListener('click', async () => {
  const file = new File([shareBlob], 'app-rank.png', { type: 'image/png' });
  try {
    await navigator.share({ files: [file], text: $('#share-dialog').dataset.text });
  } catch {}
});

$('#share-download').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = $('#share-preview').src;
  a.download = `${state.app.name.split(':')[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-rank-${state.rank}.png`;
  a.click();
});

$('#share-copy').addEventListener('click', async (e) => {
  try {
    await navigator.clipboard.writeText($('#share-dialog').dataset.text);
    e.target.textContent = 'Copied';
    setTimeout(() => (e.target.textContent = 'Copy text'), 1500);
  } catch {}
});

$('#share-close').addEventListener('click', () => $('#share-dialog').close());
$('#share-dialog').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) e.currentTarget.close();
});

// ---------- links to a result ----------
// ?id=…&country=…&genre=…&chart=… opens that chart directly, so a result can
// be bookmarked or shared.
function syncUrl() {
  const p = new URLSearchParams({ id: state.app.id, country: state.country, genre: state.genre, chart: state.chart });
  history.replaceState(null, '', `?${p}`);
}

const params = new URLSearchParams(location.search);
if (params.get('id')) {
  $('#app-input').value = `id${params.get('id')}`;
  openApp(params.get('id'), { country: params.get('country'), genre: params.get('genre'), chart: params.get('chart') });
}

// Example: one of the developer's own apps.
// The example: an app every developer knows (EXAMPLE in shared/tools.js).
const exampleLink = document.createElement('a');
exampleLink.href = '#';
exampleLink.textContent = EXAMPLE.name;
exampleLink.addEventListener('click', (e) => {
  e.preventDefault();
  $('#app-input').value = EXAMPLE.url;
  openApp(EXAMPLE.id, { country: EXAMPLE.country });
});
$('#example').append('No link handy? Try ', exampleLink, '.');
