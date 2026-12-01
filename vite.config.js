import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { devFunctions } from './scripts/dev-functions.mjs';
import { siteFiles } from './scripts/site-files.mjs';

// One site, one page per tool: tools/index.html is the home page and
// tools/<tool>/index.html is served at /<tool>/. Static files live in
// public/<tool>/.
const TOOLS = ['app-reveal', 'app-ranking', 'review-export', 'app-aso', 'icon-maker', 'screenshot-framer', 'carousel-maker', 'niche-research'];

// Lists the phone models saved in public/app-reveal/models/ as
// `virtual:phone-models` (an array of file names), so any .glb dropped there
// shows up in app-reveal. The dev server reloads the page when a file is
// added or removed.
const MODELS_DIR = resolve('public/app-reveal/models');
const ID = 'virtual:phone-models';

function phoneModels() {
  const list = () => {
    try {
      return readdirSync(MODELS_DIR).filter((f) => f.toLowerCase().endsWith('.glb')).sort();
    } catch {
      return [];
    }
  };
  return {
    name: 'phone-models',
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    load: (id) => (id === `\0${ID}` ? `export default ${JSON.stringify(list())};` : null),
    configureServer(server) {
      server.watcher.add(MODELS_DIR);
      const changed = (file) => {
        if (!file.startsWith(MODELS_DIR) || !file.toLowerCase().endsWith('.glb')) return;
        const mod = server.moduleGraph.getModuleById(`\0${ID}`);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', changed);
      server.watcher.on('unlink', changed);
    },
  };
}

export default defineConfig({
  root: resolve('tools'),
  publicDir: resolve('public'),
  plugins: [phoneModels(), siteFiles(), devFunctions()],
  build: {
    // i18n.js waits for the chosen language before pages render
    // (top-level await); every browser the tools support has it.
    target: 'es2022',
    outDir: resolve('dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        home: resolve('tools/index.html'),
        // Cloudflare Pages serves 404.html for any unknown path.
        notfound: resolve('tools/404.html'),
        privacy: resolve('tools/privacy/index.html'),
        about: resolve('tools/about/index.html'),
        ...Object.fromEntries(TOOLS.map((t) => [t, resolve(`tools/${t}/index.html`)])),
      },
    },
  },
});
