# Niche Research

Type what an app would do ("habit tracker") and see how crowded that niche is
on the App Store or Google Play, in any country: the top 20 apps for the term,
their ratings, when they were released and last updated, and an opportunity
score from 0 to 100.

The score (`src/analyze.js`) weighs four signals from the top results, each
from 0 (no room) to 1 (room for a newcomer):

| Signal | Weight | From |
|---|---|---|
| Competition | 35% | median number of ratings in the top 10, on a log scale (1M ratings → 0) |
| Freshness | 20% | share of the top 10 not updated in a year |
| Quality | 20% | the top 10's average rating below 4.8, or the share rated under 4 stars or not yet |
| Newcomers | 25% | apps released in the last 18 months in the top 20 (5 or more → 1) |

60 and up reads as an opening, 35–59 as possible, below that as hard. Short
findings ("4 of the top 10 haven't been updated in a year") explain it.

- **App Store:** Apple's search API gives everything above in one request.
- **Google Play:** its search (through the site's relay, see
  `functions/api/play/`) has no dates, so freshness and newcomers aren't
  available and the score uses competition and quality; rating counts come
  from looking up each of the top 20.
- **Your niches:** every niche checked is kept in this browser to compare by
  score. CSV export of the top 20.
- Links: `?q=habit+tracker&store=apple&country=us`.
