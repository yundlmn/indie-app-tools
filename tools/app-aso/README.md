# ASO Keywords

Paste an App Store link, add up to 30 keywords, pick a store, and see where the
app appears in search for each one.

- **Suggestions:** ideas from the app's own listing (the phrase after the colon
  in its name, its parts, and words its name and description use most), added
  with one click.
- **Results:** your position per keyword (green top 10, amber 11–50, grey when
  not in the first 200), the top 3 apps, and "Top-10 ratings": the median
  rating count of the top 10, a rough measure of how established the
  competition is. Click a keyword for its full top 10.
- **Change since last check:** each check is remembered in the browser, so the
  next one shows ▲/▼ per keyword.
- **Export and links:** CSV of the table; `?id=…&country=…&kw=a,b,c` reopens
  and rechecks the same keywords.

## Data

Apple's public search service, fetched from the browser:
`itunes.apple.com/search?term=…&entity=software&country=…&limit=200`. It
closely follows App Store search but isn't guaranteed to match it exactly, and
returns the first 200 results. Searches run four at a time and are retried
after a pause if Apple refuses one.

Russia, Belarus and Iran are excluded, as in every tool (see
`tools/shared/appstore/countries.js`).

## Files

- `src/main.js`: the page (suggestions, checks, history, results, export)
- `src/style.css`: keyword box, results table and top-10 panel
- `../shared/appstore/apple.js`: `searchApps` and the app lookup, shared with the other App Store tools
