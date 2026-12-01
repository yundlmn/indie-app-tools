// Bundles the command-line tool into one file with no dependencies:
// dist/indie-app-tools.mjs. It includes the site's shared store code
// (tools/shared/…), so the package stands alone. Run: npm run build
import { build } from 'esbuild';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('package.json', import.meta.url)));
writeFileSync(new URL('src/version.js', import.meta.url), `// Kept in step with package.json by build.mjs.\nexport const VERSION = '${pkg.version}';\n`);
copyFileSync(new URL('../LICENSE', import.meta.url), new URL('LICENSE', import.meta.url));

await build({
  entryPoints: [new URL('src/bin.js', import.meta.url).pathname],
  outfile: new URL('dist/indie-app-tools.mjs', import.meta.url).pathname,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  legalComments: 'inline',
});
console.log(`built dist/indie-app-tools.mjs (v${pkg.version})`);
