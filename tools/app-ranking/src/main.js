import { lang, t } from '../../shared/i18n.js';
import { SITE } from '../../shared/tools.js';
import '../../shared/site.js';
import { CHART_SIZE, fetchChart, lookupApp, parseAppInput, pool } from '../../shared/appstore/apple.js';
import { fetchPlayChart, looksLikePlay, lookupPlayApp, parsePlayInput, PLAY_CHART_SIZE, playCategoryName, playOverall } from '../../shared/playstore/google.js';
import { ALL, MAJOR, byName, countryName, flag, isAllowed } from '../../shared/appstore/countries.js';
import { errorText, exampleLine } from '../../shared/appstore/ui.js';
import { trackEvent } from '../../shared/stats.js';
import { initAlerts, refreshAlerts } from './alerts.js';
import { confetti, drawShareCard, shareText } from './share.js';
import '../../shared/tool.css';
import './style.css';

const $ = (s) => document.querySelector(s);
const chartLabel = (id) => t(`rank.chart.${id}`);

// app: from lookupApp. chart: 'free' | 'paid' | 'grossing'. sales: the app's
// own sales chart ('free' or 'paid'). scan: country → { sales, grossing } ranks.
// platform: 'apple' or 'play' (Google Play: charts of 200, read through the site's relay).
const state = { platform: 'apple', app: null, country: 'us', genre: 'all', chart: 'free', sales: 'free', rank: null, scan: new Map() };
let loadId = 0;
const isPlay = () => state.platform === 'play';
const chartSize = () => (isPlay() ? PLAY_CHART_SIZE : CHART_SIZE);
// A chart on either store; for Google Play, "all" is the overall apps (or games) chart.
const getChart = (country, chart, genre) =>
  isPlay() ? fetchPlayChart(country, chart, genre === 'all' ? playOverall(state.app.primaryGenre) : genre) : fetchChart(country, chart, genre);

// ---------- platform ----------
function setPlatform(p) {
  state.platform = p;
  $('#platform').querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.platform === p));
  $('#app-input').placeholder = p === 'play' ? 'https://play.google.com/store/apps/details?id=com.example.app' : 'https://apps.apple.com/…/id123456789';
  $('#footnote').textContent = t(p === 'play' ? 'rank.footnotePlay' : 'rank.footnote');
  $('#scan-hint').textContent = t(p === 'play' ? 'rank.scanHintPlay' : 'rank.scanHint');
  $('#scan-all').textContent = t(p === 'play' ? 'rank.scanAllPlay' : 'rank.scanAll');
  exampleLine(
    $('#example'),
    (ex) => {
      $('#app-input').value = ex.url;
      openApp(ex.id, { country: ex.country });
    },
    p === 'play',
  );
}
$('#platform').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) setPlatform(b.dataset.platform);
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
  openApp(parsed.id, { country: parsed.country ?? null });
});

// Google Play's app details, shaped like Apple's (see lookupApp in apple.js).
async function lookupPlay(id) {
  const p = await lookupPlayApp(id, 'en');
  return { ...p, price: '', genres: [{ id: p.genre, name: playCategoryName(p.genre) }], primaryGenre: p.genre, store: 'us', description: '' };
}

async function openApp(id, { country = null, genre = null, chart = null } = {}) {
  showError('');
  // Stores outside the list (see countries.js) open the US store instead.
  if (country && !isAllowed(country)) country = null;
  const btn = $('#lookup-btn');
  btn.disabled = true;
  btn.textContent = t('rank.checking');
  try {
    const app = isPlay() ? await lookupPlay(id) : await lookupApp(id, country ?? 'us');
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
    showError(!isPlay() ? errorText(err) : err?.code === 'notFound' ? t('rev.playNotFound') : t('rev.playError', { error: err?.message ?? err }));
  } finally {
    btn.disabled = false;
    btn.textContent = t('rank.check');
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
    <a target="_blank" rel="noopener"></a>`;
  $('#app-card img').src = a.icon;
  $('#app-card strong').textContent = a.name;
  $('#app-card span').textContent = `${a.developer} · ${a.free ? t('common.free') : a.price}${rating}`;
  $('#app-card a').href = a.url;
  $('#app-card a').textContent = t(isPlay() ? 'rev.viewPlay' : 'common.viewStore');
}

// ---------- controls ----------
// Category names come from Apple, in the store's language.
const genreName = () => (state.genre === 'all' ? t('rank.allApps') : (state.app.genres.find((g) => g.id === state.genre)?.name ?? ''));

function renderControls() {
  const country = $('#country');
  country.replaceChildren(...byName().map((c) => new Option(`${flag(c)} ${countryName(c)}`, c)));
  country.value = state.country;

  $('#genre').replaceChildren(
    ...state.app.genres.map((g) => new Option(g.name, g.id)),
    new Option(t('rank.allAppsOption'), 'all'),
  );
  $('#genre').value = state.genre;

  $('#chart').replaceChildren(
    ...[state.sales, 'grossing'].map((id) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.chart = id;
      b.textContent = chartLabel(id);
      b.classList.toggle('is-active', id === state.chart);
      return b;
    }),
  );
  $('#scan-col-sales').textContent = t(`rank.col.${state.sales}`);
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
    const data = await getChart(country, chart, genre);
    if (id !== loadId) return;
    const index = data.apps.findIndex((a) => a.id === app.id);
    state.rank = index >= 0 ? index + 1 : null;
    trackEvent('ranking');
    renderRank(data);
    renderList(data);
    if (state.rank && state.rank <= 10) celebrateOnce();
  } catch (err) {
    if (id !== loadId) return;
    state.rank = null;
    $('#rank-big').textContent = '—';
    $('#rank-sub').textContent = t('rank.loadFailed', { error: errorText(err) });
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
  const where = t('rank.where', { genre: genreName(), chart: chartLabel(state.chart), country: `${flag(state.country)} ${countryName(state.country)}` });
  $('#rank-panel').classList.toggle('is-ranked', !!rank);
  $('#rank-panel').classList.toggle('is-top', !!rank && rank <= 10);
  $('#rank-big').textContent = rank ? `#${rank}` : t('rank.notInTop', { n: chartSize() });
  $('#rank-sub').textContent = rank ? where : t('rank.notRankedHint', { where });
  $('#rank-delta').textContent = describeChange(recordHistory(rank));
  $('#share-btn').hidden = !rank;
  $('#jump-btn').hidden = !rank;
  refreshAlerts();
  $('#list-title').textContent = t('rank.listTitle', {
    chart: chartLabel(state.chart),
    n: data.apps.length,
    genre: state.genre === 'all' ? t('rank.allAppsTitle') : genreName(),
  });
  $('#list-updated').textContent = data.updated
    ? t('rank.updated', { time: new Date(data.updated).toLocaleString(lang, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) })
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
  if (!before) return t('rank.history.first');
  const date = new Date(before.t).toLocaleDateString(lang, { day: 'numeric', month: 'short' });
  const { rank } = state;
  const was = before.rank;
  if (!was && !rank) return t('rank.history.alsoNot', { n: chartSize(), date });
  if (!was) return t('rank.history.new', { n: chartSize(), date });
  if (!rank) return t('rank.history.out', { n: chartSize(), date, was });
  if (rank === was) return t('rank.history.same', { date });
  return rank < was ? t('rank.history.up', { d: was - rank, date, was }) : t('rank.history.down', { d: rank - was, date, was });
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
      const data = await getChart(country, chart, genre);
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
      tr.title = t('rank.showStore');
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
  const skipped = failed ? ` ${t('rank.scanFailed', { n: failed })}` : '';
  $('#scan-summary').textContent =
    (ranked.length
      ? t('rank.scanSummary', { ranked: ranked.length, checked, genre: genreName() })
      : t('rank.scanNone', { n: chartSize(), genre: genreName(), checked })) + skipped;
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
    platform: state.platform,
    app: state.app,
    rank: state.rank,
    chartLabel: chartLabel(state.chart),
    genreName: genreName(),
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
    e.target.textContent = t('rank.copied');
    setTimeout(() => (e.target.textContent = t('rank.copyText')), 1500);
  } catch {}
});

$('#share-close').addEventListener('click', () => $('#share-dialog').close());
$('#share-dialog').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) e.currentTarget.close();
});

// ---------- badge ----------
// A live SVG badge (functions/api/badge/) the app's owner can embed; it links
// back to this ranking. Google Play's charts are too large for the badge
// service, so Play apps get the rating badge.
const badge = { kind: 'rank', theme: 'dark', color: 'green' };
// Must match COLORS in functions/api/badge/[kind].js (shown here on dark).
const BADGE_COLORS = { green: '#3ddc97', blue: '#5aa9ff', purple: '#a78bfa', orange: '#ff9f43', pink: '#f472b6', gray: '#c9ccd1' };
const SITE_URL = `https://${SITE.domain}`;
function badgeParts() {
  const play = isPlay();
  const kind = play ? 'rating' : badge.kind;
  const q = new URLSearchParams({ app: state.app.id, country: state.country, ...(kind === 'rank' && { chart: state.chart }), ...(badge.theme === 'light' && { theme: 'light' }), ...(badge.color !== 'green' && { color: badge.color }) });
  const link = `${SITE_URL}/app-ranking/?${new URLSearchParams({ [play ? 'play' : 'id']: state.app.id, country: state.country, genre: state.genre, chart: state.chart })}`;
  const alt = `${state.app.name} on ${play ? 'Google Play' : 'the App Store'}`;
  return { kind, src: `${SITE_URL}/api/badge/${kind}?${q}`, link, alt };
}
function renderBadge() {
  const { kind, src, link, alt } = badgeParts();
  $('#badge-kind').hidden = isPlay();
  $('#badge-colors').replaceChildren(
    ...Object.entries(BADGE_COLORS).map(([name, hex]) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'accent-dot';
      dot.style.setProperty('--dot', hex);
      dot.title = t(name === 'gray' ? 'rank.badge.gray' : `site.accent.${name}`);
      dot.setAttribute('role', 'radio');
      dot.setAttribute('aria-checked', String(name === badge.color));
      dot.addEventListener('click', () => ((badge.color = name), renderBadge()));
      return dot;
    }),
  );
  for (const [id, value] of [['#badge-kind', kind], ['#badge-theme', badge.theme]]) {
    $(id).querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', (b.dataset.kind ?? b.dataset.theme) === value));
  }
  // The preview comes from this site (the live one, or the local dev server).
  $('#badge-img').src = src.replace(SITE_URL, location.origin);
  $('#badge-img').alt = alt;
  $('#badge-preview').classList.toggle('is-light', badge.theme === 'light');
  // Why a rank badge may show a rating.
  $('#badge-note').textContent = isPlay() ? t('rank.badge.playNote') : kind === 'rank' ? t('rank.badge.fallback') : '';
  $('#badge-note').hidden = !$('#badge-note').textContent;
  const html = `<a href="${link}"><img src="${src}" alt="${alt.replace(/"/g, '&quot;')}" height="22"></a>`;
  const md = `[![${alt.replace(/[[\]]/g, '')}](${src})](${link})`;
  $('#badge-code').textContent = html;
  $('#badge-dialog').dataset.html = html;
  $('#badge-dialog').dataset.md = md;
}
$('#badge-btn').addEventListener('click', () => {
  if (!state.app) return;
  renderBadge();
  $('#badge-dialog').showModal();
});
$('#badge-kind').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) (badge.kind = b.dataset.kind), renderBadge();
});
$('#badge-theme').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) (badge.theme = b.dataset.theme), renderBadge();
});
for (const [id, key] of [['#badge-copy-html', 'html'], ['#badge-copy-md', 'md']]) {
  const button = $(id);
  button.addEventListener('click', async () => {
    const label = button.textContent;
    try {
      await navigator.clipboard.writeText($('#badge-dialog').dataset[key]);
      button.textContent = t('rank.copied');
      setTimeout(() => (button.textContent = label), 1500);
    } catch {}
  });
}
$('#badge-close').addEventListener('click', () => $('#badge-dialog').close());
$('#badge-dialog').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) e.currentTarget.close();
});

// ---------- links to a result ----------
// ?id=…&country=…&genre=…&chart=… opens that chart directly, so a result can
// be bookmarked or shared.
function syncUrl() {
  const p = new URLSearchParams({ [isPlay() ? 'play' : 'id']: state.app.id, country: state.country, genre: state.genre, chart: state.chart });
  history.replaceState(null, '', `?${p}`);
}

// ---------- rank alerts ----------
initAlerts({
  current: () =>
    state.app && {
      store: isPlay() ? 'play' : 'apple',
      app: state.app.id,
      name: state.app.name,
      icon: state.app.icon,
      country: state.country,
      genre: state.genre,
      chart: state.chart,
      genreName: state.genre === 'all' ? t('rank.allAppsTitle') : genreName(),
    },
  open: (w) => {
    setPlatform(w.store === 'play' ? 'play' : 'apple');
    $('#app-input').value = w.store === 'play' ? w.app : `id${w.app}`;
    openApp(w.app, { country: w.country, genre: w.genre, chart: w.chart });
  },
});

const params = new URLSearchParams(location.search);
const linked = params.get('play') ?? params.get('id');
setPlatform(params.get('play') ? 'play' : 'apple');
if (linked) {
  $('#app-input').value = params.get('play') ?? `id${linked}`;
  openApp(linked, { country: params.get('country'), genre: params.get('genre'), chart: params.get('chart') });
}
