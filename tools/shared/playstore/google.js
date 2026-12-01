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
  const data = await res.json().catch(() => ({}));
  if (res.status === 404 && action === 'app') throw Object.assign(new Error('not found'), { code: 'notFound' });
  if (!res.ok) throw Object.assign(new Error(data.error ?? `HTTP ${res.status}`), { status: res.status, play: true });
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
