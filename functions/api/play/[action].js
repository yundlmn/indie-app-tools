// /api/play/*: Google Play data for the tools. Google Play has no public API
// and doesn't allow requests from other websites, so this relays two fixed
// kinds of request to play.google.com and returns only what the tools use,
// cached. Nothing is stored, and it can't be used as a general proxy: it only
// ever asks Google Play about the app named.
//
//   GET app?app=com.example.app&hl=en&gl=us
//   → { id, name, developer, icon, url, rating, ratings, free, genre }
//   GET reviews?app=…&hl=…&gl=…&sort=newest|rating|helpful&token=…
//   → { reviews: [{ id, author, rating, date, text, version, likes, reply }], next }
import { rateLimit } from '../../../server/rate-limit.js';

// 10 languages × 10 pages of reviews is 100 requests; cached answers don't count.
const limited = rateLimit(150);
const PAGE = 100;
const SORT = { helpful: 1, newest: 2, rating: 3 };
const CACHE_SECONDS = { app: 3600, reviews: 300 };

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...extra } });

export async function onRequestGet({ request, params, waitUntil }) {
  const action = params.action;
  if (action !== 'app' && action !== 'reviews') return json({ error: 'not found' }, 404);
  const url = new URL(request.url);
  const q = url.searchParams;
  const app = q.get('app') ?? '';
  const hl = (q.get('hl') ?? 'en').toLowerCase();
  const gl = (q.get('gl') ?? 'us').toLowerCase();
  const sort = SORT[q.get('sort') ?? 'newest'];
  const token = q.get('token') ?? null;
  if (!/^[a-zA-Z][\w]*(\.[\w]+)+$/.test(app) || app.length > 150 || !/^[a-z]{2}$/.test(hl) || !/^[a-z]{2}$/.test(gl) || !sort) {
    return json({ error: 'bad request' }, 400);
  }
  if (token && !/^[\w\-=+/]{1,500}$/.test(token)) return json({ error: 'bad token' }, 400);

  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  if (limited(request)) return json({ error: 'slow down' }, 429);

  const out = await (action === 'app' ? appDetails(app, hl, gl) : reviewPage(app, hl, gl, sort, token));
  if (out.ok) waitUntil(cache.put(request, out.clone()));
  return out;
}

// The app's store page carries its details as schema.org data; only that
// small block is read.
async function appDetails(app, hl, gl) {
  const page = `https://play.google.com/store/apps/details?id=${app}&hl=${hl}&gl=${gl}`;
  let res;
  try {
    res = await fetch(page);
  } catch {
    return json({ error: 'Google Play didn’t answer' }, 502);
  }
  if (res.status === 404) return json({ error: 'not found' }, 404);
  if (!res.ok) return json({ error: `Google Play answered ${res.status}` }, 502);
  const html = await res.text();
  const start = html.indexOf('<script type="application/ld+json"');
  let d = null;
  try {
    const open = html.indexOf('>', start) + 1;
    d = JSON.parse(html.slice(open, html.indexOf('</script>', open)));
  } catch {}
  if (start < 0 || d?.['@type'] !== 'SoftwareApplication') return json({ error: 'unexpected answer from Google Play' }, 502);
  return json(
    {
      id: app,
      name: d.name,
      developer: d.author?.name ?? '',
      icon: d.image ? `${d.image}=w256` : '',
      url: `https://play.google.com/store/apps/details?id=${app}`,
      rating: d.aggregateRating ? Number(d.aggregateRating.ratingValue) : null,
      ratings: d.aggregateRating ? Number(d.aggregateRating.ratingCount) : 0,
      free: !d.offers?.some((o) => Number(o.price) > 0),
      genre: d.applicationCategory ?? '',
    },
    200,
    { 'cache-control': `public, max-age=${CACHE_SECONDS.app}` },
  );
}

async function reviewPage(app, hl, gl, sort, token) {
  const inner = JSON.stringify([null, null, [2, sort, [PAGE, null, token], null, []], [app, 7]]);
  let res;
  try {
    res = await fetch(`https://play.google.com/_/PlayStoreUi/data/batchexecute?rpcids=UsvDTd&hl=${hl}&gl=${gl}&rt=c`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: new URLSearchParams({ 'f.req': JSON.stringify([[['UsvDTd', inner, null, 'generic']]]) }),
    });
  } catch {
    return json({ error: 'Google Play didn’t answer' }, 502);
  }
  if (!res.ok) return json({ error: `Google Play answered ${res.status}` }, 502);

  // The answer is a few length-prefixed lines; ours starts with ["wrb.fr","UsvDTd".
  const text = await res.text();
  const line = text.split('\n').find((l) => l.startsWith('[["wrb.fr","UsvDTd"'));
  let data = null;
  try {
    const payload = JSON.parse(line)[0][2];
    data = payload ? JSON.parse(payload) : [[], null];
  } catch {
    return json({ error: 'unexpected answer from Google Play' }, 502);
  }
  const reviews = (data[0] ?? []).map((r) => ({
    id: r[0],
    author: r[1]?.[0] ?? '',
    rating: r[2],
    date: r[5]?.[0] ? new Date(r[5][0] * 1000).toISOString() : '',
    text: r[4] ?? '',
    version: r[10] ?? '',
    likes: r[6] ?? 0,
    reply: r[7]?.[1] ? { text: r[7][1], date: r[7][2]?.[0] ? new Date(r[7][2][0] * 1000).toISOString() : '' } : null,
  }));
  return json({ reviews, next: data[1]?.[1] ?? null }, 200, { 'cache-control': `public, max-age=${CACHE_SECONDS.reviews}` });
}
