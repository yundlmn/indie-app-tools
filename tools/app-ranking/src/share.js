// The share card (a 1080×1080 PNG for socials) and a confetti burst for
// top-10 results.
import { lang, t } from '../../shared/i18n.js';
import { countryName, flag } from '../../shared/appstore/countries.js';

const SIZE = 1080;
const SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif';
const MONO = 'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace';
// The site's terminal palette (shared/site.css).
const C = { bg: '#0a0b0d', panel: '#0f1114', bar: '#14171b', text: '#e6e8eb', muted: '#7f8792', green: '#3ddc97' };

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// Shrinks the font until text fits in maxWidth.
function fitText(ctx, text, font, size, maxWidth) {
  let s = size;
  do {
    ctx.font = font.replace('{s}', s);
    s -= 2;
  } while (ctx.measureText(text).width > maxWidth && s > 12);
}

// result: { app, rank, chartLabel, genreName, country, others: [{ country, rank }], site }
// Drawn as a terminal window: `$ ./app-ranking <app>` and its answer.
export async function drawShareCard(result) {
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  const ctx = c.getContext('2d');
  const name = result.app.name.split(':')[0].trim();

  // Backdrop: near-black, a dot grid, a green and a cyan glow.
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let y = 15; y < SIZE; y += 30) for (let x = 15; x < SIZE; x += 30) ctx.fillRect(x, y, 2, 2);
  const glow = (x, y, r, color) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, SIZE, SIZE);
  };
  glow(160, 120, 720, 'rgba(61, 220, 151, 0.16)');
  glow(1040, 1080, 640, 'rgba(108, 199, 246, 0.1)');

  // The window.
  const wx = 60;
  const wy = 60;
  const ww = SIZE - 120;
  const wh = 860;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 20;
  ctx.beginPath();
  ctx.roundRect(wx, wy, ww, wh, 28);
  ctx.fillStyle = C.panel;
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(wx, wy, ww, wh, 28);
  ctx.clip();
  ctx.fillStyle = C.bar;
  ctx.fillRect(wx, wy, ww, 64);
  ctx.restore();
  ctx.beginPath();
  ctx.roundRect(wx, wy, ww, wh, 28);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ['#ff5f57', '#febc2e', '#28c840'].forEach((color, i) => {
    ctx.beginPath();
    ctx.arc(wx + 36 + i * 28, wy + 32, 9, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  });
  ctx.font = `24px ${MONO}`;
  ctx.fillStyle = C.muted;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('~/indie-app-tools — zsh', SIZE / 2, wy + 33);

  // $ ./app-ranking <app>
  const x = wx + 56;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 30px ${MONO}`;
  ctx.fillStyle = C.green;
  ctx.fillText('$', x, 196);
  ctx.fillStyle = C.text;
  fitText(ctx, `./app-ranking ${name.toLowerCase()}`, `500 {s}px ${MONO}`, 30, ww - 150);
  ctx.fillText(`./app-ranking ${name.toLowerCase()}`, x + 36, 196);

  // App icon and name.
  const icon = await loadImage(result.app.icon);
  const iconSize = 132;
  const iy = 250;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, iy, iconSize, iconSize, iconSize * 0.225);
  ctx.clip();
  if (icon) ctx.drawImage(icon, x, iy, iconSize, iconSize);
  else {
    ctx.fillStyle = C.bar;
    ctx.fillRect(x, iy, iconSize, iconSize);
  }
  ctx.restore();
  ctx.fillStyle = C.text;
  fitText(ctx, name, `700 {s}px ${SANS}`, 50, ww - iconSize - 150);
  ctx.fillText(name, x + iconSize + 32, iy + 62);
  ctx.fillStyle = C.muted;
  fitText(ctx, result.app.developer ?? '', `400 {s}px ${SANS}`, 28, ww - iconSize - 150);
  ctx.fillText(result.app.developer ?? '', x + iconSize + 32, iy + 106);

  // The rank: gold for a top 10.
  ctx.font = `700 240px ${MONO}`;
  if (result.rank <= 10) {
    const g = ctx.createLinearGradient(0, 470, 0, 650);
    g.addColorStop(0, '#ffe6a8');
    g.addColorStop(1, '#e0a84e');
    ctx.fillStyle = g;
  } else ctx.fillStyle = C.text;
  ctx.fillText(`#${result.rank}`, x - 8, 650);

  ctx.fillStyle = '#d8dce2';
  const where = t('rank.card.in', { genre: result.genreName, chart: result.chartLabel });
  fitText(ctx, where, `600 {s}px ${SANS}`, 42, ww - 112);
  ctx.fillText(where, x, 726);
  ctx.fillStyle = C.muted;
  const storeLine = `${flag(result.country)}  ${t(result.platform === 'play' ? 'rank.card.storePlay' : 'rank.card.store', { country: countryName(result.country) })}`;
  fitText(ctx, storeLine, `500 {s}px ${SANS}`, 34, ww - 112);
  ctx.fillText(storeLine, x, 782);

  // Other countries it charts in.
  const others = (result.others ?? []).filter((o) => o.country !== result.country).slice(0, 4);
  if (others.length) {
    const line = `${t('rank.card.also')} ${others.map((o) => `#${o.rank} ${flag(o.country)}`).join('  ')}`;
    ctx.fillStyle = C.green;
    fitText(ctx, line, `500 {s}px ${MONO}`, 28, ww - 112);
    ctx.fillText(line, x, 852);
  }

  // Below the window: the date and the site.
  ctx.font = `26px ${MONO}`;
  ctx.fillStyle = C.muted;
  const date = new Date().toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' });
  ctx.fillText(date, wx + 8, 1004);
  ctx.textAlign = 'right';
  ctx.fillStyle = C.text;
  ctx.fillText(result.site, wx + ww - 8, 1004);

  return c;
}

export function shareText(result) {
  const name = result.app.name.split(':')[0];
  return t(result.platform === 'play' ? 'rank.shareTextPlay' : 'rank.shareText', { app: name, rank: result.rank, genre: result.genreName, chart: result.chartLabel, flag: flag(result.country), country: countryName(result.country) });
}

// A short burst of confetti over the page.
export function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  c.width = innerWidth * devicePixelRatio;
  c.height = innerHeight * devicePixelRatio;
  document.body.append(c);
  const ctx = c.getContext('2d');
  ctx.scale(devicePixelRatio, devicePixelRatio);
  const colors = ['#ffe6a8', '#e0a84e', '#3ddc97', '#6cc7f6', '#e6e8eb'];
  const bits = Array.from({ length: 140 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 120,
    y: innerHeight * 0.35,
    vx: (Math.random() - 0.5) * 14,
    vy: -Math.random() * 14 - 4,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.4,
    w: 6 + Math.random() * 6,
    h: 3 + Math.random() * 4,
    color: colors[Math.floor(Math.random() * colors.length)],
  }));
  const start = performance.now();
  function frame(now) {
    const t = (now - start) / 1000;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const b of bits) {
      b.vy += 0.35;
      b.vx *= 0.99;
      b.x += b.vx;
      b.y += b.vy;
      b.r += b.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t / 2.4);
      ctx.translate(b.x, b.y);
      ctx.rotate(b.r);
      ctx.fillStyle = b.color;
      ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      ctx.restore();
    }
    if (t < 2.4) requestAnimationFrame(frame);
    else c.remove();
  }
  requestAnimationFrame(frame);
}
