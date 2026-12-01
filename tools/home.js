import { SITE, TOOLS } from './shared/tools.js';
import './shared/site.js';
import './home.css';

const $ = (s) => document.querySelector(s);

// ---------- tools, as `ls` output ----------
const live = TOOLS.filter((t) => t.status === 'live').length;
$('#tool-count').textContent = `${live} live · ${TOOLS.length - live} in progress`;
$('#tools').replaceChildren(
  ...TOOLS.map((t) => {
    const isLive = t.status === 'live';
    const card = document.createElement(isLive ? 'a' : 'div');
    card.className = `tool-card${isLive ? '' : ' is-soon'}`;
    if (isLive) card.href = `/${t.id}/`;
    card.innerHTML = `
      <div class="tool-top"><span class="tool-path"></span><span class="badge"></span></div>
      <strong></strong>
      <p></p>
      <span class="tool-run">${isLive ? 'run →' : 'building…'}</span>`;
    card.querySelector('.tool-path').textContent = `./${t.id}`;
    card.querySelector('.badge').textContent = isLive ? '● live' : '○ soon';
    card.querySelector('strong').textContent = t.name;
    card.querySelector('p').textContent = t.desc;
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
    e.target.textContent = 'copied ✓';
    setTimeout(() => (e.target.textContent = 'copy'), 1500);
  } catch {}
});

// ---------- the demo session in the terminal window ----------
// Each line: [kind, text]. 'cmd' lines are typed; the rest print at once.
const SESSION = [
  ['cmd', 'ls tools/'],
  ['out', TOOLS.map((t) => `${t.id}/`).join('  ')],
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
