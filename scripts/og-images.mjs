// Renders the link-preview images (1200×630) in public/og/ from
// scripts/og/template.html with headless Chrome. Run after changing a tool's
// description: node scripts/og-images.mjs [page …]   (default: all)
// Needs Google Chrome (the path below is macOS's).
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const root = fileURLToPath(new URL('..', import.meta.url));

// [file, title id, description]. "home" gets the site's headline instead of a title.
const PAGES = [
  ['home', 'home', 'App Store and Google Play rankings, keywords, reviews and niche research, plus launch videos, icons and screenshots.'],
  ['app-ranking', 'app-ranking', 'See where your app ranks on the App Store and Google Play, in which countries it charts, and get alerts when it moves.'],
  ['app-aso', 'app-aso', 'See where your app shows up in App Store and Google Play search for each keyword, and who ranks above you.'],
  ['review-export', 'review-export', 'Read, filter and download App Store and Google Play reviews as CSV, across countries and languages.'],
  ['niche-research', 'niche-research', 'Size up an App Store or Google Play niche before you build: who leads it, how fresh they are, and an opportunity score.'],
  ['app-reveal', 'app-reveal', 'Turn a screen recording into a 3D phone reveal video, rendered in your browser.'],
  ['icon-maker', 'icon-maker', 'Design an app icon with glass effects, dark and tinted versions, and export every size for iOS, Android and the web.'],
  ['screenshot-framer', 'screenshot-framer', 'App Store and Google Play screenshots with captions, backgrounds and flat or 3D device frames, every size in one zip.'],
  ['carousel-maker', 'carousel-maker', 'Instagram, LinkedIn and Threads carousels for your app: big-text slides, screenshots in device frames, slide numbers. PNGs or a PDF.'],
  ['about', 'whoami', 'Julius Nudelman: founder and indie app developer, co-founder of STATOK, maker of Oleksa and these free tools.'],
];

const only = process.argv.slice(2);
const pages = only.length ? PAGES.filter(([file]) => only.includes(file)) : PAGES;
const profile = mkdtempSync(join(tmpdir(), 'og-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9347', `--user-data-dir=${profile}`, '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50 && !ws; i++) {
  await sleep(200);
  try {
    const page = (await (await fetch('http://127.0.0.1:9347/json')).json()).find((t) => t.type === 'page');
    if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
  } catch {}
}
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const waiting = {};
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  waiting[m.id]?.(m);
});
const send = (method, params = {}) => new Promise((r) => (waiting[++id] = r) && ws.send(JSON.stringify({ id, method, params })));
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
for (const [file, title, desc] of pages) {
  const q = new URLSearchParams({ id: title, desc, logo: `file://${root}public/logo.svg` });
  await send('Page.navigate', { url: `file://${root}scripts/og/template.html?${q}` });
  await sleep(1200);
  const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1200, height: 630, scale: 1 } });
  writeFileSync(join(root, 'public/og', `${file}.png`), Buffer.from(shot.result.data, 'base64'));
  console.log(`public/og/${file}.png`);
}
ws.close();
const exited = new Promise((r) => chrome.once('exit', r));
chrome.kill();
await exited;
rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
