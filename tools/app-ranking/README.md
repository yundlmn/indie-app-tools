# App Ranking

Paste an App Store link and see where the app ranks in its category: the
store's Top Free or Top Paid chart (whichever matches the app) and Top
Grossing, for any App Store country, with the full top 100 around it.

- **Other countries:** scans the same category in 30 major stores (about 8 MB,
  ten seconds) or all ~150 (about 40 MB, a minute) and lists every store the
  app charts in.
- **Change since last check:** each check is remembered in the browser, so the
  next visit shows how the rank moved ("▲ Up 3 since 28 Nov").
- **Sharing:** for a ranked app, a 1080×1080 image for socials (download, the
  system share sheet where supported, or copy a text line with a link). A top-10
  rank gets a little confetti.
- **Rank alerts:** a browser notification, even with the page closed, when the
  app enters or leaves the top 100, hits a new best or moves 10+ places in its
  store (checked hourly; moves at most once a day), plus a daily summary of the
  other stores it entered or left. Up to 5 apps per browser, no sign-up.
- **Badges:** "Get a badge" gives embed code (HTML or Markdown) for a live SVG
  badge, `/api/badge/rank` ("#3 in Productivity") or `/api/badge/rating`
  ("★ 4.8 · 12K ratings"), dark or light, that links back to the ranking.
  Rank badges are App Store only (Google Play's charts are too large to read
  on the free plan), so Play apps get the rating badge. Cached for an hour
  (`functions/api/badge/`).
- **Links:** the page URL (`?id=…&country=…&genre=…&chart=…`) opens that exact
  chart, so results can be bookmarked or shared.

## Data

Everything is fetched straight from the browser from Apple's public endpoints,
which allow cross-origin requests, so no server is involved (except for rank
alerts, below):

- `itunes.apple.com/lookup?id=…`: the app's name, icon, categories and price
- `itunes.apple.com/<country>/rss/<chart>/limit=100/genre=<id>/json`: a chart

Apple publishes the top **100** of each chart. The App Store app shows 200, but
places 101–200 come from a private API and aren't available here.

## Rank alerts

The browser subscribes to Web Push with the site's public VAPID key; the site
stores that subscription and what it watches (no account, email or IP), and
sends notifications from Cloudflare with Web Crypto (`server/web-push.js`).

- `.github/workflows/rank-alerts.yml` runs `scripts/rank-alerts.mjs` hourly
  (each watched app's own store) and daily (every other store). The job loads
  Apple's charts, each one once however many apps are watched in it, and sends
  the site only the ranks; the site compares them with the last ones
  (`server/alerts-store.js`), queues notifications, and the job has it send them
  a few at a time. Keeping the chart loading in GitHub Actions keeps the site
  within Cloudflare's free plan.
- Limits: 5 apps per browser and 5,000 alerts in total. Alerts are deleted when
  stopped, when the push service says the browser is gone, or after 6 months
  without a visit to App Ranking.
- Optional for a copy of the site: without the setup below, `/api/alerts/key`
  answers 503 and the page doesn't offer alerts.

Setup: `node scripts/vapid-keys.mjs` prints a key pair. In the Cloudflare Pages
project add `VAPID_PUBLIC`, `VAPID_PRIVATE` (secret) and `ALERTS_TOKEN` (secret,
any long random string), next to the D1 binding `DB`; add the same
`ALERTS_TOKEN` as a GitHub Actions secret. Test without sending anything:
`ALERTS_TOKEN=… node scripts/rank-alerts.mjs hourly --dry`.

## Countries

Russia, Belarus and Iran are deliberately excluded: they're never listed,
scanned or opened, and links to those stores open the US store instead. The
list in `tools/shared/appstore/country-codes.js` is an allow-list; keep them out of it.

## Files

- `../shared/appstore/apple.js`: lookup, charts, link parsing, a small request pool (shared with other tools)
- `../shared/appstore/countries.js`: App Store countries, names and flags (shared)
- `src/share.js`: the share image and confetti
- `src/alerts.js`: the rank-alerts button and list
- `src/main.js`: the page
- `../../public/app-ranking/alerts-sw.js`: the service worker that shows notifications
