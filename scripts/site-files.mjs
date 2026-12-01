// Build-time site files, all derived from the tool list and the English text
// so they never drift from the pages:
//   in pages      the home page's tool cards (server-rendered, so crawlers and
//                 AI agents see them without JavaScript) and the build date
//   sitemap.xml   every page
//   robots.txt    rules, Content-Signal, sitemap
//   llms.txt      a Markdown summary for AI assistants (llmstxt.org)
//   */index.md    a Markdown copy of each page, for AI agents (linked from
//                 each page's Link header and from llms.txt)
//   _headers      Link headers pointing at those
//   _routes.json  run Pages Functions only for the API
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import en from '../tools/shared/locales/en.js';
import { DEVELOPER, SITE, TOOLS } from '../tools/shared/tools.js';

export const SITE_URL = 'https://indieapptools.com';
// Search engines may index; AI may cite in answers but not train on the site.
const CONTENT_SIGNAL = 'search=yes, ai-input=yes, ai-train=no';

const today = new Date().toISOString().slice(0, 10);
const live = TOOLS.filter((t) => t.status === 'live');
const pagePaths = () => ['/', ...live.map((t) => `/${t.id}/`), '/about/', '/privacy/'];
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- in the pages ----------
function toolCards() {
  return TOOLS.map((t) => {
    const isLive = t.status === 'live';
    const tag = isLive ? 'a' : 'div';
    const href = isLive ? ` href="/${t.id}/"` : '';
    return `<${tag} class="tool-card${isLive ? '' : ' is-soon'}"${href}>
            <div class="tool-top"><span class="tool-path">./${t.id}</span><span class="badge" data-i18n="home.${isLive ? 'live' : 'soon'}">${esc(en[`home.${isLive ? 'live' : 'soon'}`])}</span></div>
            <strong>${esc(t.name)}</strong>
            <p data-i18n="tool.${t.id}">${esc(en[`tool.${t.id}`])}</p>
            <span class="tool-run" data-i18n="home.${isLive ? 'run' : 'building'}">${esc(en[`home.${isLive ? 'run' : 'building'}`])}</span>
          </${tag}>`;
  }).join('\n          ');
}

function transformIndexHtml(html) {
  return html.replace('<!-- tool-cards -->', toolCards()).replaceAll('__BUILD_DATE__', today);
}

// ---------- Markdown ----------
const toolList = () => live.map((t) => `- [${t.name}](${SITE_URL}/${t.id}/): ${en[`tool.${t.id}`]}`).join('\n');

function llmsTxt() {
  return `# ${SITE.name}

> Free, open-source tools for indie app developers, made by ${DEVELOPER.name}. Everything runs in the browser, with no sign-up: make 3D launch videos from screen recordings, check App Store and Google Play rankings and keyword positions, export reviews from both stores, design app icons, and make store screenshots.

## Tools

${toolList()}

## About

- [About ${DEVELOPER.name}](${SITE_URL}/about/): who makes the site, their apps and links
- [Privacy](${SITE_URL}/privacy/): no accounts, no cookies, files never leave the device
- [Source code](${SITE.repo}): MIT licensed; every tool can also run locally
- [Command-line tool and MCP server](https://www.npmjs.com/package/indie-app-tools): \`npx indie-app-tools ranking|keywords|reviews|niche …\`, or \`npx indie-app-tools mcp\` for AI assistants (tools: app_info, app_ranking, keyword_positions, app_reviews, niche_research)
`;
}

function homeMd() {
  const s = (k) => en[k];
  return `# ${SITE.name}

> ${s('home.title')}. ${s('home.lede')}

## Tools

${toolList()}

## How it works

### ${s('privacy.filesTitle')}

${s('privacy.files')}

### ${s('privacy.appleTitle')}

${s('privacy.appleBefore')}${s('privacy.appleLink')}${s('privacy.appleAfter')}

### ${s('privacy.sourceTitle')}

${s('privacy.sourceBefore')}[${s('privacy.sourceLink')}](${SITE.repo})${s('privacy.sourceAfter')}

Made by [${DEVELOPER.name}](${SITE_URL}/about/). Last updated ${today}.
`;
}

function aboutMd() {
  const s = (k) => en[k];
  const apps = JSON.parse(readFileSync(resolve('tools/shared/apps.json'), 'utf8')).apps;
  return `# ${DEVELOPER.name}

${s('about.role')}

${s('about.lede')}

${s('about.bio')}

## ${s('about.backgroundTitle')}

- ${s('about.career1')}
- ${s('about.career2')}
- ${s('about.career3')}
- ${s('about.education')}

## STATOK

${s('about.statok1')}

${s('about.statok2')}

> ${s('about.quote')}

## ${s('about.appsTitle')}

${apps.map((a) => `- [${a.name}](${a.url}): ${a.tagline}`).join('\n')}
${(DEVELOPER.upcoming ?? []).map((a) => `- [${a.name}](${a.url}) (${s('about.comingSoon')}): ${s(`about.app.${a.id}`)}`).join('\n')}

## ${s('about.toolsTitle')}

${s('about.tools')}

## ${s('about.linksTitle')}

- [LinkedIn](${DEVELOPER.linkedin})
- [Threads](${DEVELOPER.threads})
- [GitHub](${SITE.repo})
`;
}

function privacyMd() {
  const s = (k) => en[k];
  return `# Privacy · ${SITE.name}

${s('privacy.lede')}

## ${s('privacy.filesTitle')}

${s('privacy.files')}

## ${s('privacy.appleTitle')}

${s('privacy.appleBefore')}[${s('privacy.appleLink')}](https://www.apple.com/legal/privacy/)${s('privacy.appleAfter')}

${s('privacy.play')}

## ${s('privacy.savedTitle')}

${s('privacy.saved')}

## ${s('privacy.trackingTitle')}

${s('privacy.tracking')}

## ${s('privacy.alertsTitle')}

${s('privacy.alerts')}

## ${s('privacy.sourceTitle')}

${s('privacy.sourceBefore')}[${s('privacy.sourceLink')}](${SITE.repo})${s('privacy.sourceAfter')}
`;
}

// Each tool's page as Markdown: its README, with a pointer to the live tool.
function toolMd(t) {
  const readme = readFileSync(resolve(`tools/${t.id}/README.md`), 'utf8');
  return readme.replace(/^# .*\n/, `# ${t.name} · ${SITE.name}\n\n> ${en[`tool.${t.id}`]} Free, runs in your browser: ${SITE_URL}/${t.id}/\n`);
}

// ---------- the plugin ----------
export function siteFiles() {
  return {
    name: 'site-files',
    transformIndexHtml,
    generateBundle() {
      const emit = (fileName, source) => this.emitFile({ type: 'asset', fileName, source });

      const urls = pagePaths().map((p) => `  <url><loc>${SITE_URL}${p}</loc><lastmod>${today}</lastmod></url>`).join('\n');
      emit('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
      emit('robots.txt', `User-agent: *\nContent-Signal: ${CONTENT_SIGNAL}\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
      emit('llms.txt', llmsTxt());

      const md = { 'index.md': homeMd(), 'about/index.md': aboutMd(), 'privacy/index.md': privacyMd() };
      for (const t of live) md[`${t.id}/index.md`] = toolMd(t);
      for (const [file, text] of Object.entries(md)) emit(file, text);

      // Link headers: the Markdown copy of each page, and llms.txt.
      const headers = pagePaths()
        .map((p) => `${p}\n  Link: <${SITE_URL}${p}index.md>; rel="alternate"; type="text/markdown", <${SITE_URL}/llms.txt>; rel="describedby"; type="text/markdown"`)
        .join('\n');
      emit('_headers', `${headers}\n`);

      // Functions run only for the API. Pages and files are always served as
      // static files, so they keep working even if a busy day uses up the
      // free plan's daily Functions requests (only the API would stop).
      emit('_routes.json', JSON.stringify({ version: 1, include: ['/api/*'], exclude: [] }, null, 2));
    },
  };
}
