// The store data behind the command-line tool and the MCP server: the same
// code the website uses (tools/shared/…), with Google Play and the App Store
// page read directly. The website needs its relay only because browsers block
// those requests from other sites; a terminal doesn't.
import { CHART_SIZE, fetchChart, fetchReviews, lookupApp, parseAppInput, pool, SEARCH_LIMIT, searchApps } from '../../tools/shared/appstore/apple.js';
import { ALL, MAJOR, isAllowed } from '../../tools/shared/appstore/country-codes.js';
import { pageUrl, parsePageReviews } from '../../tools/shared/appstore/page-reviews.js';
import { categoryName, overallChart, parseApp as parsePlayApp, parseChart, parseReviews, parseSearch } from '../../tools/shared/playstore/parse.js';
import { appRequest, CHART_SIZE as PLAY_CHART_SIZE, CHARTS, chartRequest, REVIEW_SORT, reviewsRequest, searchRequest } from '../../tools/shared/playstore/requests.js';
import { looksLikePlay, parsePlayInput, PLAY_LANGS, PLAY_MAJOR } from '../../tools/shared/playstore/google.js';
import { analyze } from '../../tools/niche-research/src/analyze.js';

export { ALL, MAJOR, PLAY_LANGS, PLAY_MAJOR };

export class UserError extends Error {}

// "https://apps.apple.com/us/app/…/id123", "id123", "123", a Play link or
// "com.example.app" → { store: 'apple' | 'play', id, country? }.
export function parseApp(input) {
  const text = String(input ?? '').trim();
  if (looksLikePlay(text)) {
    const p = parsePlayInput(text);
    if (p) return { store: 'play', id: p.id };
  }
  const a = parseAppInput(text);
  if (a) return { store: 'apple', id: a.id, country: a.country };
  throw new UserError(`Not an App Store or Google Play app: "${text}". Use a store link, an App Store ID (id123456789) or a package name (com.example.app).`);
}

export function checkCountry(code) {
  const c = String(code ?? 'us').toLowerCase();
  if (!isAllowed(c)) throw new UserError(`Unknown or unsupported store country "${code}". Use a two-letter code like us, gb, de, ua.`);
  return c;
}

// ---------- Google Play, directly ----------
async function play([url, init], what) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { ...init, headers: { 'accept-language': 'en', ...init.headers } });
    } catch (err) {
      if (attempt >= 2) throw new Error(`Google Play didn’t answer (${err.message})`);
      continue;
    }
    if (res.status === 404 && what === 'app') throw new UserError('App not found on Google Play.');
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`Google Play answered ${res.status}`);
    return res.text();
  }
}

const playApp = async (id, country = 'us') => ({ ...parsePlayApp(await play(appRequest(id, 'en', country), 'app'), id), store: 'play' });

const playChart = async (country, chart, category) => parseChart(await play(chartRequest(CHARTS[chart], category, 'en', country)));
const playSearch = async (term, country) => parseSearch(await play(searchRequest(term, 'en', country)));

async function playReviews(id, lang, limit) {
  const out = [];
  let token = null;
  while (out.length < limit) {
    const page = parseReviews(await play(reviewsRequest(id, lang, PLAY_LANGS[lang] ?? 'us', REVIEW_SORT.newest, token)));
    out.push(...page.reviews.map((r) => ({ store: 'play', language: lang, ...r })));
    token = page.next;
    if (!token || !page.reviews.length) break;
  }
  return out.slice(0, limit);
}

// ---------- the App Store page (fallback for reviews) ----------
async function appStorePageReviews(id, country) {
  const res = await fetch(pageUrl(id, country));
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`the App Store answered ${res.status}`);
  return parsePageReviews(await res.text());
}

// ---------- the tools ----------

// The app's details: name, developer, rating, category, price, store link.
export async function appInfo(ref, country = 'us') {
  if (ref.store === 'play') {
    const a = await playApp(ref.id, country);
    return { store: 'play', id: a.id, name: a.name, developer: a.developer, rating: a.rating, ratings: a.ratings, free: a.free, category: { id: a.genre, name: categoryName(a.genre) }, url: a.url, icon: a.icon };
  }
  try {
    const a = await lookupApp(ref.id, country);
    return {
      store: 'apple',
      id: a.id,
      name: a.name,
      developer: a.developer,
      rating: a.rating,
      ratings: a.ratings,
      free: a.free,
      price: a.price,
      category: { id: a.primaryGenre, name: a.genres[0]?.name ?? '' },
      categories: a.genres,
      url: a.url,
      icon: a.icon,
    };
  } catch (err) {
    if (err.code === 'notFound') throw new UserError('App not found on the App Store.');
    throw err;
  }
}

// Where the app ranks in its category (and overall) in one store, and with
// scan: 'major' | 'all', in which other countries it charts.
export async function ranking(ref, { country = 'us', chart = null, category = null, scan = null } = {}) {
  country = checkCountry(country ?? ref.country);
  const app = await appInfo(ref, country);
  chart = chart ?? (app.free ? 'free' : 'paid');
  if (!['free', 'paid', 'grossing'].includes(chart)) throw new UserError('chart must be free, paid or grossing');
  const cat = category ?? app.category.id;
  const size = ref.store === 'play' ? PLAY_CHART_SIZE : CHART_SIZE;
  const overall = ref.store === 'play' ? overallChart(app.category.id) : 'all';
  const load = async (c, g) => {
    const list = ref.store === 'play' ? await playChart(c, chart, g === 'all' ? overall : g) : (await fetchChart(c, chart, g)).apps;
    const i = list.findIndex((a) => a.id === app.id);
    return { rank: i >= 0 ? i + 1 : null, top: list.slice(0, 3).map((a) => a.name) };
  };
  const [inCategory, inOverall] = await Promise.all([load(country, cat), cat === 'all' ? null : load(country, 'all')]);
  const result = {
    app: { name: app.name, developer: app.developer, id: app.id, store: app.store, url: app.url },
    country,
    chart,
    chartSize: size,
    category: { id: cat, name: cat === 'all' ? 'All apps' : ref.store === 'play' ? categoryName(cat) : app.categories?.find((g) => g.id === cat)?.name ?? cat },
    rank: inCategory.rank,
    // null = not in the overall top chart (the category is the overall chart if 'all').
    overallRank: inOverall ? inOverall.rank : inCategory.rank,
    topOfChart: inCategory.top,
  };
  if (scan) {
    const codes = (scan === 'all' ? ALL : MAJOR).filter((c) => c !== country);
    const ranks = await pool(codes, ref.store === 'play' ? 3 : 6, (c) => load(c, cat));
    result.otherCountries = codes
      .map((c, i) => ({ country: c, rank: ranks[i]?.error ? undefined : ranks[i].rank }))
      .filter((r) => r.rank)
      .sort((a, b) => a.rank - b.rank);
    result.scanned = codes.length;
  }
  return result;
}

// The app's search position for each keyword, with the top 3 results.
export async function keywords(ref, list, { country = 'us' } = {}) {
  country = checkCountry(country ?? ref.country);
  const terms = [...new Set(list.flatMap((k) => String(k).split(',')).map((k) => k.trim()).filter(Boolean))];
  if (!terms.length) throw new UserError('Give at least one keyword.');
  if (terms.length > 30) throw new UserError('Up to 30 keywords at a time.');
  const app = await appInfo(ref, country);
  const rows = await pool(terms, ref.store === 'play' ? 2 : 4, async (keyword) => {
    const results = ref.store === 'play' ? await playSearch(keyword, country) : await searchApps(keyword, country);
    const i = results.findIndex((a) => a.id === app.id);
    return { keyword, position: i >= 0 ? i + 1 : null, checked: ref.store === 'play' ? results.length : SEARCH_LIMIT, top3: results.slice(0, 3).map((a) => a.name) };
  });
  return {
    app: { name: app.name, id: app.id, store: app.store },
    country,
    keywords: rows.map((r, i) => (r?.error ? { keyword: terms[i], error: r.error.message } : r)),
  };
}

// The newest reviews. App Store: by country (Apple's feed, up to 500 each, or
// the ~10 on the App Store page where the feed is empty). Google Play: by
// language (up to 1,000 each).
export async function reviews(ref, { countries = null, languages = null, limit = 500 } = {}) {
  const app = await appInfo(ref, ref.country ?? 'us');
  limit = Math.max(1, Math.min(Number(limit) || 500, 1000));
  const out = [];
  const notes = [];
  if (ref.store === 'play') {
    const langs = languages === 'major' ? PLAY_MAJOR : (languages ?? ['en']);
    for (const l of langs) if (!(l in PLAY_LANGS)) throw new UserError(`Unknown Google Play language "${l}". Try en, de, es, fr, uk, …`);
    const lists = await pool(langs, 2, (l) => playReviews(app.id, l, limit));
    lists.forEach((r, i) => (r?.error ? notes.push(`${langs[i]}: ${r.error.message}`) : out.push(...r)));
  } else {
    const codes = (countries === 'major' ? MAJOR : countries === 'all' ? ALL : (countries ?? [ref.country ?? 'us'])).map(checkCountry);
    const lists = await pool(codes, 4, async (c) => {
      const feed = await fetchReviews(app.id, c);
      if (feed.length && feed[0].source !== 'page') return feed.slice(0, limit).map((r) => ({ store: 'apple', ...r }));
      const page = await appStorePageReviews(app.id, c);
      if (page.length) notes.push(`${c}: Apple's review feed is empty, so these are the ~${page.length} reviews on the App Store page (Apple's pick, not the newest)`);
      return page.map((r) => ({ store: 'apple', country: c, version: '', votes: 0, helpful: 0, source: 'page', ...r }));
    });
    lists.forEach((r, i) => (r?.error ? notes.push(`${codes[i]}: ${r.error.message}`) : out.push(...r)));
  }
  out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const stars = [1, 2, 3, 4, 5].map((s) => out.filter((r) => r.rating === s).length);
  return {
    app: { name: app.name, id: app.id, store: app.store },
    count: out.length,
    average: out.length ? +(out.reduce((s, r) => s + r.rating, 0) / out.length).toFixed(2) : null,
    stars: { 1: stars[0], 2: stars[1], 3: stars[2], 4: stars[3], 5: stars[4] },
    notes,
    reviews: out,
  };
}

// How crowded a niche is: the top 20 apps for a term, signals, a 0–100
// opportunity score and findings (see tools/niche-research/src/analyze.js).
export async function niche(term, { store = 'apple', country = 'us' } = {}) {
  term = String(term ?? '').trim();
  if (!term) throw new UserError('Give a search term, like "habit tracker".');
  country = checkCountry(country);
  let apps;
  if (store === 'play') {
    const found = (await playSearch(term, country)).slice(0, 20);
    const details = await pool(found, 3, (a) => playApp(a.id, country));
    apps = found.map((a, i) => {
      const d = details[i]?.error ? null : details[i];
      return { ...a, url: `https://play.google.com/store/apps/details?id=${a.id}`, rating: d?.rating ?? a.score ?? null, ratings: d?.ratings ?? null, free: d?.free ?? true };
    });
  } else {
    apps = (await searchApps(term, country)).slice(0, 20);
  }
  const a = analyze(apps);
  return {
    term,
    store,
    country,
    score: a.score,
    level: a.level,
    signals: a.signals,
    metrics: a.metrics,
    findings: a.insights,
    apps: apps.map((x, i) => ({
      rank: i + 1,
      name: x.name,
      developer: x.developer,
      rating: x.rating ?? null,
      ratings: x.ratings ?? null,
      released: x.released ?? null,
      updated: x.updated ?? null,
      free: x.free ?? null,
      url: x.url,
    })),
  };
}
