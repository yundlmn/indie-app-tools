// /api/stats: the anonymous site stats shown on the home page.
//   GET   totals: visits, online now, countries, tool usage
//   POST  { type: 'visit' | 'ping', sid } or { type: 'event', name, n }
// Needs a D1 database bound as DB to the Pages project; without it the
// endpoint answers 503 and the home page simply hides the stats.
import { EVENTS, openStore } from '../../server/stats-store.js';

const ONLINE_WINDOW = 150_000; // a tab counts as online for 2.5 min after a ping (they ping every 60 s)
const MAX_PER_EVENT = { video: 1, icon: 1, ranking: 1, reviews: 1, keywords: 30 };

// Basic flood guard: requests per minute per connection, kept in memory only
// (per worker instance; nothing is stored).
const LIMIT = 30;
const recent = new Map();
function limited(request) {
  const key = request.headers.get('cf-connecting-ip') ?? 'local';
  const now = Date.now();
  const entry = recent.get(key);
  if (!entry || now > entry.reset) {
    if (recent.size > 10_000) recent.clear();
    recent.set(key, { n: 1, reset: now + 60_000 });
    return false;
  }
  return ++entry.n > LIMIT;
}

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ enabled: false }, 503);
  const store = await openStore(env.DB);
  return json(await store.summary(Date.now() - ONLINE_WINDOW), 200, { 'cache-control': 'public, max-age=15' });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ enabled: false }, 503);
  if (limited(request)) return json({ ok: false }, 429);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false }, 400);
  }
  const sid = typeof body?.sid === 'string' && /^[a-z0-9-]{8,64}$/i.test(body.sid) ? body.sid : null;
  const store = await openStore(env.DB);
  const now = Date.now();

  if (body?.type === 'visit') {
    const country = request.headers.get('cf-ipcountry') ?? '';
    // XX: unknown, T1: Tor.
    await store.visit(/^[A-Z]{2}$/.test(country) && country !== 'XX' && country !== 'T1' ? country : null);
    if (sid) await store.touch(sid, now);
  } else if (body?.type === 'ping') {
    if (!sid) return json({ ok: false }, 400);
    await store.touch(sid, now);
  } else if (body?.type === 'event' && EVENTS.includes(body.name)) {
    const n = Math.min(MAX_PER_EVENT[body.name], Math.max(1, Math.floor(Number(body.n) || 1)));
    await store.count(body.name, n);
  } else {
    return json({ ok: false }, 400);
  }
  return json({ ok: true });
}
