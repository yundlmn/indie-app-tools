// Sizing up a niche from the apps a search term finds, in order. Four signals,
// each 0..1 where higher means more room for a newcomer:
//   competition  how many ratings the top 10 have (median, on a log scale)
//   freshness    share of the top 10 not updated in a year
//   quality      how weak the top 10's ratings are (average below 4.8, or
//                apps under 4 stars or not rated yet)
//   newcomers    apps in the top 20 released in the last 18 months
// Google Play's search has no dates, so there only competition and quality
// count; the score is the weighted average of the signals available.

const DAY = 86_400_000;
const WEIGHTS = { competition: 0.35, freshness: 0.2, quality: 0.2, newcomers: 0.25 };
const clamp = (x) => Math.max(0, Math.min(1, x));

export function median(values) {
  const v = values.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

const daysSince = (iso, now) => (iso ? (now - new Date(iso).getTime()) / DAY : null);

// apps: [{ rating, ratings, released?, updated?, free }], best match first.
export function analyze(apps, now = Date.now()) {
  const top10 = apps.slice(0, 10);
  const top20 = apps.slice(0, 20);
  const hasDates = top10.some((a) => a.updated);
  const hasCounts = top10.some((a) => a.ratings != null);
  const rated = top10.filter((a) => a.rating);

  const m = {
    count: apps.length,
    medianRatings: hasCounts ? median(top10.map((a) => a.ratings ?? 0)) : null,
    leaders: hasCounts ? top10.filter((a) => (a.ratings ?? 0) >= 100_000).length : null,
    avgRating: rated.length ? rated.reduce((s, a) => s + a.rating, 0) / rated.length : null,
    weak: rated.length ? top10.filter((a) => !a.rating || a.rating < 4).length : null,
    stale: hasDates ? top10.filter((a) => daysSince(a.updated, now) > 365).length : null,
    newcomers: hasDates ? top20.filter((a) => daysSince(a.released, now) < 548).length : null,
    freeShare: top20.length ? top20.filter((a) => a.free).length / top20.length : null,
  };

  const signals = {
    competition: m.medianRatings == null ? null : clamp(1 - Math.log10(m.medianRatings + 1) / 6),
    freshness: m.stale == null || !top10.length ? null : m.stale / top10.length,
    // Store ratings run high, so a weak average or several weak apps both count.
    quality: m.avgRating == null ? null : Math.max(clamp((4.8 - m.avgRating) / 0.8), m.weak / top10.length),
    newcomers: m.newcomers == null ? null : clamp(m.newcomers / 5),
  };
  const used = Object.entries(signals).filter(([, v]) => v != null);
  const weight = used.reduce((s, [k]) => s + WEIGHTS[k], 0);
  const score = weight ? Math.round((100 * used.reduce((s, [k, v]) => s + WEIGHTS[k] * v, 0)) / weight) : null;
  const level = score == null ? null : score >= 60 ? 'good' : score >= 35 ? 'fair' : 'hard';

  // Plain-language findings: [locale key, values], most telling first.
  const insights = [];
  if (m.medianRatings != null) insights.push(['nr.in.median', { ratings: Math.round(m.medianRatings) }]);
  if (m.leaders >= 5) insights.push(['nr.in.giants', { n: m.leaders }]);
  else if (m.leaders === 0) insights.push(['nr.in.noGiants', {}]);
  if (m.stale >= 3) insights.push(['nr.in.stale', { n: m.stale }]);
  else if (m.stale === 0) insights.push(['nr.in.fresh', {}]);
  if (m.weak >= 3) insights.push(['nr.in.weak', { n: m.weak }]);
  else if (m.avgRating >= 4.6) insights.push(['nr.in.loved', { avg: m.avgRating.toFixed(1) }]);
  if (m.newcomers >= 3) insights.push(['nr.in.newcomers', { n: m.newcomers }]);
  else if (m.newcomers === 0) insights.push(['nr.in.noNewcomers', {}]);
  if (m.freeShare != null && m.freeShare < 0.5) insights.push(['nr.in.paid', { pct: Math.round((1 - m.freeShare) * 100) }]);
  if (m.count < 10) insights.push(['nr.in.few', { n: m.count }]);

  return { metrics: m, signals, score, level, insights, hasDates };
}

export const daysAgo = daysSince;
