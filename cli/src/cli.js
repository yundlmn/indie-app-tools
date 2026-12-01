// indie-app-tools: the store tools from indieapptools.com in the terminal.
//   indie-app-tools ranking <app> [--country us] [--chart free|paid|grossing] [--category <id>|all] [--scan major|all]
//   indie-app-tools keywords <app> <keyword>... [--country us]
//   indie-app-tools reviews <app> [--country us,gb|major|all] [--lang en,de|major] [--limit 500]
//   indie-app-tools niche <term> [--play] [--country us]
//   indie-app-tools mcp          (an MCP server for AI assistants, over stdio)
// Every command takes --json (and keywords/reviews/niche take --csv).
import en from '../../tools/shared/locales/en.js';
import { appInfo, keywords, niche, parseApp, ranking, reviews, UserError } from './stores.js';
import { serveMcp } from './mcp.js';
import { VERSION } from './version.js';

const HELP = `indie-app-tools ${VERSION} — free App Store and Google Play tools (indieapptools.com)

Usage
  indie-app-tools ranking  <app>                where it ranks in its category and overall
      --country us   --chart free|paid|grossing   --category <id>|all   --scan major|all
  indie-app-tools keywords <app> <keyword>...   its search position for each keyword
      --country us
  indie-app-tools reviews  <app>                the newest reviews
      --country us,gb | major | all   (App Store)   --lang en,de | major   (Google Play)   --limit 500
  indie-app-tools niche    <term>               how crowded a niche is: top apps and a 0–100 score
      --country us   --play
  indie-app-tools info     <app>                name, developer, rating, category
  indie-app-tools mcp                           run as an MCP server for AI assistants

  <app> is a store link, an App Store ID (id570060128) or a package name (com.duolingo).
  Output: readable tables, or --json (all commands) / --csv (keywords, reviews, niche).

Examples
  npx indie-app-tools ranking https://apps.apple.com/us/app/duolingo/id570060128 --scan major
  npx indie-app-tools keywords com.duolingo "learn spanish" "language app" --country de
  npx indie-app-tools reviews id570060128 --country us,gb --csv > reviews.csv
  npx indie-app-tools niche "habit tracker" --json
`;

// ---------- arguments ----------
function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, inline] = a.slice(2).split('=', 2);
      if (inline !== undefined) flags[k] = inline;
      else if (argv[i + 1] && !argv[i + 1].startsWith('--')) flags[k] = argv[++i];
      else flags[k] = true;
    } else if (a === '-h') flags.help = true;
    else if (a === '-v') flags.version = true;
    else positional.push(a);
  }
  return { positional, flags };
}
const list = (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : null);

// ---------- output ----------
const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const green = paint(32);
const dim = paint(2);
const bold = paint(1);
const yellow = paint(33);
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = (c) => regionNames.of(c.toUpperCase()) ?? c;
const flag = (c) => String.fromCodePoint(...[...c.toUpperCase()].map((ch) => 0x1f1a5 + ch.charCodeAt(0)));

function table(rows, align = []) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => [...String(r[i] ?? '')].length)));
  return rows
    .map((r, ri) => {
      const line = r.map((c, i) => (align[i] === 'r' ? String(c ?? '').padStart(widths[i]) : String(c ?? '').padEnd(widths[i]))).join('  ');
      return ri === 0 ? dim(line) : line;
    })
    .join('\n');
}

function csv(header, rows) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return [header.join(','), ...rows.map((r) => r.map(cell).join(','))].join('\n');
}

function t(key, vars = {}) {
  let v = en[key] ?? key;
  if (typeof v === 'object') v = vars.n === 1 ? v.one : v.other;
  return v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}
// The findings' texts, as on the website (rating counts shown abbreviated).
export const findingText = ([key, vars]) => t(key, vars.ratings == null ? vars : { count: compact.format(vars.ratings), ...(vars.ratings === 1 && { n: 1 }) });

const storeName = (s) => (s === 'play' ? 'Google Play' : 'App Store');

// ---------- commands ----------
const COMMANDS = {
  async info([app], f) {
    const r = await appInfo(parseApp(app), f.country ?? 'us');
    if (f.json) return r;
    return [
      `${bold(r.name)}  ${dim(r.developer)}`,
      `${storeName(r.store)} · ${r.category.name} · ${r.free ? 'Free' : (r.price ?? 'Paid')} · ${r.rating ? `★ ${r.rating.toFixed(1)} (${compact.format(r.ratings)} ratings)` : 'no ratings yet'}`,
      dim(r.url),
    ].join('\n');
  },

  async ranking([app], f) {
    const r = await ranking(parseApp(app), { country: f.country, chart: f.chart, category: f.category, scan: f.scan === true ? 'major' : f.scan });
    if (f.json) return r;
    const where = `${r.category.name} · Top ${r.chart[0].toUpperCase()}${r.chart.slice(1)} · ${flag(r.country)} ${countryName(r.country)}`;
    const lines = [
      `${bold(r.app.name)}  ${dim(`${r.app.developer} · ${storeName(r.app.store)}`)}`,
      r.rank ? `${green(`#${r.rank}`)} in ${where}` : `${yellow(`not in the top ${r.chartSize}`)} of ${where}`,
    ];
    if (r.category.id !== 'all') lines.push(dim(r.overallRank ? `#${r.overallRank} in the overall chart` : `not in the overall top ${r.chartSize}`));
    if (r.otherCountries) {
      lines.push('', `Charts in ${r.otherCountries.length} of ${r.scanned} other stores:`);
      if (r.otherCountries.length) lines.push(table([['store', 'rank'], ...r.otherCountries.map((o) => [`${flag(o.country)} ${countryName(o.country)}`, `#${o.rank}`])], ['', 'r']));
    }
    return lines.join('\n');
  },

  async keywords([app, ...terms], f) {
    const r = await keywords(parseApp(app), terms, { country: f.country });
    if (f.json) return r;
    const pos = (k) => (k.error ? 'error' : k.position ? `#${k.position}` : `>${k.checked}`);
    if (f.csv) return csv(['keyword', 'position', 'top_1', 'top_2', 'top_3'], r.keywords.map((k) => [k.keyword, pos(k), ...(k.top3 ?? [])]));
    return [
      `${bold(r.app.name)} in ${storeName(r.app.store)} search · ${flag(r.country)} ${countryName(r.country)}`,
      '',
      table([['keyword', 'position', 'top result'], ...r.keywords.map((k) => [k.keyword, pos(k), k.top3?.[0] ?? k.error ?? ''])], ['', 'r', '']),
    ].join('\n');
  },

  async reviews([app], f) {
    const ref = parseApp(app);
    const countries = f.country === 'major' || f.country === 'all' ? f.country : list(f.country);
    const languages = f.lang === 'major' ? 'major' : list(f.lang);
    const r = await reviews(ref, { countries, languages, limit: f.limit ? Number(f.limit) : undefined });
    for (const n of r.notes) process.stderr.write(dim(`note: ${n}\n`));
    if (f.json) return r;
    if (f.csv) {
      return csv(
        ['store', 'country_or_language', 'date', 'rating', 'title', 'review', 'version', 'author', 'helpful_votes', 'developer_reply', 'review_id'],
        r.reviews.map((x) => [storeName(x.store), x.country ?? x.language, x.date, x.rating, x.title ?? '', x.text, x.version, x.author, x.helpful ?? x.likes ?? '', x.reply?.text ?? '', x.id]),
      );
    }
    const show = r.reviews.slice(0, Number(f.show) || 10);
    return [
      `${bold(r.app.name)}: ${r.count} reviews · average ★ ${r.average ?? '—'} · ${[5, 4, 3, 2, 1].map((s) => `${s}★ ${r.stars[s]}`).join('  ')}`,
      '',
      ...show.map((x) => `${yellow('★'.repeat(x.rating))}${dim('☆'.repeat(5 - x.rating))}  ${bold(x.title || '')}${x.title ? ' ' : ''}${dim(`${x.author} · ${String(x.date).slice(0, 10)}${x.version ? ` · ${/^v/i.test(x.version) ? '' : 'v'}${x.version}` : ''}`)}\n${x.text}\n`),
      r.count > show.length ? dim(`… ${r.count - show.length} more. Use --csv or --json for all of them.`) : '',
    ].join('\n');
  },

  async niche(terms, f) {
    const r = await niche(terms.join(' '), { store: f.play ? 'play' : 'apple', country: f.country });
    if (f.json) return { ...r, findings: r.findings.map(findingText) };
    if (f.csv) return csv(['rank', 'app', 'developer', 'rating', 'ratings', 'released', 'updated', 'free', 'url'], r.apps.map((a) => [a.rank, a.name, a.developer, a.rating, a.ratings, a.released, a.updated, a.free, a.url]));
    const label = { good: green, fair: yellow, hard: (s) => paint(31)(s) }[r.level] ?? String;
    const sig = (k, v) => `${k} ${v == null ? dim('n/a') : `${Math.round(v * 100)}%`}`;
    return [
      `${bold(`"${r.term}"`)} on ${storeName(r.store)} · ${flag(r.country)} ${countryName(r.country)}`,
      `${label(`${r.score}/100 · ${r.level === 'good' ? 'room to enter' : r.level === 'fair' ? 'possible, with a clear angle' : 'crowded'}`)}   ${dim(Object.entries(r.signals).map(([k, v]) => sig(k, v)).join(' · '))}`,
      '',
      ...r.findings.map((x) => `→ ${findingText(x)}`),
      '',
      table(
        [['#', 'app', 'rating', 'ratings', 'updated'], ...r.apps.slice(0, 10).map((a) => [a.rank, a.name.slice(0, 40), a.rating ? `★ ${a.rating.toFixed(1)}` : '—', a.ratings == null ? '—' : compact.format(a.ratings), a.updated ? a.updated.slice(0, 7) : '—'])],
        ['r', '', 'r', 'r', 'r'],
      ),
    ].join('\n');
  },
};

// ---------- run ----------
export async function main(argv = process.argv.slice(2)) {
  const { positional, flags } = parseArgs(argv);
  const [command, ...rest] = positional;
  if (flags.version) return console.log(VERSION);
  if (command === 'mcp') return serveMcp();
  if (!command || flags.help || command === 'help') return console.log(HELP);
  const run = COMMANDS[command];
  if (!run) {
    console.error(`Unknown command "${command}".\n\n${HELP}`);
    process.exitCode = 1;
    return;
  }
  if (!rest.length) {
    console.error(`${command}: missing ${command === 'niche' ? 'a search term' : 'an app (store link, id123… or com.example.app)'}. See indie-app-tools --help.`);
    process.exitCode = 1;
    return;
  }
  try {
    const out = await run(rest, flags);
    console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 2));
  } catch (err) {
    console.error(err instanceof UserError ? err.message : `Error: ${err.message}`);
    process.exitCode = 1;
  }
}
