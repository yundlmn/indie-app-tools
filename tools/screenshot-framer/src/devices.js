// Devices: the export sizes each one is for, and its flat frame, drawn with
// Canvas 2D so it's crisp at any size. Sizes in a frame are fractions of the
// device's width (dw).
//
//   screen   width / height of the display, the shape screenshots are fitted to
//   bezel    from the body's edge to the display
//   radius   corners of the body and of the display
//   cutout   island (iPhone), hole (Android) or camera dot in the bezel (iPad)

export const DEVICES = {
  iphone: {
    label: 'iPhone',
    screen: 1320 / 2868,
    bezel: 0.036,
    radius: { body: 0.165, screen: 0.132 },
    cutout: 'island',
    buttons: true,
    sizes: [
      { id: 'iphone-6.9', w: 1320, h: 2868, label: 'iPhone 6.9″', note: 'required' },
      { id: 'iphone-6.5', w: 1284, h: 2778, label: 'iPhone 6.5″', note: 'optional' },
    ],
    frames: {
      black: { body: '#2a2a2d', edge: '#4a4a4f' },
      silver: { body: '#d7d8dc', edge: '#f4f4f6' },
      glacier: { body: '#c4d2e4', edge: '#eef4fb' },
      burgundy: { body: '#4d1821', edge: '#7a3340' },
    },
  },
  ipad: {
    label: 'iPad',
    screen: 2064 / 2752,
    bezel: 0.05,
    radius: { body: 0.07, screen: 0.032 },
    cutout: 'dot',
    sizes: [{ id: 'ipad-13', w: 2064, h: 2752, label: 'iPad 13″', note: 'required for iPad apps' }],
    frames: {
      black: { body: '#2a2a2d', edge: '#4a4a4f' },
      silver: { body: '#d7d8dc', edge: '#f4f4f6' },
    },
  },
  android: {
    label: 'Android',
    screen: 1080 / 2400,
    bezel: 0.03,
    radius: { body: 0.12, screen: 0.1 },
    cutout: 'hole',
    sizes: [{ id: 'play-phone', w: 1080, h: 1920, label: 'Google Play phone', note: '9:16' }],
    frames: {
      black: { body: '#1f2023', edge: '#3c3d42' },
      silver: { body: '#e6e4df', edge: '#ffffff' },
    },
  },
};

// Height of the whole device for a width of 1.
export const bodyAspect = (d) => 1 / (1 / d.screen * (1 - 2 * d.bezel) + 2 * d.bezel);

// The display's rectangle inside a device drawn at (x, y) with width dw.
export function screenRect(d, x, y, dw) {
  const b = d.bezel * dw;
  const sw = dw - 2 * b;
  return { x: x + b, y: y + b, w: sw, h: sw / d.screen, r: d.radius.screen * dw };
}

// Draws the device with its top-left at (x, y), width dw; `paint(rect)` fills
// the display (clipped to its rounded shape). shadow: 0..1.
export function drawDevice(ctx, deviceId, frameId, x, y, dw, paint, shadow = 0.5) {
  const d = DEVICES[deviceId];
  const f = d.frames[frameId] ?? Object.values(d.frames)[0];
  const dh = dw / bodyAspect(d);
  const R = d.radius.body * dw;

  // Side buttons sit just outside the body (behind it).
  if (d.buttons) {
    ctx.fillStyle = f.body;
    const bw = dw * 0.012;
    for (const [side, top, len] of [
      ['l', 0.17, 0.05],
      ['l', 0.245, 0.09],
      ['l', 0.355, 0.09],
      ['r', 0.27, 0.13],
    ]) {
      ctx.beginPath();
      ctx.roundRect(side === 'l' ? x - bw : x + dw - bw * 0.2, y + top * dh, bw * 1.2, len * dh, bw * 0.6);
      ctx.fill();
    }
  }

  // Body, with its shadow.
  ctx.save();
  if (shadow > 0) {
    ctx.shadowColor = `rgba(0, 0, 0, ${0.45 * shadow})`;
    ctx.shadowBlur = dw * 0.09;
    ctx.shadowOffsetY = dw * 0.035;
  }
  ctx.fillStyle = f.body;
  ctx.beginPath();
  ctx.roundRect(x, y, dw, dh, R);
  ctx.fill();
  ctx.restore();

  // A light edge along the rim, as metal catches light.
  const rim = dw * 0.006;
  ctx.strokeStyle = f.edge;
  ctx.lineWidth = rim;
  ctx.beginPath();
  ctx.roundRect(x + rim / 2, y + rim / 2, dw - rim, dh - rim, R - rim / 2);
  ctx.stroke();

  // Black glass around the display.
  const g = dw * 0.014;
  ctx.fillStyle = '#050506';
  ctx.beginPath();
  ctx.roundRect(x + g, y + g, dw - 2 * g, dh - 2 * g, R - g);
  ctx.fill();

  const s = screenRect(d, x, y, dw);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(s.x, s.y, s.w, s.h, s.r);
  ctx.clip();
  paint(s);
  ctx.restore();

  ctx.fillStyle = '#000';
  if (d.cutout === 'island') {
    const w = s.w * 0.3;
    const h = s.w * 0.088;
    ctx.beginPath();
    ctx.roundRect(s.x + (s.w - w) / 2, s.y + s.w * 0.028, w, h, h / 2);
    ctx.fill();
  } else if (d.cutout === 'hole') {
    ctx.beginPath();
    ctx.arc(s.x + s.w / 2, s.y + s.w * 0.05, s.w * 0.024, 0, Math.PI * 2);
    ctx.fill();
  } else if (d.cutout === 'dot') {
    ctx.fillStyle = '#1b1c20';
    ctx.beginPath();
    ctx.arc(x + dw / 2, y + (s.y - y) / 2, dw * 0.006, 0, Math.PI * 2);
    ctx.fill();
  }
  return { w: dw, h: dh };
}

// Cover-fits an image into a rectangle, cropping what overflows.
export function drawCover(ctx, img, r) {
  const iw = img.width;
  const ih = img.height;
  const scale = Math.max(r.w / iw, r.h / ih);
  const w = iw * scale;
  const h = ih * scale;
  ctx.drawImage(img, r.x + (r.w - w) / 2, r.y + (r.h - h) / 2, w, h);
}

// A stand-in app screen, until a screenshot is added: n picks a colour.
export function placeholderScreen(aspect, n = 0) {
  const W = 600;
  const H = Math.round(W / aspect);
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d');
  const hues = [158, 210, 280, 20, 340, 45];
  const hue = hues[n % hues.length];
  ctx.fillStyle = `hsl(${hue} 30% 96%)`;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = `hsl(${hue} 60% 45%)`;
  ctx.fillRect(0, 0, W, H * 0.2);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = `700 ${W * 0.075}px -apple-system, Helvetica, Arial, sans-serif`;
  ctx.fillText('Your app', W * 0.07, H * 0.16);
  for (let i = 0; i < 5; i++) {
    const y = H * 0.24 + i * H * 0.14;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.roundRect(W * 0.06, y, W * 0.88, H * 0.115, W * 0.04);
    ctx.fill();
    ctx.fillStyle = `hsl(${(hue + i * 25) % 360} 65% 60%)`;
    ctx.beginPath();
    ctx.arc(W * 0.17, y + H * 0.0575, W * 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(W * 0.28, y + H * 0.035, W * 0.4, W * 0.035);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(W * 0.28, y + H * 0.065, W * 0.55, W * 0.03);
  }
  return c;
}
