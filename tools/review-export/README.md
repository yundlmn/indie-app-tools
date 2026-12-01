# Review Export

Paste an App Store link to read, filter and download the app's reviews.

- **Stores:** starts with the store in the link (or the US), and can add any
  other store, the 30 major ones, or all ~150. 30 stores of a busy app take
  about ten seconds.
- **Summary:** the average rating and a 5→1 star breakdown of the reviews in
  view; click a bar to filter by that rating.
- **Filters:** text search (title, review, author), store, app version, and
  sorting by date, rating or helpfulness.
- **Export:** what's in view, as CSV (UTF-8 with BOM, so Excel shows every
  language correctly; cells that look like formulas are escaped) or JSON.
- **Links:** `?id=…&country=…` opens that app and store.

## Data

Apple's public reviews feed, fetched from the browser:
`itunes.apple.com/<country>/rss/customerreviews/page=<1–10>/id=<id>/sortby=mostrecent/json`.
It returns each country's **500 most recent written reviews** (10 pages of 50).
Older reviews and star ratings without text are only in App Store Connect.

Russia, Belarus and Iran are excluded, as in every tool (see
`tools/shared/appstore/countries.js`).

## Files

- `src/main.js`: the page (lookup, fetching, filters, export)
- `src/style.css`: summary, filters and review cards
- `../shared/appstore/apple.js`: `fetchReviews` and the app lookup, shared with App Ranking
