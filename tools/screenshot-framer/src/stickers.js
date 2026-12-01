// Stickers: emoji and icons placed freely on a slide, drawn on top of
// everything else. Positions and sizes are relative to the slide, so they land
// in the same place at every export size.
//
// sticker: { id, kind: 'emoji' | 'symbol', value, x, y (centre, 0..1),
//            size (share of the width), rotate (degrees), color (icons) }
import { SYMBOLS } from '../../icon-maker/src/symbols.js';

export { SYMBOLS };

export const EMOJIS = [
  '✨', '⭐️', '🌟', '🔥', '🚀', '❤️', '💯', '🎉', '👏', '👍', '🙌', '💪',
  '😍', '🤩', '😎', '🥳', '😊', '🏆', '🥇', '💎', '💡', '⚡️', '🎯', '📈',
  '✅', '🔒', '🔔', '📱', '💬', '📸', '🎵', '🎮', '💰', '🛒', '🧘', '🏃',
  '🍎', '🥗', '☕️', '📚', '✈️', '🌍', '🌙', '☀️', '🌈', '🐶', '🐱', '❄️',
];

const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

export function drawStickers(ctx, stickers, W, H, highlight = null) {
  for (const s of stickers ?? []) {
    const size = s.size * W;
    ctx.save();
    ctx.translate(s.x * W, s.y * H);
    ctx.rotate(((s.rotate ?? 0) * Math.PI) / 180);
    if (s.kind === 'emoji') {
      ctx.font = `${Math.round(size * 0.86)}px ${EMOJI_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.value, 0, size * 0.04);
    } else if (SYMBOLS[s.value]) {
      const k = size / 24;
      ctx.save();
      ctx.scale(k, k);
      ctx.translate(-12, -12);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2;
      ctx.strokeStyle = s.color ?? '#ffffff';
      ctx.stroke(new Path2D(SYMBOLS[s.value]));
      ctx.restore();
    }
    // The selected sticker gets a dashed box in the editor (never in exports).
    if (s.id === highlight) {
      ctx.setLineDash([W * 0.012, W * 0.008]);
      ctx.lineWidth = W * 0.004;
      ctx.strokeStyle = 'rgba(61, 220, 151, 0.95)';
      ctx.strokeRect(-size * 0.62, -size * 0.62, size * 1.24, size * 1.24);
    }
    ctx.restore();
  }
}

// The topmost sticker under (x, y), both 0..1 of the slide; null if none.
export function stickerAt(stickers, x, y, aspect) {
  for (const s of [...(stickers ?? [])].reverse()) {
    const half = (s.size / 2) * 1.15;
    if (Math.abs(x - s.x) <= half && Math.abs((y - s.y) / aspect) <= half) return s;
  }
  return null;
}
