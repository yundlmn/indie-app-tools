// Google Play data for the tools. Google Play has no public API and blocks
// requests from other websites, so these go through the site's own relay
// (functions/api/play/), which asks play.google.com and caches the answer.
//
// Google Play groups reviews by language rather than by store country, so a
// "store" here is a language (with a country Google Play is asked as).

// Language → the country to ask as. Russian is left out, like the Russian
// App Store (see appstore/countries.js).
export const PLAY_LANGS = {
  en: 'us', es: 'es', pt: 'br', de: 'de', fr: 'fr', it: 'it', ja: 'jp', ko: 'kr', uk: 'ua', pl: 'pl',
  tr: 'tr', nl: 'nl', sv: 'se', cs: 'cz', ro: 'ro', ar: 'sa', hi: 'in', id: 'id', vi: 'vn', th: 'th',
  zh: 'tw', he: 'il', el: 'gr', hu: 'hu', da: 'dk', fi: 'fi', no: 'no', ms: 'my', bg: 'bg', hr: 'hr',
  sk: 'sk', sr: 'rs', lt: 'lt', lv: 'lv', et: 'ee', sl: 'si', fa: 'af', bn: 'bd', ta: 'in', ur: 'pk',
};
export const PLAY_MAJOR = ['en', 'es', 'pt', 'de', 'fr', 'it', 'ja', 'ko', 'uk', 'pl'];
export const PLAY_PAGES = 10; // 100 reviews a page: up to 1,000 per language

// Accepts a Play Store link (play.google.com/store/apps/details?id=…) or a
// package name (com.example.app). Returns { id } or null.
export function parsePlayInput(text) {
  const s = text.trim();
  const fromLink = s.match(/play\.google\.com\/store\/apps\/details\?(?:.*&)?id=([\w.]+)/)?.[1];
  const id = fromLink ?? (/^[a-zA-Z][\w]*(\.[\w]+)+$/.test(s) ? s : null);
  return id ? { id } : null;
}

export const looksLikePlay = (text) => /play\.google\.com/.test(text) || (/^[a-zA-Z][\w]*(\.[\w]+)+$/.test(text.trim()) && !/^id\d+$/.test(text.trim()));

async function relay(action, params) {
  let res;
  // The relay allows a limited number of requests a minute; wait and retry.
  for (let attempt = 0; ; attempt++) {
    res = await fetch(`/api/play/${action}?${new URLSearchParams(params)}`);
    if (res.status !== 429 || attempt >= 4) break;
    await new Promise((r) => setTimeout(r, 8000 * (attempt + 1)));
  }
  // Anything but JSON (say, a page) means the relay isn't there.
  const data = (res.headers.get('content-type') ?? '').includes('application/json') ? await res.json().catch(() => null) : null;
  if (res.status === 404 && action === 'app' && data) throw Object.assign(new Error('not found'), { code: 'notFound' });
  if (!res.ok || !data) throw Object.assign(new Error(data?.error ?? `HTTP ${res.status}`), { status: res.status, play: true });
  return data;
}

export async function lookupPlayApp(id, lang = 'en') {
  const app = await relay('app', { app: id, hl: lang, gl: PLAY_LANGS[lang] ?? 'us' });
  return { ...app, platform: 'play' };
}

// The newest reviews in one language, up to PLAY_PAGES pages; onPage(count)
// reports progress. Returned in the same shape as Apple's (see apple.js).
export async function fetchPlayReviews(id, lang, onPage) {
  const reviews = [];
  let token = null;
  for (let page = 0; page < PLAY_PAGES; page++) {
    const data = await relay('reviews', { app: id, hl: lang, gl: PLAY_LANGS[lang] ?? 'us', sort: 'newest', ...(token ? { token } : {}) });
    for (const r of data.reviews) {
      reviews.push({
        id: r.id,
        country: lang,
        date: r.date,
        rating: r.rating,
        title: '',
        text: r.text,
        version: r.version,
        author: r.author,
        votes: r.likes,
        helpful: r.likes,
        reply: r.reply,
      });
    }
    onPage?.(reviews.length);
    token = data.next;
    if (!token || !data.reviews.length) break;
  }
  return reviews;
}

// ---------- top charts ----------
// Google Play's charts list 200 apps (Apple's public data: 100).
export const PLAY_CHART_SIZE = 200;
const PLAY_CHART = { free: 'topselling_free', paid: 'topselling_paid', grossing: 'topgrossing' };

// The overall chart a category belongs to: games have their own.
export const playOverall = (category) => (category?.startsWith('GAME') ? 'GAME' : 'APPLICATION');

// HEALTH_AND_FITNESS → "Health & Fitness" (Google Play's ids, in English).
export const playCategoryName = (id) =>
  id
    .replace(/^GAME_/, '')
    .split('_')
    .map((w) => (w === 'AND' ? '&' : w.charAt(0) + w.slice(1).toLowerCase()))
    .join(' ');

// The chart in `country`: { updated: null, apps: [{ id, name, developer, icon, url }] } in rank order,
// like fetchChart in appstore/apple.js. The relay passes Google Play's answer through as is
// (it's large), and it's read here.
export async function fetchPlayChart(country, chart, category) {
  let res;
  for (let attempt = 0; ; attempt++) {
    res = await fetch(`/api/play/chart?${new URLSearchParams({ chart: PLAY_CHART[chart], category, gl: country, hl: 'en' })}`);
    if (res.status !== 429 || attempt >= 4) break;
    await new Promise((r) => setTimeout(r, 8000 * (attempt + 1)));
  }
  if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('text/plain')) {
    throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, play: true });
  }
  const text = await res.text();
  const line = text.split('\n').find((l) => l.startsWith('[["wrb.fr","vyAe2"'));
  let list = [];
  try {
    const payload = JSON.parse(line)[0][2];
    list = (payload && JSON.parse(payload)?.[0]?.[1]?.[0]?.[28]?.[0]) ?? [];
  } catch {
    throw Object.assign(new Error('unexpected answer from Google Play'), { play: true });
  }
  return {
    updated: null,
    apps: list.map((a) => ({
      id: a[0][0][0],
      name: a[0][3],
      developer: a[0][14] ?? '',
      icon: a[0][1]?.[3]?.[2] ? `${a[0][1][3][2]}=w128` : '',
      url: `https://play.google.com/store/apps/details?id=${a[0][0][0]}`,
    })),
  };
}

// ---------- search ----------
// Google Play's web search shows about the first 20–30 apps for a term, in
// order: { apps: [{ id, name, developer, icon, score }] }. Rating counts
// aren't part of search results. Like charts, the page comes through the
// relay as is and is read here.
export async function searchPlay(term, country) {
  let res;
  for (let attempt = 0; ; attempt++) {
    res = await fetch(`/api/play/search?${new URLSearchParams({ q: term, gl: country, hl: 'en' })}`);
    if (res.status !== 429 || attempt >= 4) break;
    await new Promise((r) => setTimeout(r, 8000 * (attempt + 1)));
  }
  if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('text/plain')) {
    throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, play: true });
  }
  const html = await res.text();
  const key = html.indexOf("AF_initDataCallback({key: 'ds:4'");
  if (key < 0) return [];
  let sections = [];
  try {
    const start = html.indexOf('data:', key) + 5;
    sections = JSON.parse(html.slice(start, html.indexOf(', sideChannel:', start)))?.[0]?.[1] ?? [];
  } catch {
    throw Object.assign(new Error('unexpected answer from Google Play'), { play: true });
  }
  const icon = (u) => (u ? `${u}=w128` : '');
  let apps = [];
  for (const s of sections) {
    const list = s?.[22]?.[0];
    if (Array.isArray(list) && list.length) {
      apps = list.map((a) => ({ id: a[0][0][0], name: a[0][3], developer: a[0][14] ?? '', icon: icon(a[0][1]?.[3]?.[2]), score: a[0][4]?.[1] ?? null }));
      break;
    }
  }
  // An exact match (searching an app's name) is a separate card, shown first.
  for (const s of sections) {
    const c = s?.[23]?.[16];
    const id = c?.[3]?.[12]?.[0]?.[0] ?? c?.[11]?.[0]?.[0];
    if (!id) continue;
    if (!apps.some((a) => a.id === id)) {
      apps.unshift({ id, name: c[2][0][0], developer: c[2][68]?.[0] ?? '', icon: icon(c[2][95]?.[0]?.[3]?.[2]), score: c[2][51]?.[0]?.[1] ?? null });
    }
    break;
  }
  return apps;
}
