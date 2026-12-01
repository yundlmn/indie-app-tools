// /api/play/*: Google Play data for the tools. Google Play has no public API
// and doesn't allow requests from other websites, so this relays a few fixed
// kinds of request to play.google.com and returns only what the tools use,
// cached. Nothing is stored, and it can't be used as a general proxy: it only
// ever asks Google Play about the app, chart or term named.
//
//   GET app?app=com.example.app&hl=en&gl=us
//   → { id, name, developer, icon, url, rating, ratings, free, genre, description }
//   GET reviews?app=…&hl=…&gl=…&sort=newest|rating|helpful&token=…
//   → { reviews: [{ id, author, rating, date, text, version, likes, reply }], next }
//   GET chart?chart=topselling_free|topselling_paid|topgrossing&category=HEALTH_AND_FITNESS&gl=…&hl=…
//   GET search?q=habit+tracker&gl=…&hl=…
//   → Google Play's answer as is (1–2 MB): reading it would take more
//     computing time than the free plan allows, so the browser does that
//     (shared/playstore/parse.js).
// The requests and the reading are shared with the command-line tool
// (shared/playstore/requests.js, parse.js).
import { rateLimit } from '../../../server/rate-limit.js';
import { parseApp, parseReviews } from '../../../tools/shared/playstore/parse.js';
import { appRequest, chartRequest, CHARTS, REVIEW_SORT, reviewsRequest, searchRequest } from '../../../tools/shared/playstore/requests.js';

// 10 languages × 10 pages of reviews is 100 requests; cached answers don't count.
const limited = rateLimit(150);
const CACHE_SECONDS = { app: 3600, reviews: 300, chart: 1800, search: 1800 };

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...extra } });
const cached = (action) => ({ 'cache-control': `public, max-age=${CACHE_SECONDS[action]}` });

async function ask([url, init]) {
  try {
    return await fetch(url, init);
  } catch {
    return null;
  }
}

export async function onRequestGet({ request, params, waitUntil }) {
  const action = params.action;
  if (!(action in CACHE_SECONDS)) return json({ error: 'not found' }, 404);
  const q = new URL(request.url).searchParams;
  const app = q.get('app') ?? '';
  const hl = (q.get('hl') ?? 'en').toLowerCase();
  const gl = (q.get('gl') ?? 'us').toLowerCase();
  const sort = REVIEW_SORT[q.get('sort') ?? 'newest'];
  const token = q.get('token') ?? null;
  const term = (q.get('q') ?? '').trim();
  const chart = q.get('chart') ?? '';
  const category = q.get('category') ?? '';

  const validApp = /^[a-zA-Z][\w]*(\.[\w]+)+$/.test(app) && app.length <= 150;
  if (!/^[a-z]{2}$/.test(hl) || !/^[a-z]{2}$/.test(gl)) return json({ error: 'bad request' }, 400);
  if ((action === 'app' || action === 'reviews') && !validApp) return json({ error: 'bad request' }, 400);
  if (action === 'reviews' && (!sort || (token && !/^[\w\-=+/]{1,500}$/.test(token)))) return json({ error: 'bad request' }, 400);
  if (action === 'chart' && (!Object.values(CHARTS).includes(chart) || !/^[A-Z_]{3,40}$/.test(category))) return json({ error: 'bad request' }, 400);
  if (action === 'search' && (!term || term.length > 100)) return json({ error: 'bad request' }, 400);

  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  if (limited(request)) return json({ error: 'slow down' }, 429);

  const req =
    action === 'app'
      ? appRequest(app, hl, gl)
      : action === 'reviews'
        ? reviewsRequest(app, hl, gl, sort, token)
        : action === 'chart'
          ? chartRequest(chart, category, hl, gl)
          : searchRequest(term, hl, gl);
  const res = await ask(req);
  if (!res) return json({ error: 'Google Play didn’t answer' }, 502);
  if (action === 'app' && res.status === 404) return json({ error: 'not found' }, 404);
  if (!res.ok) return json({ error: `Google Play answered ${res.status}` }, 502);

  let out;
  if (action === 'chart' || action === 'search') {
    out = new Response(res.body, { headers: { 'content-type': 'text/plain; charset=utf-8', ...cached(action) } });
  } else {
    try {
      const text = await res.text();
      out = json(action === 'app' ? parseApp(text, app) : parseReviews(text), 200, cached(action));
    } catch (err) {
      return json({ error: err.message }, 502);
    }
  }
  waitUntil(cache.put(request, out.clone()));
  return out;
}
