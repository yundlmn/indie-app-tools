// Apple's public App Store data, fetched straight from the browser (both
// endpoints allow cross-origin requests):
//   lookup  itunes.apple.com/lookup: an app's name, icon, categories, price
//   charts  itunes.apple.com/<country>/rss/<chart>/limit=100/genre=<id>/json:
//           the top 100 of a category, the most Apple publishes (the App Store
//           app shows 200, but places 101–200 aren't in any public feed)
//   reviews itunes.apple.com/<country>/rss/customerreviews/page=<n>/id=<id>/…:
//           the 500 most recent written reviews per country, 50 a page. Since
//           December 2026 it has returned none; then the ~10 reviews on the
//           app's App Store page are used, through the site's relay
//           (functions/api/appstore/reviews.js), marked source: 'page'.
//   search  itunes.apple.com/search: the apps a keyword finds, in order (close
//           to, but not guaranteed identical to, App Store search)

export const CHART_SIZE = 100;

// chart id → feed name. The tools show free or paid (matching the app) and grossing.
export const CHARTS = {
  free: { feed: 'topfreeapplications' },
  paid: { feed: 'toppaidapplications' },
  grossing: { feed: 'topgrossingapplications' },
};

// Accepts an App Store link (apps.apple.com/ua/app/name/id123…), "id123" or
// "123". Returns { id, country } (country null when the input has none).
export function parseAppInput(text) {
  const s = text.trim();
  const id = s.match(/id(\d{6,})/)?.[1] ?? s.match(/^(\d{6,})$/)?.[1];
  if (!id) return null;
  const country = s.match(/apps\.apple\.com\/([a-z]{2})\//i)?.[1]?.toLowerCase() ?? null;
  return { id, country };
}

const cache = new Map();
function getJson(url) {
  if (!cache.has(url)) {
    const p = fetch(url).then((res) => {
      if (!res.ok) throw Object.assign(new Error(`Apple returned ${res.status}`), { status: res.status });
      return res.json();
    });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return cache.get(url);
}

// The app as sold in `country` (falls back to the US store, then any result).
export async function lookupApp(id, country = 'us') {
  for (const c of [...new Set([country, 'us'])]) {
    const data = await getJson(`https://itunes.apple.com/lookup?id=${id}&country=${c}`);
    const r = data.results?.find((x) => x.kind === 'software' || x.wrapperType === 'software');
    if (r) {
      return {
        id: String(r.trackId),
        name: r.trackName,
        developer: r.sellerName ?? r.artistName,
        icon: r.artworkUrl512 ?? r.artworkUrl100,
        url: r.trackViewUrl,
        free: !r.price,
        price: r.formattedPrice,
        rating: r.averageUserRating ?? null,
        ratings: r.userRatingCount ?? 0,
        // [{ id, name }], primary first; games add sub-genres (Action, …)
        genres: (r.genreIds ?? []).map((g, i) => ({ id: g, name: r.genres?.[i] ?? g })),
        primaryGenre: String(r.primaryGenreId),
        description: r.description ?? '',
        store: c,
      };
    }
  }
  throw Object.assign(new Error('App not found. Check the link, or that the app is on the App Store.'), { code: 'notFound' });
}

// Top 100 for a country, chart and genre ('all' for every category):
// [{ id, name, developer, icon, url }] in rank order.
export async function fetchChart(country, chart, genre) {
  const g = genre && genre !== 'all' ? `/genre=${genre}` : '';
  const data = await getJson(`https://itunes.apple.com/${country}/rss/${CHARTS[chart].feed}/limit=${CHART_SIZE}${g}/json`);
  let entries = data.feed?.entry ?? [];
  if (!Array.isArray(entries)) entries = [entries];
  return {
    updated: data.feed?.updated?.label ?? null,
    apps: entries.map((e) => ({
      id: e.id.attributes['im:id'],
      name: e['im:name'].label,
      developer: e['im:artist']?.label ?? '',
      icon: e['im:image']?.at(-1)?.label ?? '',
      url: e.id.label,
    })),
  };
}

// The most recent written reviews of an app in one country, newest first:
// up to 10 pages of 50, the most Apple publishes. Ratings without a review
// aren't included. onPage(reviewsSoFar) reports progress.
export const REVIEW_PAGES = 10;
export async function fetchReviews(id, country, onPage) {
  const reviews = [];
  for (let page = 1; page <= REVIEW_PAGES; page++) {
    const data = await getJson(`https://itunes.apple.com/${country}/rss/customerreviews/page=${page}/id=${id}/sortby=mostrecent/json`);
    let entries = data.feed?.entry ?? [];
    if (!Array.isArray(entries)) entries = [entries];
    // Some feeds start with an entry describing the app itself; skip it.
    const page_ = entries
      .filter((e) => e['im:rating'])
      .map((e) => ({
        id: e.id?.label ?? '',
        country,
        date: e.updated?.label ?? '',
        rating: Number(e['im:rating'].label),
        title: e.title?.label ?? '',
        text: e.content?.label ?? '',
        version: e['im:version']?.label ?? '',
        author: e.author?.name?.label ?? '',
        votes: Number(e['im:voteCount']?.label ?? 0),
        helpful: Number(e['im:voteSum']?.label ?? 0),
      }));
    reviews.push(...page_);
    onPage?.(reviews.length);
    if (entries.length < 50) break;
  }
  if (!reviews.length) return pageReviews(id, country);
  return reviews;
}

// The reviews on the app's public App Store page (Apple's pick, not the newest).
async function pageReviews(id, country) {
  try {
    const res = await fetch(`/api/appstore/reviews?${new URLSearchParams({ id, country })}`);
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) return [];
    const data = await res.json();
    return (data.reviews ?? []).map((r) => ({
      id: r.id,
      country,
      date: r.date,
      rating: r.rating,
      title: r.title,
      text: r.text,
      version: '',
      author: r.author,
      votes: 0,
      helpful: 0,
      source: 'page',
    }));
  } catch {
    return [];
  }
}

// Apps found by a search term in a country, in result order (up to 200):
// [{ id, name, developer, icon, url, rating, ratings, released, updated,
//    price, free, genre }]. Apple asks for gentle use of this endpoint, so
// refusals (403/429) are retried after a pause.
export const SEARCH_LIMIT = 200;
export async function searchApps(term, country) {
  // Spaces as "+", as in Apple's own documentation (term=jack+johnson): with
  // %20 the results can differ, e.g. "learn spanish" leaves out Duolingo.
  const url = `https://itunes.apple.com/search?${new URLSearchParams({ term, entity: 'software', country, limit: SEARCH_LIMIT })}`;
  for (let attempt = 0; ; attempt++) {
    try {
      const data = await getJson(url);
      return (data.results ?? []).map((r) => ({
        id: String(r.trackId),
        name: r.trackName,
        developer: r.sellerName ?? r.artistName,
        icon: r.artworkUrl100 ?? r.artworkUrl60,
        url: r.trackViewUrl,
        rating: r.averageUserRating ?? null,
        ratings: r.userRatingCount ?? 0,
        released: r.releaseDate ?? null,
        updated: r.currentVersionReleaseDate ?? null,
        price: r.formattedPrice ?? '',
        free: !r.price,
        genre: r.primaryGenreName ?? '',
      }));
    } catch (err) {
      if (![403, 429].includes(err.status) || attempt >= 3) throw err;
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
    }
  }
}

// Runs fn over items, `limit` at a time, reporting progress as each settles.
export async function pool(items, limit, fn, onProgress) {
  const results = new Array(items.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i]);
      } catch (err) {
        results[i] = { error: err };
      }
      onProgress?.(++done, items.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
