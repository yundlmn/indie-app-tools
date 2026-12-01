// /api/alerts/*: rank alerts for App Ranking (browser push notifications).
// From the page (the push subscription identifies the browser; no account):
//   GET  key       the VAPID public key the browser subscribes with
//   POST list      { endpoint }                    this browser's watches
//   POST watch     { subscription, lang, watch }   start (or change) one
//   POST unwatch   { endpoint, app? }              stop one, or all
// From the scheduled job (scripts/rank-alerts.mjs), with
// "Authorization: Bearer <ALERTS_TOKEN>":
//   POST plan      what to check
//   POST report    { mode: hourly | daily, results }  fresh ranks
//   POST send      sends a few queued notifications; { left }
// Needs DB (D1), VAPID_PUBLIC, VAPID_PRIVATE and ALERTS_TOKEN; without them
// it answers 503 and the page doesn't offer alerts.
import { texts, LANG_CODES } from '../../../server/alert-texts.js';
import { openAlerts } from '../../../server/alerts-store.js';
import { rateLimit } from '../../../server/rate-limit.js';
import { sendPush, vapid } from '../../../server/web-push.js';
import { isAllowed } from '../../../tools/shared/appstore/country-codes.js';

const SEND_BATCH = 10; // per request: each one is an outgoing fetch and some crypto
const limited = rateLimit(20);

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Only the browsers' own push services, so this never fetches arbitrary URLs.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
function validEndpoint(s) {
  try {
    const u = new URL(s);
    return s.length <= 1000 && u.protocol === 'https:' && PUSH_HOSTS.test(u.hostname);
  } catch {
    return false;
  }
}
const B64URL = /^[A-Za-z0-9_-]+$/;
const text = (s, max) => (typeof s === 'string' && s.trim() && s.length <= max ? s.trim() : null);

// App Store: numeric ids, genre ids, mzstatic icons. Google Play: package
// names, category ids like HEALTH_AND_FITNESS, googleusercontent icons.
function cleanWatch(w) {
  const play = w?.store === 'play';
  const watch = {
    store: play ? 'play' : 'apple',
    app: (play ? /^[a-zA-Z][\w]*(\.[\w]+)+$/.test(w?.app ?? '') && w.app.length <= 150 : /^\d{6,12}$/.test(w?.app)) ? w.app : null,
    name: text(w?.name, 120),
    icon: (play ? /^https:\/\/play-lh\.googleusercontent\.com\/\S{1,400}$/ : /^https:\/\/[a-z0-9-]+\.mzstatic\.com\/\S{1,400}$/).test(w?.icon ?? '') ? w.icon : null,
    country: isAllowed(w?.country) ? w.country : null,
    chart: ['free', 'paid', 'grossing'].includes(w?.chart) ? w.chart : null,
    genre: (play ? /^([A-Z_]{3,40}|all)$/ : /^(\d{1,6}|all)$/).test(w?.genre ?? '') ? w.genre : null,
    genreName: text(w?.genreName, 80),
  };
  return Object.values(watch).every(Boolean) ? watch : null;
}

function authorized(request, env) {
  const got = request.headers.get('authorization') ?? '';
  const want = `Bearer ${env.ALERTS_TOKEN}`;
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

export async function onRequest({ request, env, params }) {
  if (!env.DB || !env.VAPID_PUBLIC || !env.VAPID_PRIVATE || !env.ALERTS_TOKEN) return json({ enabled: false }, 503);
  const action = params.action;
  if (action === 'key' && request.method === 'GET') return json({ key: env.VAPID_PUBLIC });
  if (request.method !== 'POST') return json({ ok: false }, 405);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false }, 400);
  }
  const store = await openAlerts(env.DB);

  // ---------- from the page ----------
  if (['list', 'watch', 'unwatch'].includes(action)) {
    if (limited(request)) return json({ ok: false }, 429);
    if (action === 'watch') {
      const sub = body?.subscription;
      const watch = cleanWatch(body?.watch);
      if (!validEndpoint(sub?.endpoint) || !B64URL.test(sub?.keys?.p256dh ?? '') || !B64URL.test(sub?.keys?.auth ?? '') || !watch) {
        return json({ ok: false }, 400);
      }
      const lang = LANG_CODES.includes(body.lang) ? body.lang : 'en';
      const result = await store.watch(sub, lang, watch);
      return json(result.error ? { ok: false, error: result.error } : { ok: true, watches: result.watches }, result.error ? 409 : 200);
    }
    if (!validEndpoint(body?.endpoint)) return json({ ok: false }, 400);
    if (action === 'list') return json({ ok: true, watches: await store.list(body.endpoint) });
    const app = /^\d{6,12}$/.test(body.app ?? '') ? body.app : null;
    return json({ ok: true, watches: await store.unwatch(body.endpoint, app) });
  }

  // ---------- from the scheduled job ----------
  if (!authorized(request, env)) return json({ ok: false }, 401);

  if (action === 'plan') return json({ watches: await store.plan() });

  if (action === 'report') {
    if (!['hourly', 'daily'].includes(body?.mode) || !Array.isArray(body.results)) return json({ ok: false }, 400);
    return json({ queued: await store.report(body.mode, body.results.slice(0, 100), texts) });
  }

  if (action === 'send') {
    const rows = await store.outbox(SEND_BATCH);
    const authorize = vapid({ publicKey: env.VAPID_PUBLIC, privateKey: env.VAPID_PRIVATE, subject: 'https://indieapptools.com/' });
    const done = [];
    const gone = [];
    let failed = 0;
    await Promise.all(
      rows.map(async (r) => {
        let status = 0;
        try {
          status = await sendPush(r, JSON.parse(r.payload), authorize);
        } catch {}
        if (status === 404 || status === 410) gone.push(r.sub);
        else if (status < 200 || status >= 300) failed++;
        done.push(r.id); // no retries: a missed rank alert isn't worth piling up
      }),
    );
    const left = await store.sent(done, [...new Set(gone)]);
    return json({ sent: done.length - failed - gone.length, gone: gone.length, failed, left });
  }

  return json({ ok: false }, 404);
}
