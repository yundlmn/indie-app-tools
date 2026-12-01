// Runs the Google Play relay (functions/api/play/) in `npm run dev`, which
// otherwise serves only static files: same code as on Cloudflare, with an
// in-memory stand-in for its cache. The other functions (stats, alerts) need
// Cloudflare's database and stay off locally; the pages handle that.
import { statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RELAY = fileURLToPath(new URL('../functions/api/play/[action].js', import.meta.url));

export function devFunctions() {
  return {
    name: 'dev-functions',
    apply: 'serve',
    configureServer(server) {
      const cache = new Map();
      globalThis.caches ??= {
        default: {
          match: async (req) => cache.get(req.url)?.clone(),
          put: async (req, res) => void cache.set(req.url, res),
        },
      };
      server.middlewares.use('/api/play/', async (req, res, next) => {
        try {
          // Imported fresh whenever the file changes (it's outside Vite's watched root).
          const mod = await import(`${pathToFileURL(RELAY).href}?v=${statSync(RELAY).mtimeMs}`);
          const url = new URL(req.originalUrl, 'http://localhost');
          const action = url.pathname.split('/').pop();
          const out = await mod.onRequestGet({ request: new Request(url), params: { action }, waitUntil: () => {} });
          res.statusCode = out.status;
          out.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(Buffer.from(await out.arrayBuffer()));
        } catch (err) {
          next(err);
        }
      });
    },
  };
}
