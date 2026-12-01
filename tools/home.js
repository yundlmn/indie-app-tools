import { lang, t } from './shared/i18n.js';
import { fetchStats } from './shared/stats.js';
import { SITE, TOOLS } from './shared/tools.js';
import './shared/site.js';
import './home.css';

const $ = (s) => document.querySelector(s);

// ---------- tools, as `ls` output ----------
const live = TOOLS.filter((tool) => tool.status === 'live').length;
$('#tool-count').textContent = t('home.toolCount', { live, soon: TOOLS.length - live });
$('#tools').replaceChildren(
  ...TOOLS.map((tool) => {
    const isLive = tool.status === 'live';
    const card = document.createElement(isLive ? 'a' : 'div');
    card.className = `tool-card${isLive ? '' : ' is-soon'}`;
    if (isLive) card.href = `/${tool.id}/`;
    card.innerHTML = `
      <div class="tool-top"><span class="tool-path"></span><span class="badge"></span></div>
      <strong></strong>
      <p></p>
      <span class="tool-run"></span>`;
    card.querySelector('.tool-run').textContent = isLive ? t('home.run') : t('home.building');
    card.querySelector('.tool-path').textContent = `./${tool.id}`;
    card.querySelector('.badge').textContent = isLive ? t('home.live') : t('home.soon');
    card.querySelector('strong').textContent = tool.name;
    card.querySelector('p').textContent = t(`tool.${tool.id}`);
    return card;
  }),
);

// ---------- run it locally ----------
const repoName = SITE.repo.split('/').pop();
const clone = `git clone ${SITE.repo}.git\ncd ${repoName}\nnpm install && npm run dev`;
$('#clone-code').replaceChildren(
  ...clone.split('\n').flatMap((line) => {
    const prompt = document.createElement('span');
    prompt.className = 'prompt';
    prompt.textContent = '$ ';
    return [prompt, `${line}\n`];
  }),
);
$('#repo-cta').href = SITE.repo;
$('#copy-clone').addEventListener('click', async (e) => {
  try {
    await navigator.clipboard.writeText(clone);
    e.target.textContent = t('home.copied');
    setTimeout(() => (e.target.textContent = t('home.copy')), 1500);
  } catch {}
});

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
  ['cmd', './app-reveal --in recording.mov --preset spin'],
  ['dim', 'rendering 240 frames · 1080×1920 · h264'],
  ['ok', '✓ saved reveal.mp4 (4.5 MB) in 1.3s'],
  ['gap'],
  ['cmd', './app-ranking apps.apple.com/app/id…'],
  ['dim', 'fetching top 100 · finance · 30 stores'],
  ['ok', '✓ your-app  #7 in Finance · Top Free · UA'],
  ['ok', '✓ also charting in 6 more countries'],
  ['gap'],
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
    const last = lineEl('cmd', '');
    last.append(caret);
    term.append(last);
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
    const idle = lineEl('cmd', '');
    idle.append(caret);
    term.append(idle);
    await sleep(5200);
  }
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
