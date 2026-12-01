# Indie App Tools

Free, open-source tools for indie app developers. No sign-up. Use them on the
website, in your terminal (`npx indie-app-tools`), from your AI assistant
through MCP, or run the website on your own machine.

| Tool | What it does | Status |
|---|---|---|
| [App Ranking](tools/app-ranking/) | Paste an App Store link, see where your app ranks in its category and which countries it charts in; get a notification when it moves | Live |
| [ASO Keywords](tools/app-aso/) | See where your app shows up in App Store search for each keyword, and who ranks above you | Live |
| [Review Export](tools/review-export/) | Read, filter and download App Store reviews as CSV, across countries | Live |
| [Niche Research](tools/niche-research/) | Size up an App Store or Google Play niche before you build: the leading apps, their ratings, freshness and quality, and an opportunity score | Live |
| [App Reveal](tools/app-reveal/) | Screen recording in, 3D phone reveal video out | Live |
| [Icon Maker](tools/icon-maker/) | Design an app icon with glass effects and dark/tinted versions, export every size for iOS, Android and web | Live |
| [Screenshot Framer](tools/screenshot-framer/) | App Store and Google Play screenshots: captions, backgrounds, flat or 3D device frames, every required size in one zip | Live |
| [Carousel Maker](tools/carousel-maker/) | Instagram, LinkedIn and Threads carousels for your app: big-text slides, screenshots in device frames, stickers, slide numbers; PNGs or a PDF for LinkedIn | Live |

## In the terminal and for AI assistants

The store tools (rankings, keywords, reviews, niches) also come as a
command-line tool and an MCP server, in [`cli/`](cli/):

```sh
npx indie-app-tools ranking https://apps.apple.com/us/app/duolingo/id570060128 --scan major
npx indie-app-tools niche "habit tracker" --json
claude mcp add indie-app-tools -- npx -y indie-app-tools mcp   # Claude Code
```

See [cli/README.md](cli/README.md). It shares the website's store code.

## Run locally

Needs Node.js 18 or newer.

```sh
npm install
npm run dev
```

Then open http://localhost:5173 and pick a tool, or go straight to one, e.g.
http://localhost:5173/app-reveal/.

`npm run build` writes the whole site to `dist/`; `npm run preview` serves that
build.

## Layout

```
tools/
  index.html, home.js   home page
  shared/               site header and footer, colours, the tool list (tools.js), your apps (apps.json),
                        tool.css and appstore/ (Apple data and countries) for the App Store tools
  app-reveal/           one folder per tool: index.html + src/ + README.md
public/
  logo.svg, apps/       logo and your app icons
  app-reveal/           static files for that tool, served at /app-reveal/…
scripts/fetch-apps.mjs  refreshes apps.json from the App Store
vite.config.js          one page per tool; add new tools to TOOLS there
```

The footer on every page shows the apps of the App Store developer set in
`DEVELOPER` in `tools/shared/tools.js`. `npm run apps` fetches them from Apple's
public lookup API into `tools/shared/apps.json` (icons in `public/apps/`); this
also runs before every `npm run build`, and keeps the saved list if Apple can't
be reached.

## Site stats

The home page shows anonymous totals: visits, visitors online now, number of
countries, and how often each tool is used. No cookies and no IP addresses or
personal data are stored; a random ID in `sessionStorage` (gone when the tab
closes) counts who's online. `tools/shared/stats.js` sends the counts;
`functions/api/stats.js` (a Cloudflare Pages Function) stores them in D1 via
`server/stats-store.js`, creating its tables on first use.

Stats are optional: without them (as in `npm run dev`) the block stays hidden.
To host your own copy with stats, bind a Cloudflare D1 database to the Pages
project as `DB`.

## Languages

The interface is in English, Ukrainian, German, Spanish, Italian, French,
Romanian, Polish, Czech and Turkish. Visitors get their browser's language if
it's one of these (or pick one in the header menu; the choice is remembered).
All text lives in `tools/shared/locales/<code>.js`, one file per language with
the same keys as `en.js`; code uses `t('key')` and pages mark text with
`data-i18n="key"`. `npm run check:locales` checks that every key used exists
and that every language has every key, the same `{placeholders}` and the plural
forms it needs.

Adding a tool: create `tools/<id>/index.html` (with `<header class="site-header"></header>`
and an import of `../../shared/site.js`), add `<id>` to `TOOLS` in `vite.config.js`,
and set its entry in `tools/shared/tools.js` to `status: 'live'`.

## License

MIT, see [`LICENSE`](LICENSE). Bundled third-party assets keep their own
licenses, listed in [`THIRD_PARTY.md`](THIRD_PARTY.md).
