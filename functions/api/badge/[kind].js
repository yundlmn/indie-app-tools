// /api/badge/rank and /api/badge/rating: live SVG badges an app's owner can
// put on their site or README, linking back to App Ranking.
//   rank    "#3 in Productivity" in the App Store category top 100 (falls back
//           to the rating when the app isn't charting; Google Play: rating,
//           since its charts are too large to read here)
//   rating  "★ 4.8 · 12K ratings"
// When Apple's lookup fails, the public App Store page is read instead; an
// app without ratings shows its category; if the stores can't be reached at
// all, the badge says which store the app is on. Never an error.
//   GET ?app=<App Store id or Play package>&country=us&chart=free|paid|grossing
//       &theme=dark|light&color=green|blue|purple|orange|pink|gray
// Cached for an hour. Small on purpose: the chart is scanned as text rather
// than parsed, to stay within the free plan's computing time.
import { isAllowed } from '../../../tools/shared/appstore/country-codes.js';
import { categoryName, parseApp as parsePlayApp } from '../../../tools/shared/playstore/parse.js';
import { appRequest } from '../../../tools/shared/playstore/requests.js';

const CACHE_SECONDS = 3600;
const FEEDS = { free: 'topfreeapplications', paid: 'toppaidapplications', grossing: 'topgrossingapplications' };

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

// ---------- data ----------
async function appleApp(id, country) {
  let r = null;
  try {
    const res = await fetch(`https://itunes.apple.com/lookup?id=${id}&country=${country}`);
    r = (await res.json()).results?.[0];
  } catch {}
  if (!r) return applePage(id, country);
  return {
    name: r.trackName,
    rating: r.averageUserRating ?? null,
    ratings: r.userRatingCount ?? 0,
    free: !r.price,
    genre: String(r.primaryGenreId),
    genreName: r.primaryGenreName,
  };
}

// The public App Store page: its schema.org block names the app and category
// ("ShoppingApplication"), and its data carries the rating figures.
async function applePage(id, country) {
  const res = await fetch(`https://apps.apple.com/${country}/app/id${id}`);
  if (!res.ok) return null;
  const html = await res.text();
  const ld = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => {
      try {
        return JSON.parse(m[1]);
      } catch {
        return null;
      }
    })
    .find((d) => d?.['@type'] === 'SoftwareApplication');
  if (!ld) return null;
  const figures = html.match(/"ratingAverage":([\d.]+),"totalNumberOfRatings":(\d+)/);
  return {
    name: ld.name,
    rating: figures ? Number(figures[1]) || null : null,
    ratings: figures ? Number(figures[2]) : 0,
    free: true,
    genre: null, // no genre id on the page, so no rank lookup
    genreName: String(ld.applicationCategory ?? '').replace(/Application$/, '').replace(/([a-z])([A-Z])/g, '$1 $2'),
  };
}

// The app's place in its category's top 100, or null.
async function appleRank(id, country, chart, genre) {
  const res = await fetch(`https://itunes.apple.com/${country}/rss/${FEEDS[chart]}/limit=100/genre=${genre}/json`);
  if (!res.ok) return null;
  const text = await res.text();
  // Quick: each entry's app id comes right before its bundle id. Spacing
  // varies between Apple's servers, so it's allowed for.
  const ids = [...text.matchAll(/"im:id"\s*:\s*"(\d+)"\s*,\s*"im:bundleId"/g)].map((m) => m[1]);
  if (ids.length) {
    const i = ids.indexOf(id);
    return i >= 0 ? i + 1 : null;
  }
  // Otherwise read it properly (slower, but rare).
  try {
    let entries = JSON.parse(text).feed?.entry ?? [];
    if (!Array.isArray(entries)) entries = [entries];
    const i = entries.findIndex((e) => e.id?.attributes?.['im:id'] === id);
    return i >= 0 ? i + 1 : null;
  } catch {
    return null;
  }
}

async function playApp(id, country) {
  const [url, init] = appRequest(id, 'en', country);
  const res = await fetch(url, init);
  if (!res.ok) return null;
  const a = parsePlayApp(await res.text(), id);
  return { name: a.name, rating: a.rating, ratings: a.ratings, genreName: a.genre ? categoryName(a.genre) : '' };
}

// ---------- the SVG ----------
// Monospace text, so widths are simple: 6.6px a character at 11px.
const CHAR = 6.6;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const THEMES = {
  dark: { label: '#121418', labelText: '#c9ccd1', valueText: '#06120c', border: '#2a2e35' },
  light: { label: '#eef0f2', labelText: '#3a3f47', valueText: '#ffffff', border: '#d5d9de' },
};
// The value part's colour, per theme: brighter on dark, deeper on light (for white text).
const COLORS = {
  green: { dark: '#3ddc97', light: '#1f9e68' },
  blue: { dark: '#5aa9ff', light: '#2563eb' },
  purple: { dark: '#a78bfa', light: '#7c3aed' },
  orange: { dark: '#ff9f43', light: '#c2410c' },
  pink: { dark: '#f472b6', light: '#db2777' },
  gray: { dark: '#c9ccd1', light: '#4b5563' },
};

function svg(label, value, theme, title, color = 'green') {
  const c = (COLORS[color] ?? COLORS.green)[theme === 'light' ? 'light' : 'dark'];
  const t = { ...(THEMES[theme] ?? THEMES.dark), value: c, mark: c };
  const mark = 18; // the ">_" mark before the label
  const lw = Math.round(mark + label.length * CHAR + 14);
  const vw = Math.round(value.length * CHAR + 16);
  const w = lw + vw;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="22" viewBox="0 0 ${w} 22" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<clipPath id="r"><rect width="${w}" height="22" rx="5"/></clipPath>
<g clip-path="url(#r)"><rect width="${lw}" height="22" fill="${t.label}"/><rect x="${lw}" width="${vw}" height="22" fill="${t.value}"/></g>
<rect x=".5" y=".5" width="${w - 1}" height="21" rx="4.5" fill="none" stroke="${t.border}"/>
<g font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="11" font-weight="600">
<text x="7" y="15" fill="${t.mark}">&gt;_</text>
<text x="${mark + 7}" y="15" fill="${t.labelText}">${esc(label)}</text>
<text x="${lw + 8}" y="15" fill="${t.valueText}">${esc(value)}</text>
</g></svg>`;
}

const out = (body, status = 200) =>
  new Response(body, {
    status,
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'cache-control': `public, max-age=${CACHE_SECONDS}`,
      'access-control-allow-origin': '*',
    },
  });

export async function onRequestGet({ request, params, waitUntil }) {
  const kind = params.action ?? params.kind;
  if (kind !== 'rank' && kind !== 'rating') return out(svg('indie app tools', 'unknown badge', 'dark', 'unknown badge'), 404);
  const q = new URL(request.url).searchParams;
  const app = q.get('app') ?? '';
  const country = (q.get('country') ?? 'us').toLowerCase();
  const theme = q.get('theme') === 'light' ? 'light' : 'dark';
  const color = q.get('color') in COLORS ? q.get('color') : 'green';
  const play = /^[a-zA-Z][\w]*(\.[\w]+)+$/.test(app) && app.length <= 150;
  if ((!play && !/^\d{6,12}$/.test(app)) || !isAllowed(country)) return out(svg('indie app tools', 'invalid app', theme, 'invalid app'), 400);

  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;

  const store = play ? 'Google Play' : 'App Store';
  const label = `${store} · ${country.toUpperCase()}`;
  // The fallback when nothing can be read: still says where the app is.
  let value = `on ${play ? 'Google Play' : 'the App Store'}`;
  let found = false;
  try {
    const a = play ? await playApp(app, country) : await appleApp(app, country);
    if (a) {
      found = true;
      // Rated: the rating. Not rated yet: the category, so the badge still says something.
      value = a.rating ? `★ ${a.rating.toFixed(1)} · ${compact.format(a.ratings)} ratings` : a.genreName || value;
      if (kind === 'rank' && !play && a.genre) {
        const chart = FEEDS[q.get('chart')] ? q.get('chart') : a.free ? 'free' : 'paid';
        const rank = await appleRank(app, country, chart, a.genre).catch(() => null);
        if (rank) value = `#${rank} in ${a.genreName}`;
      }
    }
  } catch {}
  // A fallback badge is cached briefly, so the real one comes back soon.
  if (!found) {
    return new Response(svg(label, value, theme, `${label}: ${value}`, color), {
      headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=300', 'access-control-allow-origin': '*' },
    });
  }
  const res = out(svg(label, value, theme, `${label}: ${value}`, color));
  waitUntil(cache.put(request, res.clone()));
  return res;
}
