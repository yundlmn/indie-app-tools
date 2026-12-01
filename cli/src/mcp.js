// `indie-app-tools mcp`: an MCP server (Model Context Protocol) over stdio, so
// AI assistants (Claude, Cursor, ChatGPT, …) can call the store tools
// directly. JSON-RPC 2.0, one message per line; no dependencies.
import { appInfo, keywords, niche, parseApp, ranking, reviews, UserError } from './stores.js';
import { findingText } from './cli.js';
import { VERSION } from './version.js';

const APP = { type: 'string', description: 'A store link, an App Store ID (id570060128) or a Google Play package name (com.duolingo).' };
const COUNTRY = { type: 'string', description: 'Two-letter store country, e.g. us, gb, de, ua. Default us.' };

const TOOLS = [
  {
    name: 'app_info',
    description: 'Look up an App Store or Google Play app: name, developer, rating and rating count, category, price, store link.',
    inputSchema: { type: 'object', properties: { app: APP, country: COUNTRY }, required: ['app'] },
    run: (a) => appInfo(parseApp(a.app), a.country ?? 'us'),
  },
  {
    name: 'app_ranking',
    description:
      'Where an app ranks in its category top chart and in the overall chart in one store country (App Store: top 100, Google Play: top 200). With scan, also lists the other countries where it charts.',
    inputSchema: {
      type: 'object',
      properties: {
        app: APP,
        country: COUNTRY,
        chart: { type: 'string', enum: ['free', 'paid', 'grossing'], description: 'Default: free or paid, matching the app.' },
        category: { type: 'string', description: 'Category id (App Store genre id or Google Play category like HEALTH_AND_FITNESS), or "all". Default: the app’s own.' },
        scan: { type: 'string', enum: ['major', 'all'], description: 'Also check 30 major stores, or all ~150.' },
      },
      required: ['app'],
    },
    run: (a) => ranking(parseApp(a.app), a),
  },
  {
    name: 'keyword_positions',
    description:
      'An app’s position in App Store or Google Play search for each keyword, with the top 3 results. App Store checks the first 200 results; Google Play’s web search shows about 20–30.',
    inputSchema: {
      type: 'object',
      properties: { app: APP, keywords: { type: 'array', items: { type: 'string' }, maxItems: 30 }, country: COUNTRY },
      required: ['app', 'keywords'],
    },
    run: (a) => keywords(parseApp(a.app), a.keywords ?? [], { country: a.country }),
  },
  {
    name: 'app_reviews',
    description:
      'The newest reviews of an app with a star breakdown. App Store: by country (where Apple’s review feed is empty, the ~10 reviews on the App Store page). Google Play: by language, with developer replies.',
    inputSchema: {
      type: 'object',
      properties: {
        app: APP,
        countries: { type: 'array', items: { type: 'string' }, description: 'App Store countries, default the app link’s or us. Or use the string "major".' },
        languages: { type: 'array', items: { type: 'string' }, description: 'Google Play languages, default ["en"]. Or the string "major".' },
        limit: { type: 'number', description: 'Most reviews per country or language, default 100, max 1000.' },
      },
      required: ['app'],
    },
    run: async (a) => {
      const r = await reviews(parseApp(a.app), { countries: a.countries ?? null, languages: a.languages ?? null, limit: a.limit ?? 100 });
      // Lean rows for the assistant's context.
      r.reviews = r.reviews.map((x) => ({
        rating: x.rating,
        date: String(x.date).slice(0, 10),
        where: x.country ?? x.language,
        title: x.title || undefined,
        text: x.text,
        version: x.version || undefined,
        reply: x.reply?.text,
      }));
      return r;
    },
  },
  {
    name: 'niche_research',
    description:
      'How crowded an App Store or Google Play niche is, from the top 20 apps for a search term: a 0–100 opportunity score, signals (competition, freshness, quality, newcomers), plain-language findings and the apps with ratings and dates.',
    inputSchema: {
      type: 'object',
      properties: { term: { type: 'string', description: 'What the app would do, e.g. "habit tracker".' }, store: { type: 'string', enum: ['apple', 'play'] }, country: COUNTRY },
      required: ['term'],
    },
    run: async (a) => {
      const r = await niche(a.term, { store: a.store ?? 'apple', country: a.country });
      return { ...r, findings: r.findings.map(findingText) };
    },
  },
];

export function serveMcp() {
  const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
  const reply = (id, result) => send({ id, result });
  const fail = (id, code, message) => send({ id, error: { code, message } });

  async function handle(msg) {
    const { id, method, params } = msg;
    if (method === 'initialize') {
      return reply(id, {
        protocolVersion: params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'indie-app-tools', title: 'Indie App Tools', version: VERSION },
        instructions: 'App Store and Google Play data for indie developers: rankings, keyword positions, reviews and niche research. Apps can be given as store links, App Store IDs or Play package names.',
      });
    }
    if (method === 'ping') return reply(id, {});
    if (method === 'tools/list') return reply(id, { tools: TOOLS.map(({ run, ...t }) => t) });
    if (method === 'tools/call') {
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) return fail(id, -32602, `Unknown tool: ${params?.name}`);
      try {
        const result = await tool.run(params.arguments ?? {});
        return reply(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
      } catch (err) {
        return reply(id, { content: [{ type: 'text', text: err instanceof UserError ? err.message : `Error: ${err.message}` }], isError: true });
      }
    }
    if (id !== undefined && id !== null) return fail(id, -32601, `Method not found: ${method}`);
    // Notifications (notifications/initialized, …) need no answer.
  }

  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        send({ id: null, error: { code: -32700, message: 'Parse error' } });
        continue;
      }
      for (const m of Array.isArray(msg) ? msg : [msg]) handle(m);
    }
  });
}
