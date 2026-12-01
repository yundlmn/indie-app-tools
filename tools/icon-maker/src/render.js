// Draws an icon from a project on a canvas (1024×1024 by default).
//
// project = {
//   background: { type: 'solid' | 'linear' | 'radial' | 'mesh', colors: [4 hex], angle },
//   dark:       { background: hex },        // backdrop of the dark appearance
//   tint:       hex,                        // preview colour of the tinted appearance
//   layers:     [layer, …]                  // bottom to top
// }
// layer = {
//   id, kind: 'symbol' | 'shape' | 'emoji' | 'text' | 'image', visible,
//   symbol, filled, weight     symbol: a SYMBOLS name, stroke weight on its 24 grid
//   shape                      shape: 'circle' | 'rounded' | 'pill'
//   emoji, text, font          emoji and text content; font: 'sans' | 'rounded' | 'serif' | 'mono'
//   image                      image: a data URL
//   fill: { type: 'solid' | 'gradient', colors: [top, bottom] }
//   x, y                       centre offset as a fraction of the icon (−0.5…0.5)
//   size, rotation, opacity    size as a fraction of the icon, rotation in degrees
//   glass: { highlight, frost, blur, shadow, depth }   each 0…1
// }
import { SYMBOLS } from './symbols.js';

export const SIZE = 1024;

const FONTS = {
  sans: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Nunito", system-ui, sans-serif',
  serif: 'ui-serif, "New York", Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace',
};
const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

const DARK_DEFAULT = '#1c1c22';

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

// ---------- shapes for the icon outline ----------
// Apple's continuous-corner square, approximated with a superellipse.
export function squirclePath(size, inset = 0) {
  const p = new Path2D();
  const r = size / 2 - inset;
  const c = size / 2;
  const n = 5;
  for (let i = 0; i <= 256; i++) {
    const a = (i / 256) * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const x = c + r * Math.sign(cos) * Math.abs(cos) ** (2 / n);
    const y = c + r * Math.sign(sin) * Math.abs(sin) ** (2 / n);
    if (i === 0) p.moveTo(x, y);
    else p.lineTo(x, y);
  }
  p.closePath();
  return p;
}

export function circlePath(size) {
  const p = new Path2D();
  p.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  return p;
}

// ---------- background ----------
function paintBackground(ctx, bg, size) {
  const [a, b, c, d] = bg.colors;
  if (bg.type === 'solid') {
    ctx.fillStyle = a;
    ctx.fillRect(0, 0, size, size);
    return;
  }
  if (bg.type === 'radial') {
    const g = ctx.createRadialGradient(size * 0.3, size * 0.25, 0, size * 0.5, size * 0.5, size * 0.78);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return;
  }
  if (bg.type === 'mesh') {
    // A colour in each corner, blended over their average.
    ctx.fillStyle = a;
    ctx.fillRect(0, 0, size, size);
    const corners = [
      [0, 0, a],
      [size, 0, b],
      [0, size, c],
      [size, size, d],
    ];
    for (const [x, y, col] of corners) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, size * 1.05);
      g.addColorStop(0, col);
      g.addColorStop(1, `${col}00`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }
    return;
  }
  // linear, at an angle (0° = top to bottom)
  const t = ((bg.angle ?? 180) * Math.PI) / 180;
  const dx = (Math.sin(t) * size) / 2;
  const dy = (-Math.cos(t) * size) / 2;
  const g = ctx.createLinearGradient(size / 2 - dx, size / 2 - dy, size / 2 + dx, size / 2 + dy);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
}

function paintDarkBackground(ctx, project, size) {
  const base = project.dark?.background || DARK_DEFAULT;
  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, shade(base, 0.12));
  g.addColorStop(1, shade(base, -0.45));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
}

// Lighten (amount > 0) or darken a hex colour.
export function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) =>
    Math.round(amount >= 0 ? v + (255 - v) * amount : v * (1 + amount)),
  );
  return `#${ch.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

// ---------- one layer, flat ----------
// Draws the layer's content (no effects) into a transparent canvas.
function drawContent(layer, size, images) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const box = layer.size * size; // the layer's nominal width and height
  ctx.translate(size / 2 + layer.x * size, size / 2 + layer.y * size);
  ctx.rotate(((layer.rotation ?? 0) * Math.PI) / 180);

  const paint = (top, bottom) => {
    const [c1, c2] = layer.fill.colors;
    if (layer.fill.type !== 'gradient') return c1;
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
    return g;
  };

  if (layer.kind === 'symbol') {
    const d = SYMBOLS[layer.symbol];
    if (!d) return c;
    const k = box / 24;
    ctx.scale(k, k);
    ctx.translate(-12, -12);
    const path = new Path2D(d);
    const style = paint(0, 24);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = layer.weight ?? 2;
    ctx.strokeStyle = style;
    if (layer.filled) {
      ctx.fillStyle = style;
      ctx.fill(path);
    }
    ctx.stroke(path);
  } else if (layer.kind === 'shape') {
    const p = new Path2D();
    const h = box / 2;
    if (layer.shape === 'circle') p.arc(0, 0, h, 0, Math.PI * 2);
    else if (layer.shape === 'pill') p.roundRect(-h, -h * 0.42, box, box * 0.42, h * 0.42);
    else p.roundRect(-h, -h, box, box, box * 0.24);
    ctx.fillStyle = paint(-h, h);
    ctx.fill(p);
  } else if (layer.kind === 'emoji') {
    ctx.font = `${Math.round(box * 0.86)}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(layer.emoji || '✨', 0, box * 0.04);
  } else if (layer.kind === 'text') {
    const weight = layer.font === 'serif' ? 700 : 800;
    ctx.font = `${weight} ${Math.round(box * 0.82)}px ${FONTS[layer.font] ?? FONTS.sans}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const m = ctx.measureText(layer.text || 'A');
    const top = -m.actualBoundingBoxAscent;
    const bottom = m.actualBoundingBoxDescent;
    ctx.fillStyle = paint(top, bottom);
    ctx.fillText(layer.text || 'A', 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  } else if (layer.kind === 'image') {
    const img = images.get(layer.image);
    if (img?.complete && img.naturalWidth) {
      const s = box / Math.max(img.naturalWidth, img.naturalHeight);
      const w = img.naturalWidth * s;
      const h = img.naturalHeight * s;
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
    }
  }
  return c;
}

// The layer's box on the icon, for placing gradients and highlights.
function layerBox(layer, size) {
  const h = (layer.size * size) / 2;
  const cx = size / 2 + layer.x * size;
  const cy = size / 2 + layer.y * size;
  return { top: cy - h, bottom: cy + h, cx, cy, h };
}

// ---------- one layer, with glass ----------
function drawLayer(ctx, layer, size, images) {
  const flat = drawContent(layer, size, images);
  const glass = layer.glass ?? {};
  const scale = size / SIZE;
  const box = layerBox(layer, size);
  const opacity = layer.opacity ?? 1;

  // Shadow: a blurred, darkened copy below and slightly lower.
  if (glass.shadow > 0) {
    const s = canvas(size);
    const sx = s.getContext('2d');
    sx.drawImage(flat, 0, 0);
    sx.globalCompositeOperation = 'source-in';
    sx.fillStyle = '#000';
    sx.fillRect(0, 0, size, size);
    ctx.save();
    ctx.filter = `blur(${(10 + 36 * glass.shadow) * scale}px)`;
    ctx.globalAlpha = 0.55 * glass.shadow * opacity;
    ctx.drawImage(s, 0, (10 + 28 * glass.shadow) * scale);
    ctx.restore();
  }

  // Frost: what's beneath, blurred, seen through the layer's shape.
  if (glass.frost > 0) {
    const f = canvas(size);
    const fx = f.getContext('2d');
    fx.filter = `blur(${(6 + 50 * (glass.blur ?? 0.5)) * scale}px)`;
    fx.drawImage(ctx.canvas, 0, 0);
    fx.filter = 'none';
    // A milky glass tint over the blur.
    fx.fillStyle = `rgba(255, 255, 255, ${0.08 + 0.18 * glass.frost})`;
    fx.fillRect(0, 0, size, size);
    fx.globalCompositeOperation = 'destination-in';
    fx.drawImage(flat, 0, 0);
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.drawImage(f, 0, 0);
    ctx.restore();
  }

  // The layer itself, lit: a sheen from the top, shading towards the bottom.
  const lit = canvas(size);
  const lx = lit.getContext('2d');
  lx.drawImage(flat, 0, 0);
  lx.globalCompositeOperation = 'source-atop';
  if (glass.highlight > 0) {
    const g = lx.createLinearGradient(0, box.top, 0, box.top + box.h * 1.1);
    g.addColorStop(0, `rgba(255, 255, 255, ${0.55 * glass.highlight})`);
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    lx.fillStyle = g;
    lx.fillRect(0, 0, size, size);
  }
  if (glass.depth > 0) {
    const g = lx.createLinearGradient(0, box.cy, 0, box.bottom);
    g.addColorStop(0, 'rgba(0, 0, 0, 0)');
    g.addColorStop(1, `rgba(0, 0, 0, ${0.4 * glass.depth})`);
    lx.fillStyle = g;
    lx.fillRect(0, 0, size, size);
  }
  ctx.save();
  ctx.globalAlpha = opacity * (1 - 0.7 * (glass.frost ?? 0));
  ctx.drawImage(lit, 0, 0);
  ctx.restore();

  // Rim: a thin bright edge along the top, where light catches the glass.
  if (glass.highlight > 0) {
    const rim = canvas(size);
    const rx = rim.getContext('2d');
    rx.drawImage(flat, 0, 0);
    rx.globalCompositeOperation = 'source-in';
    rx.fillStyle = '#fff';
    rx.fillRect(0, 0, size, size);
    rx.globalCompositeOperation = 'destination-out';
    rx.drawImage(flat, 0, Math.max(1.5, 5 * scale * glass.highlight));
    ctx.save();
    ctx.globalAlpha = 0.85 * glass.highlight * opacity;
    ctx.drawImage(rim, 0, 0);
    ctx.restore();
  }
}

function drawLayers(ctx, project, size, images) {
  for (const layer of project.layers) if (layer.visible !== false) drawLayer(ctx, layer, size, images);
}

// ---------- the whole icon ----------
// appearance: 'default' | 'dark' | 'tinted'. tint: colour for the tinted
// preview (null renders the plain greyscale Apple asks for). mask: 'none' |
// 'squircle' | 'circle' (none for App Store files, which must be square).
export function renderIcon(target, project, { appearance = 'default', mask = 'none', tint = null, images = new Map() } = {}) {
  const size = target.width;
  const ctx = target.getContext('2d');
  ctx.save();
  ctx.clearRect(0, 0, size, size);

  if (appearance === 'tinted') {
    // Brightness is what counts: the layers over black, in greyscale (so
    // frosted or faded parts come out dimmer), optionally multiplied by the
    // tint, then added onto a dark backdrop.
    const g = ctx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, '#26262b');
    g.addColorStop(1, '#050506');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const lum = canvas(size);
    const lx = lum.getContext('2d');
    lx.fillStyle = '#000';
    lx.fillRect(0, 0, size, size);
    drawLayers(lx, project, size, images);
    const grey = canvas(size);
    const gx = grey.getContext('2d');
    gx.filter = 'grayscale(1) contrast(1.08)';
    gx.drawImage(lum, 0, 0);
    gx.filter = 'none';
    if (tint) {
      gx.globalCompositeOperation = 'multiply';
      gx.fillStyle = tint;
      gx.fillRect(0, 0, size, size);
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(grey, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  } else {
    if (appearance === 'dark') paintDarkBackground(ctx, project, size);
    else paintBackground(ctx, project.background, size);
    drawLayers(ctx, project, size, images);
  }

  if (mask !== 'none') {
    // Only the shape's coverage matters here, so fill it opaque (the last
    // fill style could be a gradient fading to transparent).
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = '#000';
    ctx.fill(mask === 'circle' ? circlePath(size) : squirclePath(size));
  }
  ctx.restore();
}

// Renders at 1024 and scales down in steps, which looks sharper than drawing
// small directly (strokes and blurs keep their proportions).
export function renderAt(size, project, options) {
  const big = canvas(SIZE);
  renderIcon(big, project, options);
  if (size === SIZE) return big;
  let current = big;
  while (current.width / 2 >= size) {
    const half = canvas(current.width / 2);
    const hx = half.getContext('2d');
    hx.imageSmoothingQuality = 'high';
    hx.drawImage(current, 0, 0, half.width, half.height);
    current = half;
  }
  const out = canvas(size);
  const ox = out.getContext('2d');
  ox.imageSmoothingQuality = 'high';
  ox.drawImage(current, 0, 0, size, size);
  return out;
}
