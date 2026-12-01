import { lang, t } from './shared/i18n.js';
import { fetchStats } from './shared/stats.js';
import { SITE, TOOLS } from './shared/tools.js';
import './shared/site.js';
import './home.css';

const $ = (s) => document.querySelector(s);

// ---------- tools, as `ls` output ----------
const live = TOOLS.filter((tool) => tool.status === 'live').length;
$('#tool-count').textContent = t('home.toolCount', { live, soon: TOOLS.length - live });
// The cards themselves are written into the page at build time
// (scripts/site-files.mjs) and translated like the rest of it.

// "Last updated: <date>" in the visitor's language, keeping the <time> element.
{
  const time = $('#updated time');
  const date = new Date(`${time.dateTime}T12:00:00`);
  if (!Number.isNaN(date.getTime())) {
    const label = date.toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
    const [before, after = ''] = t('privacy.updated').split('{date}');
    time.textContent = label;
    $('#updated').replaceChildren(before, time, after);
  }
}

// ---------- use it anywhere: the CLI, MCP and running the site locally ----------
const repoName = SITE.repo.split('/').pop();
$('#clone-code').dataset.code = `git clone ${SITE.repo}.git\ncd ${repoName}\nnpm install && npm run dev`;
for (const pre of document.querySelectorAll('.ways pre[data-code]')) {
  pre.replaceChildren(
    ...pre.dataset.code.split('\n').flatMap((line) => {
      const prompt = document.createElement('span');
      prompt.className = 'prompt';
      prompt.textContent = '$ ';
      return [prompt, `${line}\n`];
    }),
  );
  const copy = pre.parentNode.querySelector('.copy');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(pre.dataset.code);
      copy.textContent = t('home.copied');
      setTimeout(() => (copy.textContent = t('home.copy')), 1500);
    } catch {}
  });
}
$('#repo-cta').href = SITE.repo;

// ---------- the headline: "indie app <who>" retypes itself ----------
// The headline in the visitor's language: {before}{who}{after}, *stars*
// marking the highlight. The first word is the real one (home.title, also the
// h1's aria-label). See home.* in shared/locales.
const WHO = t('home.who').split(',');

function withHighlight(el, text) {
  el.replaceChildren(
    ...text.split('*').map((part, i) => {
      if (i % 2 === 0) return part;
      const hl = document.createElement('span');
      hl.className = 'hl';
      hl.textContent = part;
      return hl;
    }),
  );
}
withHighlight($('#before'), t('home.before'));
withHighlight($('#after'), t('home.after'));
$('#who').textContent = WHO[0];

// Reserve the tallest the headline gets with any of the words, so the page
// below never jumps as it retypes (also on resize, when lines rewrap).
function reserveHeight() {
  const h1 = $('.hero h1');
  const who = $('#who');
  const shown = who.textContent;
  h1.style.minHeight = '';
  let tallest = 0;
  for (const w of ['', ...WHO]) {
    who.textContent = w;
    tallest = Math.max(tallest, h1.getBoundingClientRect().height);
  }
  who.textContent = shown;
  h1.style.minHeight = `${Math.ceil(tallest)}px`;
}

async function retype() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = $('#who');
  reserveHeight();
  addEventListener('resize', reserveHeight);
  const h1 = el.closest('h1');
  for (let i = 1; ; i = (i + 1) % WHO.length) {
    await sleep(2400);
    h1.classList.add('is-typing');
    while (el.textContent) {
      el.textContent = el.textContent.slice(0, -1);
      await sleep(45);
    }
    await sleep(220);
    for (const ch of WHO[i]) {
      el.textContent += ch;
      await sleep(70 + Math.random() * 60);
    }
    h1.classList.remove('is-typing');
  }
}

// ---------- the demo session in the terminal window ----------
// Each line: [kind, text]. 'cmd' lines are typed; the rest print at once.
const SESSION = [
  ['cmd', 'ls tools/'],
  ['out', TOOLS.map((tool) => `${tool.id}/`).join('  ')],
  ['gap'],
  // Real commands (the indie-app-tools CLI, see cli/), with real output.
  ['cmd', 'npx indie-app-tools ranking id570060128 --scan major'],
  ['ok', '#1 in Education · Top Free · United States'],
  ['dim', 'charts in 29 of 29 other stores'],
  ['gap'],
  ['cmd', 'npx indie-app-tools niche "habit tracker"'],
  ['ok', '21/100 · crowded'],
  ['dim', '→ the top 10 average ★ 4.8: you’ll need a clear difference'],
  ['gap'],
  // The last command is left for the visitor to run (a nod to Go's `go build`).
  ['cmd', 'go build something-great'],
];

const term = $('#term');
const span = (cls, text) => {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
};
const caret = span('caret', '');

function lineEl(kind, text = '') {
  const line = document.createElement('div');
  line.className = `t-${kind}`;
  if (kind === 'cmd') line.append(span('prompt', '$ '), span('', text));
  // Listings wrap between names, never inside one (icon-sizes/ stays whole).
  else if (kind === 'out') text.split('  ').forEach((name, i) => line.append(i ? '  ' : '', span('nowrap', name)));
  else line.textContent = text;
  return line;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function play() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const [kind, text] of SESSION) term.append(lineEl(kind, text));
    term.lastElementChild.append(caret);
    return;
  }
  for (;;) {
    term.replaceChildren();
    for (const [kind, text] of SESSION) {
      if (kind !== 'cmd') {
        term.append(lineEl(kind, text));
        await sleep(kind === 'gap' ? 250 : 420);
        continue;
      }
      const line = lineEl('cmd', '');
      const typed = line.lastChild;
      line.append(caret);
      term.append(line);
      await sleep(380);
      for (const ch of text) {
        typed.textContent += ch;
        await sleep(28 + Math.random() * 45);
      }
      await sleep(320);
      caret.remove();
    }
    // The last command waits a moment, cursor blinking, then "runs": a chart
    // climbs as the rank goes up, and the session fades out to start over.
    term.lastElementChild.append(caret);
    await sleep(1800);
    caret.remove();
    await finale();
    await sleep(3200);
    term.classList.add('is-fading');
    await sleep(700);
    term.classList.remove('is-fading');
  }
}

// The finale fits in the window: a two-row chart climbing, with the rank
// beside it, ending on "#1 · shipped 🚀".
const BARS = [1, 1, 2, 2, 2, 3, 3, 3, 4, 4];
const RANKS = ['#87', '#23', '#4', '#1'];
async function finale() {
  const top = Object.assign(lineEl('ok', ''), { className: 't-ok chart-row' });
  const base = Object.assign(lineEl('ok', ''), { className: 't-ok chart-row chart-base' });
  const bars = [span('', ''), span('', '')];
  const label = span('chart-label', '');
  top.append(bars[0]);
  base.append(bars[1], label);
  term.append(top, base);
  for (let i = 1; i <= BARS.length; i++) {
    const shown = BARS.slice(0, i);
    // Each bar is 1–4 half-rows: ▄ (half) or █ (full) per row.
    bars[0].textContent = shown.map((h) => (h >= 4 ? '█' : h === 3 ? '▄' : ' ')).join(' ');
    bars[1].textContent = shown.map((h) => (h >= 2 ? '█' : '▄')).join(' ');
    label.textContent = `  rank ${RANKS[Math.min(RANKS.length - 1, Math.floor((i / BARS.length) * RANKS.length))]} ↑`;
    await sleep(150);
  }
  await sleep(350);
  label.textContent = '  #1 · shipped 🚀';
}
play();
retype();

// ---------- live stats (hidden until the stats service answers) ----------
const STATS = [
  ['visits', (d) => d.visits],
  ['online', (d) => d.online],
  ['countries', (d) => d.countries],
  ['video', (d) => d.events.video],
  ['icon', (d) => d.events.icon ?? 0],
  ['screenshots', (d) => d.events.screenshots ?? 0],
  ['ranking', (d) => d.events.ranking],
  ['reviews', (d) => d.events.reviews],
  ['keywords', (d) => d.events.keywords],
];
const num = new Intl.NumberFormat(lang);

async function showStats() {
  const data = await fetchStats();
  if (!data) return;
  $('#stat-grid').replaceChildren(
    ...STATS.map(([key, pick]) => {
      const box = document.createElement('div');
      box.className = `stat${key === 'online' ? ' is-live' : ''}`;
      const value = document.createElement('dd');
      value.textContent = num.format(pick(data));
      const label = document.createElement('dt');
      label.textContent = t(`home.stat.${key}`);
      box.append(value, label);
      return box;
    }),
  );
  $('#stats').hidden = false;
}
showStats();
setInterval(() => document.visibilityState === 'visible' && showStats(), 60_000);
