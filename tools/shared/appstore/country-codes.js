// App Store country codes, without any browser code, so the rank-alerts job
// (scripts/rank-alerts.mjs) and the server can use them too. See countries.js.
//
// Deliberately left out: Russia (ru), Belarus (by) and Iran (ir).

// The bigger markets, scanned by default.
export const MAJOR = [
  'us', 'gb', 'ca', 'au', 'de', 'fr', 'it', 'es', 'nl', 'se', 'no', 'dk', 'fi', 'pl', 'ua',
  'ch', 'at', 'be', 'ie', 'pt', 'br', 'mx', 'jp', 'kr', 'in', 'tr', 'sa', 'ae', 'sg', 'nz',
];

// Every other App Store country, for the full scan.
const OTHERS = [
  'ag', 'ai', 'al', 'am', 'ao', 'ar', 'az', 'bb', 'bf', 'bg', 'bh', 'bj', 'bm', 'bn', 'bo',
  'bs', 'bt', 'bw', 'bz', 'cg', 'cl', 'cn', 'co', 'cr', 'cv', 'cy', 'cz', 'dm', 'do',
  'dz', 'ec', 'ee', 'eg', 'fj', 'fm', 'gd', 'gh', 'gm', 'gr', 'gt', 'gw', 'gy', 'hk', 'hn',
  'hr', 'hu', 'id', 'il', 'is', 'jm', 'jo', 'ke', 'kg', 'kh', 'kn', 'kw', 'ky', 'kz', 'la',
  'lb', 'lc', 'lk', 'lr', 'lt', 'lu', 'lv', 'md', 'mg', 'mk', 'ml', 'mn', 'mo', 'mr', 'ms',
  'mt', 'mu', 'mw', 'my', 'mz', 'na', 'ne', 'ng', 'ni', 'np', 'om', 'pa', 'pe', 'pg', 'ph',
  'pk', 'pw', 'py', 'qa', 'ro', 'rw', 'sb', 'sc', 'si', 'sk', 'sl', 'sn', 'sr', 'st', 'sv',
  'sz', 'tc', 'td', 'th', 'tj', 'tm', 'tn', 'tt', 'tw', 'tz', 'ug', 'uy', 'uz', 'vc', 've',
  'vg', 'vn', 'ye', 'za', 'zm', 'zw',
];

export const ALL = [...MAJOR, ...OTHERS];

export const isAllowed = (code) => ALL.includes(code);

export const flag = (code) => String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));
