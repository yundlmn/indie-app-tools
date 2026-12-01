// Export: every icon file in one zip.
//   ios/AppIcon.appiconset/   1024 default, dark and tinted + Contents.json
//                             (Xcode 16+: one size, with dark and tinted appearances)
//   app-store/                the same three 1024 PNGs, square, no transparency
//   android/                  mipmap-*/ic_launcher(.png, _round.png) + Play Store 512
//   web/                      favicon.ico (16/32/48), apple-touch-icon 180, 192, 512
import { renderAt } from './render.js';

const ANDROID = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };

const png = (canvas) => new Promise((resolve) => canvas.toBlob((b) => resolve(b.arrayBuffer()), 'image/png'));

// App Store Connect rejects icons with an alpha channel, even fully opaque
// ones, and canvas.toBlob always writes one. So iOS icons are encoded here as
// plain RGB PNGs.
export async function opaquePng(canvas) {
  const { width, height } = canvas;
  const rgba = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const raw = new Uint8Array(height * (1 + width * 3));
  for (let y = 0, o = 0; y < height; y++) {
    raw[o++] = 0; // no filter
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      raw[o++] = rgba[i];
      raw[o++] = rgba[i + 1];
      raw[o++] = rgba[i + 2];
    }
  }
  // "deflate" in Compression Streams is the zlib format PNG expects.
  const idat = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const ihdr = new Uint8Array(13);
  const hv = new DataView(ihdr.buffer);
  hv.setUint32(0, width);
  hv.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    out.set(text(type), 4);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((o, p) => (out.set(p, o), o + p.length), 0);
  return out;
}

export async function buildFiles(project, images) {
  const files = [];
  const add = async (path, size, options) => files.push([path, new Uint8Array(await png(renderAt(size, project, { images, ...options })))]);
  const addOpaque = async (path, options) => files.push([path, await opaquePng(renderAt(1024, project, { images, ...options }))]);

  await addOpaque('ios/AppIcon.appiconset/icon-1024.png', {});
  await addOpaque('ios/AppIcon.appiconset/icon-1024-dark.png', { appearance: 'dark' });
  await addOpaque('ios/AppIcon.appiconset/icon-1024-tinted.png', { appearance: 'tinted' });
  files.push(['ios/AppIcon.appiconset/Contents.json', text(JSON.stringify(contentsJson(), null, 2))]);
  for (const [name, data] of files.slice(0, 3)) files.push([name.replace('ios/AppIcon.appiconset/', 'app-store/'), data]);

  for (const [density, size] of Object.entries(ANDROID)) {
    await add(`android/mipmap-${density}/ic_launcher.png`, size, { mask: 'squircle' });
    await add(`android/mipmap-${density}/ic_launcher_round.png`, size, { mask: 'circle' });
  }
  await add('android/play-store-512.png', 512, {});

  const icoSizes = [16, 32, 48];
  const icoPngs = [];
  for (const s of icoSizes) icoPngs.push(new Uint8Array(await png(renderAt(s, project, { images, mask: 'squircle' }))));
  files.push(['web/favicon.ico', ico(icoSizes, icoPngs)]);
  await add('web/apple-touch-icon.png', 180, {});
  await add('web/icon-192.png', 192, {});
  await add('web/icon-512.png', 512, {});
  files.push(['README.txt', text(README)]);
  return files;
}

function contentsJson() {
  const entry = (filename, appearance) => ({
    ...(appearance ? { appearances: [{ appearance: 'luminosity', value: appearance }] } : {}),
    filename,
    idiom: 'universal',
    platform: 'ios',
    size: '1024x1024',
  });
  return {
    images: [entry('icon-1024.png'), entry('icon-1024-dark.png', 'dark'), entry('icon-1024-tinted.png', 'tinted')],
    info: { author: 'xcode', version: 1 },
  };
}

const README = `Icon files from Indie App Tools (indieapptools.com/icon-maker/)

ios/AppIcon.appiconset   Drag into your Xcode asset catalog (replace AppIcon).
                         One 1024 size with dark and tinted versions (Xcode 16+).
app-store/               The 1024 PNGs on their own.
android/                 Copy the mipmap-* folders into app/src/main/res/.
                         play-store-512.png is for the Play Console listing.
web/                     favicon.ico, apple-touch-icon.png (180),
                         icon-192.png and icon-512.png for a web manifest.
`;

const text = (s) => new TextEncoder().encode(s);

// ICO with PNG entries (supported by every current browser).
function ico(sizes, pngs) {
  const header = 6 + 16 * sizes.length;
  const total = header + pngs.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint16(2, 1, true); // type: icon
  v.setUint16(4, sizes.length, true);
  let offset = header;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    out[e] = s >= 256 ? 0 : s;
    out[e + 1] = s >= 256 ? 0 : s;
    v.setUint16(e + 4, 1, true); // colour planes
    v.setUint16(e + 6, 32, true); // bits per pixel
    v.setUint32(e + 8, pngs[i].length, true);
    v.setUint32(e + 12, offset, true);
    out.set(pngs[i], offset);
    offset += pngs[i].length;
  });
  return out;
}

// ---------- a minimal zip (stored, no compression: PNGs are compressed already) ----------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files) {
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of files) {
    const nameBytes = text(name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    parts.push(new Uint8Array(local.buffer), nameBytes, data);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const centralSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
