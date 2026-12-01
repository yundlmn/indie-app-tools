// Draws one screenshot slide at any size. Everything is laid out relative to
// the output width, so one design renders at every App Store / Google Play size.
//
// project: { device, frame, mode: 'flat' | '3d', layout, scale, tilt, shadow,
//            bg: { type: 'solid' | 'linear', colors: [a, b], angle },
//            text: { font, weight, size, color, accent, align } }
// slide:   { title, sub, image?, stickers?, layout?, bg?, text?, scale?, tilt?, yaw?, pitch? }
//          (each set value overrides the project's, so slides can differ)
import { bodyAspect, DEVICES, drawCover, drawDevice, placeholderScreen } from './devices.js';
import { drawStickers } from './stickers.js';

export const FONTS = {
  sans: '-apple-system, "SF Pro Display", "Helvetica Neue", Inter, Arial, sans-serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", -apple-system, sans-serif',
  serif: 'ui-serif, "New York", Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
};

// 'text' (carousels): big text in the middle, no device.
export const LAYOUTS = ['top', 'bottom', 'device', 'text'];

const placeholders = new Map();
function placeholderFor(device, n) {
  const key = `${device}|${n}`;
  if (!placeholders.has(key)) placeholders.set(key, placeholderScreen(DEVICES[device].screen, n));
  return placeholders.get(key);
}

// ---------- text ----------
// *Words in asterisks* get the accent colour. Returns [{ text, accent }] words.
function words(line) {
  const out = [];
  let accent = false;
  for (const part of line.split('*')) {
    for (const w of part.split(/\s+/).filter(Boolean)) out.push({ text: w, accent });
    accent = !accent;
  }
  return out;
}

// Wraps the text to maxWidth: [[{ text, accent, width }]] per line.
function wrap(ctx, text, maxWidth) {
  const space = ctx.measureText(' ').width;
  const lines = [];
  for (const para of text.split('\n')) {
    let line = [];
    let width = 0;
    for (const w of words(para)) {
      w.width = ctx.measureText(w.text).width;
      if (line.length && width + space + w.width > maxWidth) {
        lines.push(line);
        line = [];
        width = 0;
      }
      width += (line.length ? space : 0) + w.width;
      line.push(w);
    }
    lines.push(line);
  }
  return lines.map((l) => Object.assign(l, { width: l.reduce((n, w) => n + w.width, 0) + space * Math.max(0, l.length - 1), space }));
}

// Measures (and with draw = true, draws) the title and subtitle from `top`.
// Returns the height used.
function caption(ctx, slide, t, W, top, draw, k = 1) {
  const margin = W * 0.08;
  const maxWidth = W - 2 * margin;
  const titlePx = W * 0.082 * t.size * k;
  const subPx = W * 0.044 * t.size * k;
  let y = top;
  const block = (text, px, weight, lineHeight, color, accent) => {
    if (!text?.trim()) return false;
    ctx.font = `${weight} ${px}px ${FONTS[t.font] ?? FONTS.sans}`;
    for (const line of wrap(ctx, text.trim(), maxWidth)) {
      y += px * lineHeight;
      if (!draw) continue;
      let x = t.align === 'left' ? margin : (W - line.width) / 2;
      for (const w of line) {
        ctx.fillStyle = w.accent ? accent : color;
        ctx.fillText(w.text, x, y - px * 0.22);
        x += w.width + line.space;
      }
    }
    return true;
  };
  ctx.textBaseline = 'alphabetic';
  const hadTitle = block(slide.title, titlePx, t.weight, 1.12, t.color, t.accent);
  if (hadTitle && slide.sub?.trim()) y += subPx * 0.45;
  block(slide.sub, subPx, 500, 1.3, t.subColor ?? t.color, t.accent);
  return y - top;
}

// ---------- background ----------
function background(ctx, bg, W, H, bgImage) {
  if (bg.type === 'image' && bgImage) {
    drawCover(ctx, bgImage, { x: 0, y: 0, w: W, h: H });
    return;
  }
  if (bg.type === 'linear') {
    const a = ((bg.angle ?? 180) - 90) * (Math.PI / 180);
    const r = Math.abs(W * Math.cos(a)) / 2 + Math.abs(H * Math.sin(a)) / 2;
    const g = ctx.createLinearGradient(W / 2 - Math.cos(a) * r, H / 2 - Math.sin(a) * r, W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r);
    g.addColorStop(0, bg.colors[0]);
    g.addColorStop(1, bg.colors[1]);
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = bg.colors[0];
  }
  ctx.fillRect(0, 0, W, H);
}

// ---------- the slide ----------
// opts: { images: Map(id → bitmap), index, phone3d: the 3D renderer or null,
//         highlight: id of the sticker to outline (editor only),
//         count: number of slides (carousels: for the slide number) }
export function renderSlide(canvas, project, slide, opts = {}) {
  drawSlide(canvas, project, slide, opts);
  const ctx = canvas.getContext('2d');
  if (project.format) drawCarouselMarks(ctx, project, slide, opts.index ?? 0, opts.count ?? 1, canvas.width, canvas.height);
  drawStickers(ctx, slide.stickers, canvas.width, canvas.height, opts.highlight);
}

// Carousels: the handle bottom left, "2/6 →" bottom right (no arrow on the last).
function drawCarouselMarks(ctx, project, slide, index, count, W, H) {
  const t = slide.text ?? project.text;
  const px = W * 0.032;
  const y = H - W * 0.06;
  ctx.save();
  ctx.font = `600 ${px}px ${FONTS.mono}`;
  ctx.fillStyle = t.subColor ?? t.color;
  ctx.globalAlpha = 0.85;
  ctx.textBaseline = 'alphabetic';
  const handle = project.handle?.trim();
  if (handle) {
    ctx.textAlign = 'left';
    ctx.fillText(handle, W * 0.07, y);
  }
  if (project.numbers && count > 1) {
    ctx.textAlign = 'right';
    ctx.fillText(`${index + 1}/${count}${index < count - 1 ? '  →' : ''}`, W * 0.93, y);
  }
  ctx.restore();
}

function drawSlide(canvas, project, slide, opts) {
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext('2d');
  const d = DEVICES[project.device];
  const layout = slide.layout ?? project.layout;
  const pose = { scale: slide.scale ?? project.scale, tilt: slide.tilt ?? project.tilt, yaw: slide.yaw ?? project.yaw, pitch: slide.pitch ?? project.pitch };
  const t = slide.text ?? project.text;
  const bg = slide.bg ?? project.bg;
  background(ctx, bg, W, H, opts.images?.get(bg.image));

  // Big-text slide: the caption, larger, in the middle; no device.
  if (layout === 'text') {
    const k = 1.45;
    const h = caption(ctx, slide, t, W, 0, false, k);
    caption(ctx, slide, t, W, (H - h) / 2 - H * 0.02, true, k);
    return;
  }

  // Caption first (measured), so the device can take the space that's left.
  const pad = H * 0.055;
  const capH = layout === 'device' ? 0 : caption(ctx, slide, t, W, 0, false);
  const capTop = layout === 'bottom' ? H - pad - capH : pad;
  if (capH) caption(ctx, slide, t, W, capTop, true);

  // The device may run off the edge a little (a common look), but not so far
  // that much of the screenshot is lost: cap it by the height that's left.
  // With no caption it's centred, so it has to fit.
  const aspect = bodyAspect(d);
  const gap = H * 0.04;
  const room = layout === 'device' ? H * 0.88 : H - pad - capH - gap;
  const dw = Math.min(W * pose.scale, room * aspect * (layout === 'device' ? 1 : 1.12) * pose.scale / 0.8);
  const dh = dw / aspect;
  const x = (W - dw) / 2;
  let y;
  if (layout === 'top') y = capTop + capH + gap;
  else if (layout === 'bottom') y = capTop - gap - dh;
  else y = (H - dh) / 2;

  const screen = slide.image ? opts.images?.get(slide.image) : null;
  const shot = screen ?? placeholderFor(project.device, opts.index ?? 0);

  if (project.mode === '3d' && opts.phone3d && project.device === 'iphone') {
    // The 3D phone is rendered to its own transparent canvas, a bit larger
    // than the device so turned corners aren't cut, then placed like a flat one.
    const img = opts.phone3d.render(shot, dw, { frame: project.frame, ...pose });
    ctx.save();
    ctx.shadowColor = `rgba(0, 0, 0, ${0.4 * project.shadow})`;
    ctx.shadowBlur = dw * 0.08;
    ctx.shadowOffsetY = dw * 0.04;
    ctx.drawImage(img, x + dw / 2 - img.width / 2, y + dh / 2 - img.height / 2);
    ctx.restore();
    return;
  }

  ctx.save();
  if (pose.tilt) {
    ctx.translate(x + dw / 2, y + dh / 2);
    ctx.rotate((pose.tilt * Math.PI) / 180);
    ctx.translate(-(x + dw / 2), -(y + dh / 2));
  }
  drawDevice(ctx, project.device, project.frame, x, y, dw, (r) => drawCover(ctx, shot, r), project.shadow);
  ctx.restore();
}
