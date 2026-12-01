// /api/appstore/reviews: the reviews shown on an app's public App Store page.
// A fallback for Review Export while Apple's review feed returns none (seen
// December 2026): the page has about 10 per country, Apple's pick rather than
// the newest. The page doesn't allow requests from other websites, so it's
// fetched here, reduced to the reviews and cached; nothing is stored.
//
//   GET ?id=570060128&country=us
//   → { reviews: [{ id, title, text, rating, author, date }] }
import { isAllowed } from '../../../tools/shared/appstore/country-codes.js';
import { pageUrl, parsePageReviews } from '../../../tools/shared/appstore/page-reviews.js';
import { rateLimit } from '../../../server/rate-limit.js';

const limited = rateLimit(150);
const CACHE_SECONDS = 3600;

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...extra } });

export async function onRequestGet({ request, waitUntil }) {
  const q = new URL(request.url).searchParams;
  const id = q.get('id') ?? '';
  const country = q.get('country') ?? '';
  if (!/^\d{6,12}$/.test(id) || !isAllowed(country)) return json({ error: 'bad request' }, 400);

  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  if (limited(request)) return json({ error: 'slow down' }, 429);

  let res;
  try {
    res = await fetch(pageUrl(id, country));
  } catch {
    return json({ error: 'the App Store didn’t answer' }, 502);
  }
  if (res.status === 404) return json({ reviews: [] }, 200, { 'cache-control': `public, max-age=${CACHE_SECONDS}` });
  if (!res.ok) return json({ error: `the App Store answered ${res.status}` }, 502);

  let reviews;
  try {
    reviews = parsePageReviews(await res.text());
  } catch (err) {
    return json({ error: err.message }, 502);
  }
  const out = json({ reviews }, 200, { 'cache-control': `public, max-age=${CACHE_SECONDS}` });
  waitUntil(cache.put(request, out.clone()));
  return out;
}
