// The rank-alerts job, run by .github/workflows/rank-alerts.yml.
//   hourly  each watched app's chart (and the overall chart) in its own store
//   daily   the watched categories in every other store
// It loads the App Store's and Google Play's charts (each one once, however
// many apps are watched in it), sends the site only the ranks, then has it
// send the notifications. Google Play is asked directly, with the same
// requests as the site's relay (tools/shared/playstore/).
// Doing the chart loading here keeps the site within Cloudflare's free plan.
//
//   ALERTS_TOKEN=… node scripts/rank-alerts.mjs hourly|daily [--dry]
// SITE_URL overrides the site (default https://indieapptools.com); --dry
// prints what would be reported instead of reporting it.
import { fetchChart, pool } from '../tools/shared/appstore/apple.js';
import { ALL } from '../tools/shared/appstore/country-codes.js';
import { overallChart, parseChart } from '../tools/shared/playstore/parse.js';
import { chartRequest, CHARTS } from '../tools/shared/playstore/requests.js';

const mode = process.argv[2];
const dry = process.argv.includes('--dry');
const SITE = process.env.SITE_URL ?? 'https://indieapptools.com';
if (!['hourly', 'daily'].includes(mode)) throw new Error('usage: rank-alerts.mjs hourly|daily [--dry]');

// Not set up (no token here, or the site answers 503): nothing to do.
if (!process.env.ALERTS_TOKEN && !dry) {
  console.log('ALERTS_TOKEN not set; rank alerts are off.');
  process.exit(0);
}

async function api(action, body = {}) {
  const res = await fetch(`${SITE}/api/alerts/${action}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.ALERTS_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.status === 503) {
    console.log('The site has rank alerts turned off (503).');
    process.exit(0);
  }
  if (!res.ok) throw new Error(`${action}: ${res.status} ${await res.text()}`);
  return res.json();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function playChart(country, kind, category) {
  const [url, init] = chartRequest(CHARTS[kind], category, 'en', country);
  const res = await fetch(url, init);
  if (!res.ok) throw Object.assign(new Error(`Google Play answered ${res.status}`), { status: res.status === 404 ? 404 : 500 });
  return parseChart(await res.text());
}

// A chart's app ids in rank order, or null if the store wouldn't give it.
// Google Play's overall chart is per kind of app: games have their own.
async function chart(store, country, kind, genre) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (store === 'play') return (await playChart(country, kind, genre === 'all' ? 'APPLICATION' : genre)).map((a) => a.id);
      return (await fetchChart(country, kind, genre)).apps.map((a) => a.id);
    } catch (err) {
      // 404: the store has no such chart (normal for small stores and some categories).
      if (err.status === 404 || err.status === 400) return [];
      await sleep(3000 * (attempt + 1));
    }
  }
  return null;
}

const { watches } = await api('plan');
console.log(`${mode}: ${watches.length} watches`);
if (!watches.length) process.exit(0);

// Which charts to load. A Google Play watch's overall chart follows its
// category (games: GAME); an App Store one is "all".
const key = (store, country, kind, genre) => `${store}|${country}|${kind}|${genre}`;
const overall = (w) => (w.store === 'play' && w.genre !== 'all' ? overallChart(w.genre) : 'all');
const wanted = new Set();
for (const w of watches) {
  w.store ??= 'apple';
  if (mode === 'hourly') {
    wanted.add(key(w.store, w.country, w.chart, w.genre));
    wanted.add(key(w.store, w.country, w.chart, overall(w)));
  } else {
    for (const c of ALL) if (c !== w.country) wanted.add(key(w.store, c, w.chart, w.genre));
  }
}
const charts = new Map();
const started = Date.now();
await pool([...wanted], 6, async (k) => charts.set(k, await chart(...k.split('|'))));
const failed = [...charts.values()].filter((v) => v === null).length;
console.log(`loaded ${charts.size - failed} of ${charts.size} charts in ${Math.round((Date.now() - started) / 1000)} s`);

// Ranks per watch; a chart that failed to load is left out (unknown, not "dropped out").
const rankIn = (k, app) => {
  const ids = charts.get(k);
  if (!ids) return undefined;
  const i = ids.indexOf(app);
  return i >= 0 ? i + 1 : null;
};
const results = watches.map((w) => {
  if (mode === 'hourly') {
    const r = { id: w.id };
    const all = rankIn(key(w.store, w.country, w.chart, overall(w)), w.app);
    if (all !== undefined) r.all = all;
    if (w.genre !== 'all') {
      const cat = rankIn(key(w.store, w.country, w.chart, w.genre), w.app);
      if (cat !== undefined) r.cat = cat;
    }
    return r;
  }
  const cat = {};
  for (const c of ALL) {
    if (c === w.country) continue;
    const rank = rankIn(key(w.store, c, w.chart, w.genre), w.app);
    if (rank !== undefined) cat[c] = rank;
  }
  return { id: w.id, cat };
});

if (dry) {
  console.log(JSON.stringify(results.map((r) => (mode === 'daily' ? { id: r.id, charting: Object.entries(r.cat).filter(([, v]) => v) } : r))));
  process.exit(0);
}

let queued = 0;
for (let i = 0; i < results.length; i += 50) queued += (await api('report', { mode, results: results.slice(i, i + 50) })).queued;
console.log(`queued ${queued} notifications`);

let sent = 0;
let gone = 0;
for (let i = 0; i < 1000; i++) {
  const r = await api('send');
  sent += r.sent;
  gone += r.gone;
  if (!r.left) break;
}
console.log(`sent ${sent}${gone ? `, ${gone} browsers unsubscribed` : ''}`);
