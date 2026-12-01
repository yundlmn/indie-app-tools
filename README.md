# Indie App Tools

Free, open-source tools for indie app developers. No sign-up; everything runs
in your browser. Use them on the website, or run them on your own machine.

| Tool | What it does | Status |
|---|---|---|
| [App Reveal](tools/app-reveal/) | Screen recording in, 3D phone reveal video out | Live |
| [App Ranking](tools/app-ranking/) | Paste an App Store link, see where your app ranks in its category and which countries it charts in | Live |
| [ASO Keywords](tools/app-aso/) | See where your app shows up in App Store search for each keyword, and who ranks above you | Live |
| [Review Export](tools/review-export/) | Read, filter and download App Store reviews as CSV, across countries | Live |
| Icon Maker | Design an app icon in your browser and export every size | Planned |
| Screenshot Framer | Device frames and captions for App Store screenshots | Planned |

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

Adding a tool: create `tools/<id>/index.html` (with `<header class="site-header"></header>`
and an import of `../../shared/site.js`), add `<id>` to `TOOLS` in `vite.config.js`,
and set its entry in `tools/shared/tools.js` to `status: 'live'`.

## License

MIT, see [`LICENSE`](LICENSE). Bundled third-party assets keep their own
licenses, listed in [`THIRD_PARTY.md`](THIRD_PARTY.md).
